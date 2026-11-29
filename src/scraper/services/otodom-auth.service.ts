import Redis from "ioredis";
import * as fs from "node:fs";
import * as os from "node:os";
import path from "node:path";
import * as puppeteer from "puppeteer";
import type { Browser, Cookie, Page } from "puppeteer";

import { Injectable, Logger, OnModuleInit } from "@nestjs/common";

import { resolveChromiumExecutable } from "./chromium-executable";
import { refreshCognitoTokens } from "./otodom-cognito";
import {
  IMPORTED_SESSION_MAX_TTL_MS,
  parseImportedCookies,
} from "./otodom-cookie-import";

export interface OtodomAuthCookies {
  cookies: Cookie[];
  expiresAt: number;
  sessionId?: string;
}

export interface OtodomTokens {
  accessToken: string;
  idToken: string;
  expiresAt: number;
}

@Injectable()
export class OtodomAuthService implements OnModuleInit {
  private readonly logger = new Logger(OtodomAuthService.name);
  private readonly REDIS_KEY = "otodom:auth:cookies";
  private readonly REDIS_SESSION_KEY = "otodom:auth:session";
  private readonly REDIS_TOKENS_KEY = "otodom:auth:tokens";
  private readonly LOGIN_COOLDOWN_MS = 5 * 60 * 1000;
  private readonly LOGIN_COOLDOWN_MAX_MS = 6 * 60 * 60 * 1000;
  private readonly DEBUG_SNAPSHOTS_TO_KEEP = 20;
  private loginCooldownUntil = 0;
  private consecutiveLoginFailures = 0;
  private readonly COOKIE_TTL = 24 * 60 * 60;
  private isAuthenticating = false;
  private authenticationPromise: Promise<OtodomAuthCookies | null> | null =
    null;
  private redis: Redis;

  constructor() {
    this.redis = new Redis({
      host: process.env.REDIS_HOST ?? "localhost",
      port: Number.parseInt(process.env.REDIS_PORT ?? "6379", 10),
      password: process.env.REDIS_PASSWORD,
    });
  }

  onModuleInit(): void {
    if (!this.isAuthConfigured()) {
      this.logger.warn(
        "Otodom authentication is NOT configured. Set OTODOM_EMAIL and OTODOM_PASSWORD environment variables to enable.",
      );
      this.logger.warn(
        "Without authentication, Otodom may block or serve limited content to the scraper.",
      );
      return;
    }

    this.logger.log(
      "Otodom authentication service initialized with credentials",
    );
    this.logger.log(
      `Using email: ${process.env.OTODOM_EMAIL?.slice(0, 3) ?? "unknown"}***@${process.env.OTODOM_EMAIL?.split("@")[1] ?? "unknown"}`,
    );

    void this.authenticateInBackground();
  }

  private async authenticateInBackground(): Promise<void> {
    try {
      const auth = await this.ensureAuthenticated();
      if (auth === null) {
        this.logger.error(
          "Initial Otodom authentication failed - check credentials and network",
        );
      } else {
        this.logger.log(
          `Initial Otodom authentication successful - ${String(auth.cookies.length)} cookies cached`,
        );
        this.logger.log(
          `Session valid until: ${new Date(auth.expiresAt).toISOString()}`,
        );
      }
    } catch (error) {
      this.logger.error(
        `Initial Otodom authentication failed: ${error instanceof Error ? error.message : "Unknown error"}`,
      );
      this.logger.error(
        "The scraper will continue without authentication (may receive limited data)",
      );
    }
  }

  isAuthConfigured(): boolean {
    const email = process.env.OTODOM_EMAIL;
    const password = process.env.OTODOM_PASSWORD;
    return (
      email !== undefined &&
      email !== "" &&
      email.trim() !== "" &&
      password !== undefined &&
      password !== "" &&
      password.trim() !== ""
    );
  }

  async ensureAuthenticated(): Promise<OtodomAuthCookies | null> {
    const cachedSession = await this.getCachedAuth();
    if (cachedSession !== null && this.isAuthValid(cachedSession)) {
      return cachedSession;
    }

    if (!this.isAuthConfigured()) {
      this.logger.debug("Otodom auth not configured, skipping authentication");
      return null;
    }

    if (this.isAuthenticating && this.authenticationPromise !== null) {
      this.logger.debug("Authentication in progress, waiting...");
      return this.authenticationPromise;
    }

    if (Date.now() < this.loginCooldownUntil) {
      this.logger.debug("Otodom login cooldown active, skipping login attempt");
      const cached = await this.getCachedAuth();
      return cached !== null && this.isAuthValid(cached) ? cached : null;
    }

    try {
      const cachedAuth = await this.getCachedAuth();
      if (cachedAuth !== null && this.isAuthValid(cachedAuth)) {
        this.logger.debug("Using cached Otodom authentication");
        return cachedAuth;
      }

      this.logger.log("Cached auth expired or invalid, re-authenticating...");
      this.isAuthenticating = true;
      this.authenticationPromise = this.performLogin();

      const auth = await this.authenticationPromise;

      if (auth === null) {
        this.consecutiveLoginFailures += 1;
        const cooldown = Math.min(
          this.LOGIN_COOLDOWN_MS * 2 ** (this.consecutiveLoginFailures - 1),
          this.LOGIN_COOLDOWN_MAX_MS,
        );
        this.loginCooldownUntil = Date.now() + cooldown;
        this.logger.warn(
          `Otodom login failed (${String(this.consecutiveLoginFailures)} in a row); pausing login attempts for ${String(Math.round(cooldown / 60_000))} min. Import a browser session from the admin panel to skip the login.`,
        );
      } else {
        this.consecutiveLoginFailures = 0;
        await this.cacheAuth(auth);
      }

      return auth;
    } catch (error) {
      this.logger.error(
        `Error ensuring authentication: ${error instanceof Error ? error.message : "Unknown error"}`,
      );
      return null;
    } finally {
      this.isAuthenticating = false;
      this.authenticationPromise = null;
    }
  }

  private async performLogin(): Promise<OtodomAuthCookies | null> {
    let browser: Browser | undefined;

    try {
      this.logger.log("Starting Otodom login process...");

      const executablePath = resolveChromiumExecutable();
      browser = await puppeteer.launch({
        headless: true,
        ...(executablePath === undefined ? {} : { executablePath }),
        ignoreDefaultArgs: [
          "--enable-automation",
          "--enable-blink-features=IdleDetection",
        ],
        args: [
          "--no-sandbox",
          "--disable-setuid-sandbox",
          "--disable-gpu",
          "--window-size=1920,1080",
          "--disable-blink-features=AutomationControlled",
          "--disable-dev-shm-usage",
          "--disable-breakpad",
          "--disable-crash-reporter",
          "--crash-dumps-dir=/tmp",
          "--enable-crashpad=false",
        ],
      });

      const page = await browser.newPage();

      // eslint-disable-next-line @typescript-eslint/no-deprecated
      await page.setUserAgent(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/116.0.0.0 Safari/537.36",
      );

      await page.setViewport({ width: 1920, height: 1080 });

      await page.evaluateOnNewDocument(() => {
        Object.defineProperty(navigator, "webdriver", {
          // eslint-disable-next-line @typescript-eslint/no-empty-function
          get: () => {},
        });
        Object.defineProperty(navigator, "languages", {
          get: () => ["pl-PL", "pl", "en-US", "en"],
        });
        Object.defineProperty(window, "chrome", {
          value: { runtime: {} },
          writable: true,
        });
      });

      this.logger.log("Navigating to Otodom login page...");
      const loginUrl = new URL("https://login.otodom.pl/");
      loginUrl.searchParams.set(
        "redirect_uri",
        "https://www.otodom.pl/api/internal/hciam/callback",
      );
      loginUrl.searchParams.set(
        "state",
        "eyJyZWZlcnJlciI6Imh0dHBzOlwvXC93d3cub3RvZG9tLnBsXC8ifQ==",
      );
      loginUrl.searchParams.set("ac", "bWFpbg==");
      loginUrl.searchParams.set("response_type", "code");
      loginUrl.searchParams.set("approval_prompt", "auto");
      loginUrl.searchParams.set(
        "code_challenge",
        "pggg1aTMOGh6YLqwnFptG--eG4a7q6ik6C2G_5ZqM5c",
      );
      loginUrl.searchParams.set("code_challenge_method", "S256");
      loginUrl.searchParams.set("client_id", "7qfnltd713ntok0m0ohv2bn29j");

      this.logger.log(`Login URL: ${loginUrl.toString()}`);

      await page.goto(loginUrl.toString(), {
        waitUntil: "networkidle2",
        timeout: 30_000,
      });

      await new Promise((resolve) => setTimeout(resolve, 3000));

      try {
        this.logger.log("Looking for cookie consent banner...");
        const cookieButtonSelectors = [
          "#onetrust-accept-btn-handler",
          "button#onetrust-accept-btn-handler",
          '[id="onetrust-accept-btn-handler"]',
          "button.onetrust-close-btn-handler",
          'button[aria-label="Akceptuję"]',
        ];

        let cookieButtonFound = false;
        for (const selector of cookieButtonSelectors) {
          try {
            const button = await page.waitForSelector(selector, {
              timeout: 5000,
              visible: true,
            });
            if (button !== null) {
              this.logger.log(`Found cookie consent button: ${selector}`);
              await button.click();
              cookieButtonFound = true;
              this.logger.log("Clicked cookie consent button");
              await new Promise((resolve) => setTimeout(resolve, 2000));
              break;
            }
          } catch {
            continue;
          }
        }

        if (!cookieButtonFound) {
          this.logger.log("No cookie consent banner found, continuing...");
        }
      } catch (error) {
        this.logger.log(
          `Cookie consent handling skipped: ${error instanceof Error ? error.message : "Unknown error"}`,
        );
      }

      try {
        this.logger.log("Waiting for login form to load...");

        let emailSelector = 'input#username[name="username"][type="email"]';

        try {
          await page.waitForSelector(emailSelector, { timeout: 10_000 });
        } catch {
          this.logger.log("Trying alternative email input selectors...");
          emailSelector = 'input[name="username"], input[type="email"]';
          await page.waitForSelector(emailSelector, { timeout: 10_000 });
        }

        this.logger.log("Login form found, entering credentials...");

        await page.click(emailSelector);
        const email = process.env.OTODOM_EMAIL ?? "";
        await page.type(emailSelector, email, {
          delay: 100,
        });

        let passwordSelector =
          'input#password[name="password"][type="password"]';

        try {
          await page.waitForSelector(passwordSelector, { timeout: 5000 });
        } catch {
          this.logger.log("Trying alternative password input selectors...");
          passwordSelector = 'input[name="password"], input[type="password"]';
          await page.waitForSelector(passwordSelector, { timeout: 5000 });
        }

        await page.click(passwordSelector);
        const password = process.env.OTODOM_PASSWORD ?? "";
        await page.type(passwordSelector, password, {
          delay: 100,
        });

        let submitSelector =
          'button#Login[data-testid="login-submit-button"][type="submit"]';

        try {
          await page.waitForSelector(submitSelector, { timeout: 5000 });
        } catch {
          this.logger.log("Trying alternative submit button selectors...");
          submitSelector =
            'button[data-testid="login-submit-button"], button[type="submit"]';
          await page.waitForSelector(submitSelector, { timeout: 5000 });
        }

        this.logger.log("Submitting login form...");

        try {
          const beforeScreenshot = await page.screenshot({
            encoding: "base64",
          });
          this.logger.debug(
            `Screenshot before login submission captured (${String(beforeScreenshot.length)} chars)`,
          );
        } catch {
          this.logger.debug("Could not capture before-login screenshot");
        }

        await page.click(submitSelector);

        const leftLoginHost = await page
          .waitForFunction(() => location.hostname !== "login.otodom.pl", {
            timeout: 45_000,
            polling: 500,
          })
          .then(() => true)
          .catch(() => false);

        await new Promise((resolve) => setTimeout(resolve, 3000));
        await this.saveDebugSnapshot(page, "after-submit");

        if (!leftLoginHost) {
          throw new Error(
            `Login failed: still on ${page.url()} 45s after submission`,
          );
        }

        const currentUrl = page.url();
        this.logger.log(`After login, current URL: ${currentUrl}`);

        if (
          currentUrl.includes("/logowanie") ||
          currentUrl.includes("/login")
        ) {
          const errorMessage = await page
            .evaluate(() => {
              const selectors = [
                '[data-cy*="error"]',
                ".error-message",
                ".alert-error",
                '[class*="error"]',
                '[role="alert"]',
              ];

              for (const selector of selectors) {
                const errorElement = document.querySelector(selector);
                const textContent = errorElement?.textContent ?? null;
                if (textContent !== null) {
                  return textContent.trim();
                }
              }
              return null;
            })
            .catch(() => null);

          const error =
            errorMessage !== null && errorMessage !== ""
              ? new Error(`Login failed: ${errorMessage}`)
              : new Error("Login failed: Still on login page after submission");
          throw error;
        }

        this.logger.log("Login successful, extracting cookies...");

        // eslint-disable-next-line @typescript-eslint/no-deprecated
        const cookies = await page.cookies();

        const sessionCookie = cookies.find(
          (c) =>
            c.name.toLowerCase().includes("session") ||
            c.name.toLowerCase().includes("auth") ||
            c.name.toLowerCase().includes("token"),
        );

        const authData: OtodomAuthCookies = {
          cookies,
          expiresAt: Date.now() + this.COOKIE_TTL * 1000,
          sessionId: sessionCookie?.value,
        };

        this.logger.log(
          `Successfully authenticated to Otodom. Got ${String(cookies.length)} cookies.`,
        );
        this.logger.log(
          `Cookie names: ${cookies.map((c) => c.name).join(", ")}`,
        );
        if (sessionCookie !== undefined) {
          this.logger.log(
            `Session cookie: ${sessionCookie.name} (${sessionCookie.value.slice(0, 10)}...)`,
          );
        }

        return authData;
      } catch (error) {
        this.logger.error(
          `Error during login form interaction: ${error instanceof Error ? error.message : "Unknown error"}`,
        );

        await this.saveDebugSnapshot(page, "error");

        throw error;
      }
    } catch (error) {
      this.logger.error(
        `Otodom login failed: ${error instanceof Error ? error.message : "Unknown error"}`,
      );
      return null;
    } finally {
      if (browser !== undefined) {
        await browser.close();
      }
    }
  }

  private async getCachedAuth(): Promise<OtodomAuthCookies | null> {
    try {
      const cached = await this.redis.get(this.REDIS_KEY);
      if (cached === null || cached === "") {
        return null;
      }

      const auth = JSON.parse(cached) as OtodomAuthCookies;
      return auth;
    } catch (error) {
      this.logger.warn(
        `Error getting cached auth: ${error instanceof Error ? error.message : "Unknown error"}`,
      );
      return null;
    }
  }

  private async cacheAuth(auth: OtodomAuthCookies): Promise<void> {
    try {
      const ttlSeconds = Math.max(
        60,
        Math.ceil((auth.expiresAt - Date.now()) / 1000),
      );
      await this.redis.setex(this.REDIS_KEY, ttlSeconds, JSON.stringify(auth));
      this.logger.log("Cached Otodom authentication in Redis");
    } catch (error) {
      this.logger.warn(
        `Error caching auth: ${error instanceof Error ? error.message : "Unknown error"}`,
      );
    }
  }

  private isAuthValid(auth: OtodomAuthCookies): boolean {
    return auth.expiresAt > Date.now();
  }

  private async saveDebugSnapshot(page: Page, label: string): Promise<void> {
    try {
      const debugDirectory =
        process.env.OTODOM_DEBUG_DIR ?? path.join(os.tmpdir(), "otodom-debug");
      fs.mkdirSync(debugDirectory, { recursive: true });

      const timestamp = new Date().toISOString().replaceAll(/[:.]/g, "-");
      const base = path.join(
        debugDirectory,
        `otodom-login-${label}-${timestamp}`,
      );

      const screenshot = await page.screenshot({ type: "png" });
      fs.writeFileSync(`${base}.png`, screenshot);
      fs.writeFileSync(`${base}.html`, await page.content());
      this.pruneDebugSnapshots(debugDirectory);

      this.logger.warn(
        `Otodom login snapshot (${label}) at ${page.url()} saved to ${base}.{png,html}`,
      );
    } catch (error) {
      this.logger.warn(
        `Could not save Otodom login snapshot (${label}): ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private pruneDebugSnapshots(debugDirectory: string): void {
    const files = fs
      .readdirSync(debugDirectory)
      .filter((name) => name.startsWith("otodom-login-"))
      .map((name) => {
        const fullPath = path.join(debugDirectory, name);
        return { fullPath, mtime: fs.statSync(fullPath).mtimeMs };
      })
      .sort((a, b) => b.mtime - a.mtime);
    for (const { fullPath } of files.slice(this.DEBUG_SNAPSHOTS_TO_KEEP * 2)) {
      fs.rmSync(fullPath, { force: true });
    }
  }

  async applyCookiesToPage(page: Page): Promise<boolean> {
    try {
      const auth = await this.ensureAuthenticated();
      if (auth === null) {
        this.logger.debug("No valid authentication available");
        return false;
      }

      // eslint-disable-next-line @typescript-eslint/no-deprecated
      await page.setCookie(...auth.cookies);
      this.logger.debug(
        `Applied ${String(auth.cookies.length)} cookies to page for authentication`,
      );
      return true;
    } catch (error) {
      this.logger.error(
        `Error applying cookies: ${error instanceof Error ? error.message : "Unknown error"}`,
      );
      return false;
    }
  }

  async getCookiesForWorker(): Promise<Cookie[] | null> {
    try {
      const auth = await this.ensureAuthenticated();
      return auth?.cookies ?? null;
    } catch (error) {
      this.logger.error(
        `Error getting cookies for worker: ${error instanceof Error ? error.message : "Unknown error"}`,
      );
      return null;
    }
  }

  async getCachedCookies(): Promise<Cookie[] | null> {
    try {
      const auth = await this.getCachedAuth();
      if (auth === null || !this.isAuthValid(auth)) {
        return null;
      }
      return auth.cookies;
    } catch {
      return null;
    }
  }

  async getAccessTokens(): Promise<{
    accessToken: string;
    idToken: string;
  } | null> {
    const cached = await this.getCachedTokens();
    if (cached !== null && cached.expiresAt > Date.now() + 60_000) {
      return { accessToken: cached.accessToken, idToken: cached.idToken };
    }

    const auth = await this.getCachedAuth();
    const envRefreshToken = process.env.OTODOM_REFRESH_TOKEN;

    let refreshToken: string | undefined;
    if (envRefreshToken !== undefined && envRefreshToken !== "") {
      refreshToken = envRefreshToken;
    } else {
      if (auth === null || !this.isAuthValid(auth)) {
        this.logger.debug("No cached Otodom session; skipping token refresh");
        return null;
      }
      refreshToken = auth.cookies.find(
        (cookie) => cookie.name === "refresh_token",
      )?.value;
    }

    if (refreshToken === undefined || refreshToken === "") {
      this.logger.debug(
        "No Otodom refresh_token available; cannot refresh access token",
      );
      return null;
    }

    const refreshed = await refreshCognitoTokens(refreshToken);
    if (refreshed === null) {
      this.logger.debug("Otodom Cognito token refresh failed");
      return null;
    }

    if (
      refreshed.refreshToken !== undefined &&
      refreshed.refreshToken !== refreshToken
    ) {
      if (auth === null) {
        this.logger.warn(
          "Otodom rotated the refresh token; update OTODOM_REFRESH_TOKEN with the new value",
        );
      } else {
        await this.persistRotatedRefreshToken(auth, refreshed.refreshToken);
      }
    }

    const expiresAt = Date.now() + refreshed.expiresIn * 1000;
    await this.cacheTokens({
      accessToken: refreshed.accessToken,
      idToken: refreshed.idToken,
      expiresAt,
    });

    this.logger.debug(
      `Otodom access token refreshed (expires in ${String(refreshed.expiresIn)}s)`,
    );

    return { accessToken: refreshed.accessToken, idToken: refreshed.idToken };
  }

  private async getCachedTokens(): Promise<OtodomTokens | null> {
    try {
      const raw = await this.redis.get(this.REDIS_TOKENS_KEY);
      if (raw === null || raw === "") {
        return null;
      }
      return JSON.parse(raw) as OtodomTokens;
    } catch (error) {
      this.logger.warn(
        `Error reading cached tokens: ${error instanceof Error ? error.message : "Unknown error"}`,
      );
      return null;
    }
  }

  private async cacheTokens(tokens: OtodomTokens): Promise<void> {
    try {
      const ttl = Math.max(
        60,
        Math.floor((tokens.expiresAt - Date.now()) / 1000),
      );
      await this.redis.setex(
        this.REDIS_TOKENS_KEY,
        ttl,
        JSON.stringify(tokens),
      );
    } catch (error) {
      this.logger.warn(
        `Error caching tokens: ${error instanceof Error ? error.message : "Unknown error"}`,
      );
    }
  }

  private async persistRotatedRefreshToken(
    auth: OtodomAuthCookies,
    newRefreshToken: string,
  ): Promise<void> {
    const cookies = auth.cookies.map((cookie) =>
      cookie.name === "refresh_token"
        ? { ...cookie, value: newRefreshToken }
        : cookie,
    );
    await this.cacheAuth({ ...auth, cookies });
    this.logger.log("Persisted rotated Otodom refresh token");
  }

  async clearAuth(): Promise<void> {
    try {
      await this.redis.del(this.REDIS_KEY);
      await this.redis.del(this.REDIS_SESSION_KEY);
      await this.redis.del(this.REDIS_TOKENS_KEY);
      this.logger.log("Cleared cached Otodom authentication");
    } catch (error) {
      this.logger.warn(
        `Error clearing auth: ${error instanceof Error ? error.message : "Unknown error"}`,
      );
    }
  }

  async importCookies(input: unknown): Promise<{
    cookieCount: number;
    hasRefreshToken: boolean;
    expiresAt: number;
  }> {
    const cookies = parseImportedCookies(input);
    if (cookies.length === 0) {
      throw new Error("No otodom.pl cookies found in the import");
    }

    const now = Date.now();
    const maxCookieExpiry = Math.max(
      0,
      ...cookies.map((cookie) =>
        cookie.expires > 0 ? cookie.expires * 1000 : 0,
      ),
    );
    const cap = now + IMPORTED_SESSION_MAX_TTL_MS;
    const expiresAt =
      maxCookieExpiry > now ? Math.min(maxCookieExpiry, cap) : cap;

    const sessionCookie = cookies.find(
      (c) =>
        c.name.toLowerCase().includes("session") ||
        c.name.toLowerCase().includes("auth") ||
        c.name.toLowerCase().includes("token"),
    );

    await this.redis.del(this.REDIS_TOKENS_KEY);
    await this.cacheAuth({
      cookies,
      expiresAt,
      sessionId: sessionCookie?.value,
    });
    this.loginCooldownUntil = 0;
    this.consecutiveLoginFailures = 0;

    const hasRefreshToken = cookies.some((c) => c.name === "refresh_token");
    this.logger.log(
      `Imported ${String(cookies.length)} Otodom cookies (refresh_token: ${hasRefreshToken ? "yes" : "no"}), valid until ${new Date(expiresAt).toISOString()}`,
    );

    return { cookieCount: cookies.length, hasRefreshToken, expiresAt };
  }

  async forceReauth(): Promise<OtodomAuthCookies | null> {
    await this.clearAuth();
    return this.ensureAuthenticated();
  }

  async getAuthStatus(): Promise<{
    configured: boolean;
    authenticated: boolean;
    expiresAt?: number;
    cookieCount?: number;
  }> {
    const configured = this.isAuthConfigured();
    const auth = await this.getCachedAuth();

    if (auth === null || !this.isAuthValid(auth)) {
      return { configured, authenticated: false };
    }

    return {
      configured,
      authenticated: true,
      expiresAt: auth.expiresAt,
      cookieCount: auth.cookies.length,
    };
  }
}
