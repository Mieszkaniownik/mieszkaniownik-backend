import { Job } from "bullmq";

import { Processor, WorkerHost } from "@nestjs/bullmq";
import { Logger } from "@nestjs/common";

import { ScraperControlService } from "../scraper-control.service";
import { BrowserSetupService } from "../services/browser-setup.service";
import { OlxScraperService } from "../services/olx-scraper.service";

@Processor("olx-existing", {
  concurrency: 1,
  lockDuration: 120_000,
})
export class OlxExistingProcessor extends WorkerHost {
  private readonly logger = new Logger(OlxExistingProcessor.name);

  constructor(
    private readonly olxScraperService: OlxScraperService,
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
    const mode = this.olxScraperService.getApiMode();

    this.logger.log(`Processing OLX existing offer: ${url} (mode: ${mode})`);

    if (
      mode === "preferred" &&
      (await this.olxScraperService.processOfferViaHttp(url, isNew))
    ) {
      this.logger.log(
        `Successfully processed OLX existing offer via HTTP fast-path: ${url}`,
      );
      return;
    }

    try {
      await this.browserSetup.scrapeWithBrowser(url, false, async (page) => {
        await this.olxScraperService.processOffer(page, url, isNew);
      });

      this.logger.log(`Successfully processed OLX existing offer: ${url}`);
    } catch (error) {
      if (
        mode === "fallback" &&
        (await this.olxScraperService.processOfferViaHttp(url, isNew))
      ) {
        this.logger.warn(
          `Browser scrape failed for ${url}; saved via HTTP fast-path instead`,
        );
        return;
      }

      this.logger.error(`Failed to process OLX existing offer: ${url}`, error);
      throw error;
    }
  }
}
