/* eslint-disable no-console, unicorn/no-process-exit */
import { config } from "dotenv";
import * as fs from "node:fs";

import { fetchOtodomPageViews } from "./src/scraper/services/otodom-http-scraper.service";
import { parseOtodomOfferHtml } from "./src/scraper/services/otodom-offer-parser";

config();

async function main(): Promise<void> {
  const target = process.argv.slice(2)[0] as string | undefined;

  if (target === undefined || target === "") {
    console.error(
      "Usage: npm run otodom:api:diagnose -- <otodom-offer-url | local-html-file>",
    );
    console.error(
      'Tip: set OTODOM_COOKIE="name=value; name2=value2" to include session cookies.',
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
    const cookie = process.env.OTODOM_COOKIE ?? "";
    console.log(`Fetching: ${target}${cookie === "" ? "" : " (with cookies)"}`);
    const response = await fetch(target, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        Accept:
          "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "pl-PL,pl;q=0.9,en;q=0.8",
        ...(cookie === "" ? {} : { Cookie: cookie }),
      },
    });
    console.log(`HTTP ${String(response.status)}`);
    html = await response.text();
  }

  const data = parseOtodomOfferHtml(html, url);

  if (data === null) {
    console.log(
      "Could not extract essential fields (title/price/city). The browser path would be used instead.",
    );
    return;
  }

  console.log("Extracted offer data:");
  console.log(JSON.stringify(data, null, 2));

  const cookie = process.env.OTODOM_COOKIE ?? "";
  if (data.adId !== null && data.createdAt !== null && cookie !== "") {
    console.log("\nFetching live view count (authenticated)...");
    const views = await fetchOtodomPageViews(
      data.adId,
      data.createdAt.toISOString(),
      cookie,
    );
    console.log("View count:", views === null ? "unavailable" : String(views));
  }
}

void main();
