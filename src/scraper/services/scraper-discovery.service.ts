import { load } from "cheerio";

import { Injectable, Logger } from "@nestjs/common";

import { OtodomAuthService } from "./otodom-auth.service";

export type DiscoveryMode = "browser" | "http";

export interface DiscoveryResult {
  offers: string[];
  hasNextPage: boolean;
}

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

const OLX_BASE = "https://www.olx.pl";
const OTODOM_BASE = "https://www.otodom.pl";

@Injectable()
export class ScraperDiscoveryService {
  private readonly logger = new Logger(ScraperDiscoveryService.name);

  constructor(private readonly otodomAuth: OtodomAuthService) {}

  getMode(): DiscoveryMode {
    const raw = (process.env.DISCOVERY_MODE ?? "browser").trim().toLowerCase();
    return raw === "http" ? "http" : "browser";
  }

  async discoverOlxRentalPage(
    pageNumber: number,
    sortOrder: string,
  ): Promise<DiscoveryResult | null> {
    const url = `${OLX_BASE}/nieruchomosci/mieszkania/wynajem/?search[order]=${sortOrder}&page=${String(pageNumber)}`;
    const html = await this.fetchHtml(url);
    if (html === null) {
      return null;
    }
    return this.extractLinks(html, "/d/oferta/", OLX_BASE);
  }

  async discoverOtodomRentalPage(
    pageNumber: number,
  ): Promise<DiscoveryResult | null> {
    const url = `${OTODOM_BASE}/pl/wyniki/wynajem/mieszkanie/cala-polska?ownerTypeSingleSelect=ALL&by=LATEST&direction=DESC&page=${String(pageNumber)}&limit=72`;
    const cookieHeader = await this.getOtodomCookieHeader();
    const html = await this.fetchHtml(url, cookieHeader);
    if (html === null) {
      return null;
    }
    return this.extractLinks(html, "/pl/oferta/", OTODOM_BASE);
  }

  private extractLinks(
    html: string,
    pathFragment: string,
    base: string,
  ): DiscoveryResult {
    const $ = load(html);
    const offers = new Set<string>();

    $("a[href]").each((_, element) => {
      const href = $(element).attr("href");
      if (typeof href !== "string" || !href.includes(pathFragment)) {
        return;
      }
      try {
        const absolute = new URL(href, base).href;
        if (absolute.startsWith(base)) {
          offers.add(absolute);
        }
      } catch {
      }
    });

    const list = [...offers];
    return { offers: list, hasNextPage: list.length > 0 };
  }

  private async getOtodomCookieHeader(): Promise<string> {
    try {
      const cookies = await this.otodomAuth.getCachedCookies();
      if (cookies === null || cookies.length === 0) {
        return "";
      }
      return cookies
        .map((cookie) => `${cookie.name}=${cookie.value}`)
        .join("; ");
    } catch {
      return "";
    }
  }

  private async fetchHtml(
    url: string,
    cookieHeader = "",
  ): Promise<string | null> {
    try {
      const response = await fetch(url, {
        method: "GET",
        headers: {
          "User-Agent": USER_AGENT,
          Accept:
            "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
          "Accept-Language": "pl-PL,pl;q=0.9,en-US;q=0.8,en;q=0.7",
          "Upgrade-Insecure-Requests": "1",
          ...(cookieHeader === "" ? {} : { Cookie: cookieHeader }),
        },
        redirect: "follow",
        signal: AbortSignal.timeout(20_000),
      });

      if (!response.ok) {
        this.logger.warn(
          `Discovery HTTP fetch returned ${String(response.status)} for ${url}`,
        );
        return null;
      }

      const html = await response.text();
      if (html === "" || html.includes("Request blocked")) {
        this.logger.warn(`Discovery HTTP fetch was blocked for ${url}`);
        return null;
      }

      return html;
    } catch (error) {
      this.logger.warn(
        `Discovery HTTP fetch error for ${url}: ${error instanceof Error ? error.message : "Unknown error"}`,
      );
      return null;
    }
  }
}
