/* eslint-disable no-console, unicorn/no-process-exit */
import { config } from "dotenv";
import * as fs from "node:fs";

import { fetchOlxPageViews } from "./src/scraper/services/olx-http-scraper.service";
import { parseOlxOfferHtml } from "./src/scraper/services/olx-offer-parser";

config();

async function main(): Promise<void> {
  const target = process.argv.slice(2)[0] as string | undefined;

  if (target === undefined || target === "") {
    console.error(
      "Usage: npm run olx:api:diagnose -- <olx-offer-url | local-html-file>",
    );
    process.exit(1);
  }

  let html: string;
  let url = target;

  if (fs.existsSync(target)) {
    html = fs.readFileSync(target, "utf8");
    url = `file://${target}`;
    console.log(
      `Loaded HTML from file: ${target} (${String(html.length)} bytes)`,
    );
  } else {
    console.log(`Fetching: ${target}`);
    const response = await fetch(target, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        Accept:
          "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "pl-PL,pl;q=0.9,en;q=0.8",
      },
    });
    console.log(`HTTP ${String(response.status)}`);
    html = await response.text();
  }

  const data = parseOlxOfferHtml(html, url);

  if (data === null) {
    console.log(
      "Could not extract essential fields (title/price/city). The browser path would be used instead.",
    );
    return;
  }

  console.log("Extracted offer data:");
  console.log(JSON.stringify(data, null, 2));

  if (data.adId !== null) {
    console.log("\nFetching live view count via GraphQL...");
    const views = await fetchOlxPageViews(data.adId);
    console.log("View count:", views === null ? "unavailable" : String(views));
  }
}

void main();
