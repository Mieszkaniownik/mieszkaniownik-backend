import { Injectable, Logger } from "@nestjs/common";

import type { OlxOfferData } from "../dto/olx-offer-data.interface";
import { parseOlxOfferHtml } from "./olx-offer-parser";

export type OlxApiMode = "off" | "fallback" | "preferred";

const OLX_GRAPHQL_URL =
  "https://production-graphql.eu-sharedservices.olxcdn.com/graphql";

const OLX_PAGE_VIEWS_QUERY = `query PageViews($adId: String!) {
  myAds {
    pageViews(adId: $adId) {
      pageViews
    }
  }
}`;

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

export async function fetchOlxPageViews(adId: string): Promise<number | null> {
  const endpoint = process.env.OLX_GRAPHQL_URL ?? OLX_GRAPHQL_URL;
  const token = process.env.OLX_AUTH_TOKEN;
  const authorization =
    token === undefined || token === "" ? "ANONYMOUS" : token;

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        accept: "*/*",
        "accept-language": "pl",
        authorization,
        "content-type": "application/json",
        origin: "https://www.olx.pl",
        referer: "https://www.olx.pl/",
        site: "olxpl",
        "user-agent": USER_AGENT,
        "x-client": "DESKTOP",
      },
      body: JSON.stringify({
        operationName: "PageViews",
        query: OLX_PAGE_VIEWS_QUERY,
        variables: { adId },
      }),
      signal: AbortSignal.timeout(10_000),
    });

    if (!response.ok) {
      return null;
    }

    const payload = (await response.json()) as {
      data?: { myAds?: { pageViews?: { pageViews?: number } } };
    };
    const value = payload.data?.myAds?.pageViews?.pageViews;
    return typeof value === "number" && Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

@Injectable()
export class OlxHttpScraperService {
  private readonly logger = new Logger(OlxHttpScraperService.name);
  private readonly userAgent = USER_AGENT;
  private readonly timeoutMs = 20_000;

  getMode(): OlxApiMode {
    const raw = (process.env.OLX_API_MODE ?? "off").trim().toLowerCase();
    if (raw === "preferred" || raw === "fallback") {
      return raw;
    }
    return "off";
  }

  isEnabled(): boolean {
    return this.getMode() !== "off";
  }

  async fetchPageViews(adId: string): Promise<number | null> {
    const views = await fetchOlxPageViews(adId);
    if (views === null) {
      this.logger.debug(`OLX view count unavailable for ad ${adId}`);
    }
    return views;
  }

  async fetchOffer(url: string): Promise<OlxOfferData | null> {
    const html = await this.fetchHtml(url);
    if (html === null) {
      return null;
    }

    try {
      const data = parseOlxOfferHtml(html, url);
      if (data === null) {
        this.logger.debug(
          `OLX HTTP fast-path could not extract essential fields from ${url}`,
        );
        return null;
      }
      this.logger.log(
        `OLX HTTP fast-path extracted "${data.title}" (${String(data.price)} PLN, ${data.city}, views: ${String(data.views)}, source: ${data.source})`,
      );
      return data;
    } catch (error) {
      this.logger.warn(
        `OLX HTTP fast-path parse error for ${url}: ${error instanceof Error ? error.message : "Unknown error"}`,
      );
      return null;
    }
  }

  private async fetchHtml(url: string): Promise<string | null> {
    try {
      const response = await fetch(url, {
        method: "GET",
        headers: {
          "User-Agent": this.userAgent,
          Accept:
            "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
          "Accept-Language": "pl-PL,pl;q=0.9,en-US;q=0.8,en;q=0.7",
          "Upgrade-Insecure-Requests": "1",
          Referer: "https://www.olx.pl/",
        },
        redirect: "follow",
        signal: AbortSignal.timeout(this.timeoutMs),
      });

      if (!response.ok) {
        this.logger.warn(
          `OLX HTTP fetch returned ${String(response.status)} for ${url} - falling back to browser`,
        );
        return null;
      }

      const html = await response.text();
      if (html === "" || html.includes("Request blocked")) {
        this.logger.warn(
          `OLX HTTP fetch was blocked for ${url} - falling back to browser`,
        );
        return null;
      }

      return html;
    } catch (error) {
      this.logger.warn(
        `OLX HTTP fetch error for ${url}: ${error instanceof Error ? error.message : "Unknown error"}`,
      );
      return null;
    }
  }
}
