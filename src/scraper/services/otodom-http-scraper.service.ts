import type { Cookie } from "puppeteer";

import { Injectable, Logger } from "@nestjs/common";

import type { OtodomOfferData } from "../dto/otodom-offer-data.interface";
import { OtodomAuthService } from "./otodom-auth.service";
import { buildCookieHeaderWithTokens } from "./otodom-cognito";
import { parseOtodomOfferHtml } from "./otodom-offer-parser";

export type OtodomApiMode = "off" | "fallback" | "preferred";

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

const OTODOM_STATS_URL = "https://www.otodom.pl/api/query";

const OTODOM_STATS_QUERY =
  "query AdPageStatistics($adID: ID!, $from: DateTime!) { adPageStatistics(advertId: $adID, from: $from) { __typename ... on AdPageStatistics { savedCount viewsCount } } }";

export async function fetchOtodomPageViews(
  adId: string,
  from: string,
  cookieHeader: string,
): Promise<number | null> {
  if (cookieHeader === "") {
    return null;
  }

  try {
    const response = await fetch(OTODOM_STATS_URL, {
      method: "POST",
      headers: {
        accept: "*/*",
        "accept-language": "pl",
        "content-type": "application/json",
        referer: "https://www.otodom.pl/",
        "user-agent": USER_AGENT,
        "apollo-require-preflight": "true",
        Cookie: cookieHeader,
      },
      body: JSON.stringify({
        operationName: "AdPageStatistics",
        variables: { adID: adId, from },
        query: OTODOM_STATS_QUERY,
      }),
      signal: AbortSignal.timeout(10_000),
    });

    if (!response.ok) {
      return null;
    }

    const payload = (await response.json()) as {
      data?: { adPageStatistics?: { viewsCount?: number } };
    };
    const value = payload.data?.adPageStatistics?.viewsCount;
    return typeof value === "number" && Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

@Injectable()
export class OtodomHttpScraperService {
  private readonly logger = new Logger(OtodomHttpScraperService.name);
  private readonly userAgent = USER_AGENT;
  private readonly timeoutMs = 20_000;

  constructor(private readonly otodomAuth: OtodomAuthService) {}

  getMode(): OtodomApiMode {
    const raw = (process.env.OTODOM_API_MODE ?? "off").trim().toLowerCase();
    if (raw === "preferred" || raw === "fallback") {
      return raw;
    }
    return "off";
  }

  isEnabled(): boolean {
    return this.getMode() !== "off";
  }

  async fetchPageViews(adId: string, from: string): Promise<number | null> {
    const [tokens, cookies] = await Promise.all([
      this.otodomAuth.getAccessTokens(),
      this.otodomAuth.getCachedCookies(),
    ]);

    if (tokens === null && (cookies === null || cookies.length === 0)) {
      this.logger.debug(
        `Otodom view count skipped for ad ${adId}: no session or token`,
      );
      return null;
    }

    const cookieHeader = buildCookieHeaderWithTokens(
      cookies ?? [],
      tokens,
      process.env.OTODOM_REFRESH_TOKEN,
    );
    const views = await fetchOtodomPageViews(adId, from, cookieHeader);
    if (views === null) {
      this.logger.debug(`Otodom view count unavailable for ad ${adId}`);
    }
    return views;
  }

  async fetchOffer(url: string): Promise<OtodomOfferData | null> {
    const html = await this.fetchHtml(url);
    if (html === null) {
      return null;
    }

    try {
      const data = parseOtodomOfferHtml(html, url);
      if (data === null) {
        this.logger.debug(
          `Otodom HTTP fast-path could not extract essential fields from ${url}`,
        );
        return null;
      }
      this.logger.log(
        `Otodom HTTP fast-path extracted "${data.title}" (${String(data.price)} PLN, ${data.city}, views: ${String(data.views)}, source: ${data.source})`,
      );
      return data;
    } catch (error) {
      this.logger.warn(
        `Otodom HTTP fast-path parse error for ${url}: ${error instanceof Error ? error.message : "Unknown error"}`,
      );
      return null;
    }
  }

  private async fetchHtml(url: string): Promise<string | null> {
    try {
      const cookies = await this.otodomAuth.getCachedCookies();
      const cookieHeader = this.buildCookieHeader(cookies);

      const response = await fetch(url, {
        method: "GET",
        headers: {
          "User-Agent": this.userAgent,
          Accept:
            "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
          "Accept-Language": "pl-PL,pl;q=0.9,en-US;q=0.8,en;q=0.7",
          "Upgrade-Insecure-Requests": "1",
          Referer: "https://www.otodom.pl/",
          ...(cookieHeader === "" ? {} : { Cookie: cookieHeader }),
        },
        redirect: "follow",
        signal: AbortSignal.timeout(this.timeoutMs),
      });

      if (!response.ok) {
        this.logger.warn(
          `Otodom HTTP fetch returned ${String(response.status)} for ${url} - falling back to browser`,
        );
        return null;
      }

      const html = await response.text();
      if (html === "" || html.includes("Request blocked")) {
        this.logger.warn(
          `Otodom HTTP fetch was blocked for ${url} - falling back to browser`,
        );
        return null;
      }

      return html;
    } catch (error) {
      this.logger.warn(
        `Otodom HTTP fetch error for ${url}: ${error instanceof Error ? error.message : "Unknown error"}`,
      );
      return null;
    }
  }

  private buildCookieHeader(cookies: Cookie[] | null): string {
    if (cookies === null || cookies.length === 0) {
      return "";
    }
    return cookies.map((cookie) => `${cookie.name}=${cookie.value}`).join("; ");
  }
}
