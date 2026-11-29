/* eslint-disable no-console, new-cap */
import { config } from "dotenv";

import { aiAddressExtractorService } from "./src/scraper/services/ai-address-extractor.service";

config();

async function main(): Promise<void> {
  const service = new aiAddressExtractorService();

  console.log("AI status:", service.getStatus());

  if (!service.isAvailable()) {
    console.log("AI is not available. Set GROQ_API_KEY in .env and retry.");
    return;
  }

  const sampleTitle =
    "Przestronne mieszkanie 3 pokoje przy ul. Floriańska 20/5, Kraków";
  const sampleDescription =
    "Do wynajęcia umeblowane mieszkanie w centrum. Dostępne od zaraz.";

  const address = await service.extractAddress(sampleTitle, sampleDescription);
  console.log("Address extraction result:", address);

  const summary = await service.generateSummary(sampleTitle, sampleDescription);
  console.log("Summary:", summary);
}

void main();
