import { Job } from "bullmq";

import { Processor, WorkerHost } from "@nestjs/bullmq";
import { Logger } from "@nestjs/common";

import { ScraperControlService } from "../scraper-control.service";
import { BrowserSetupService } from "../services/browser-setup.service";
import { OtodomScraperService } from "../services/otodom-scraper.service";

@Processor("otodom-existing", {
  concurrency: 1,
  lockDuration: 120_000,
})
export class OtodomExistingProcessor extends WorkerHost {
  private readonly logger = new Logger(OtodomExistingProcessor.name);

  constructor(
    private readonly otodomScraperService: OtodomScraperService,
    private readonly browserSetup: BrowserSetupService,
    private readonly control: ScraperControlService,
  ) {
    super();
  }

  async process(job: Job<{ url: string; isNew?: boolean }>): Promise<void> {
    if (!(await this.control.isEnabled())) {
      this.logger.debug(
        `Scraper disabled; skipping job ${job.id ?? "unknown"} (${job.data.url})`,
      );
      return;
    }

    const url = job.data.url;
    const isNew = false;
    const mode = this.otodomScraperService.getApiMode();

    this.logger.log(`Processing Otodom existing offer: ${url} (mode: ${mode})`);

    if (
      mode === "preferred" &&
      (await this.otodomScraperService.processOfferViaHttp(url, isNew))
    ) {
      this.logger.log(
        `Successfully processed Otodom existing offer via HTTP fast-path: ${url}`,
      );
      return;
    }

    try {
      await this.browserSetup.scrapeWithBrowser(url, true, async (page) => {
        await this.otodomScraperService.processOffer(page, url, isNew);
      });

      this.logger.log(`Successfully processed Otodom existing offer: ${url}`);
    } catch (error) {
      if (
        mode === "fallback" &&
        (await this.otodomScraperService.processOfferViaHttp(url, isNew))
      ) {
        this.logger.warn(
          `Browser scrape failed for ${url}; saved via HTTP fast-path instead`,
        );
        return;
      }

      this.logger.error(
        `Failed to process Otodom existing offer: ${url}`,
        error,
      );
      throw error;
    }
  }
}
