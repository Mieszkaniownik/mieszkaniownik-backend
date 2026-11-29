import { Job } from "bullmq";

import { Processor, WorkerHost } from "@nestjs/bullmq";
import { Logger, OnModuleInit } from "@nestjs/common";

import { ScraperControlService } from "../scraper-control.service";
import { BrowserSetupService } from "../services/browser-setup.service";
import { OtodomScraperService } from "../services/otodom-scraper.service";

@Processor("otodom-new", {
  concurrency: 1,
  lockDuration: 120_000,
})
export class OtodomNewProcessor extends WorkerHost implements OnModuleInit {
  private readonly logger = new Logger(OtodomNewProcessor.name);

  constructor(
    private readonly otodomScraperService: OtodomScraperService,
    private readonly browserSetup: BrowserSetupService,
    private readonly control: ScraperControlService,
  ) {
    super();
  }

  onModuleInit() {
    this.logger.log(
      "OtodomNewProcessor initialized and ready to process jobs!",
    );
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
    const mode = this.otodomScraperService.getApiMode();

    this.logger.log(
      `Processing NEW Otodom offer: ${url} (Job ID: ${job.id ?? "unknown"}, mode: ${mode})`,
    );

    if (
      mode === "preferred" &&
      (await this.otodomScraperService.processOfferViaHttp(url, isNew))
    ) {
      this.logger.log(
        `Successfully processed NEW Otodom offer via HTTP fast-path: ${url}`,
      );
      return;
    }

    try {
      await this.browserSetup.scrapeWithBrowser(url, true, async (page) => {
        await this.otodomScraperService.processOffer(page, url, isNew);
      });

      this.logger.log(`Successfully processed NEW Otodom offer: ${url}`);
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

      this.logger.error(`Failed to process NEW Otodom offer: ${url}`, error);
      throw error;
    }
  }
}
