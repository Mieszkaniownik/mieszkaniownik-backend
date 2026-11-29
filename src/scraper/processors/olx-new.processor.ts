import { Job } from "bullmq";

import { Processor, WorkerHost } from "@nestjs/bullmq";
import { Logger, OnModuleInit } from "@nestjs/common";

import { ScraperControlService } from "../scraper-control.service";
import { BrowserSetupService } from "../services/browser-setup.service";
import { OlxScraperService } from "../services/olx-scraper.service";

@Processor("olx-new", {
  concurrency: 1,
  lockDuration: 120_000,
})
export class OlxNewProcessor extends WorkerHost implements OnModuleInit {
  private readonly logger = new Logger(OlxNewProcessor.name);

  constructor(
    private readonly olxScraperService: OlxScraperService,
    private readonly browserSetup: BrowserSetupService,
    private readonly control: ScraperControlService,
  ) {
    super();
  }

  onModuleInit() {
    this.logger.log("OlxNewProcessor initialized and ready to process jobs!");
  }

  async process(job: Job<{ url: string; isNew?: boolean }>): Promise<void> {
    if (!(await this.control.isEnabled())) {
      this.logger.debug(
        `Scraper disabled; skipping job ${job.id ?? "unknown"} (${job.data.url})`,
      );
      return;
    }

    const url = job.data.url;
    const isNew = true;
    const mode = this.olxScraperService.getApiMode();

    this.logger.log(
      `Processing NEW OLX offer: ${url} (Job ID: ${job.id ?? "unknown"}, mode: ${mode})`,
    );

    if (
      mode === "preferred" &&
      (await this.olxScraperService.processOfferViaHttp(url, isNew))
    ) {
      this.logger.log(
        `Successfully processed NEW OLX offer via HTTP fast-path: ${url}`,
      );
      return;
    }

    try {
      await this.browserSetup.scrapeWithBrowser(url, false, async (page) => {
        await this.olxScraperService.processOffer(page, url, isNew);
      });

      this.logger.log(`Successfully processed NEW OLX offer: ${url}`);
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

      this.logger.error(`Failed to process NEW OLX offer: ${url}`, error);
      throw error;
    }
  }
}
