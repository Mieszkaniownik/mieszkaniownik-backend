import type { Queue } from "bullmq";

import { InjectQueue } from "@nestjs/bullmq";
import { Injectable, Logger } from "@nestjs/common";

import { BrowserSetupService } from "./browser-setup.service";
import {
  backlogAllowance,
  offerJobId,
  queuedJobs,
} from "./queue-backpressure";
import type { DiscoveryResult } from "./scraper-discovery.service";
import { ScraperDiscoveryService } from "./scraper-discovery.service";

export enum SortOrder {
  NEWEST = "created_at:desc",
  OLDEST = "created_at:asc",
  PRICE_LOW_TO_HIGH = "filter_float_price:asc",
  PRICE_HIGH_TO_LOW = "filter_float_price:desc",
}

@Injectable()
export class ScraperThreadManagerService {
  private readonly logger = new Logger(ScraperThreadManagerService.name);
  private readonly olxBaseUrl = "https://www.olx.pl";
  private readonly otodomBaseUrl = "https://www.otodom.pl";

  constructor(
    @InjectQueue("olx-existing") private readonly olxExistingQueue: Queue,
    @InjectQueue("otodom-existing") private readonly otodomExistingQueue: Queue,
    @InjectQueue("olx-new") private readonly olxNewQueue: Queue,
    @InjectQueue("otodom-new") private readonly otodomNewQueue: Queue,
    private readonly browserSetup: BrowserSetupService,
    private readonly discovery: ScraperDiscoveryService,
  ) {}

  public async startExistingOffersWorkers(): Promise<void> {
    this.logger.log("Starting dedicated workers for existing offers...");

    const olxExistingPromise = this.runEnhancedOlxWorker(false);
    await new Promise((resolve) => setTimeout(resolve, 2000));

    const otodomExistingPromise = this.runEnhancedOtodomWorker(false);

    await Promise.allSettled([olxExistingPromise, otodomExistingPromise]);
  }

  public async startNewOffersWorkers(): Promise<void> {
    this.logger.log("Starting dedicated workers for new offers...");

    const olxNewPromise = this.runEnhancedOlxWorker(true);
    await new Promise((resolve) => setTimeout(resolve, 2000));

    const otodomNewPromise = this.runEnhancedOtodomWorker(true);

    await Promise.allSettled([olxNewPromise, otodomNewPromise]);
  }

  private async discoverOlxPage(
    pageNumber: number,
    sortOrder: string,
  ): Promise<DiscoveryResult> {
    if (this.discovery.getMode() === "http") {
      const result = await this.discovery.discoverOlxRentalPage(
        pageNumber,
        sortOrder,
      );
      if (result !== null) {
        this.logger.log(
          `OLX: HTTP discovery page ${String(pageNumber)} -> ${String(result.offers.length)} offers`,
        );
        return result;
      }
      this.logger.warn(
        `OLX: HTTP discovery failed for page ${String(pageNumber)}; falling back to browser`,
      );
    }

    const url = `${this.olxBaseUrl}/nieruchomosci/mieszkania/wynajem/?search[order]=${sortOrder}&page=${String(pageNumber)}`;
    return this.browserSetup.scrapeWithBrowser<DiscoveryResult>(
      url,
      false,
      async (page) => {
        await page
          .waitForSelector('[data-cy="listing-grid"]', { timeout: 10_000 })
          .catch(() => {
            this.logger.warn(
              `OLX page ${String(pageNumber)}: listing-grid not found`,
            );
          });

        const offers = await page.evaluate(() => {
          const links = [...document.querySelectorAll('a[href*="/d/oferta/"]')];
          const uniqueUrls = new Set<string>();
          for (const a of links) {
            const href = (a as HTMLAnchorElement).href;
            if (href.includes("olx.pl/d/oferta/")) {
              uniqueUrls.add(href);
            }
          }
          return [...uniqueUrls];
        });

        const hasNextPage = await page.evaluate(() => {
          return (
            document.querySelector('[data-testid="pagination-forward"]') !==
              null ||
            document.querySelector('[aria-label="następna strona"]') !== null
          );
        });

        return { offers, hasNextPage };
      },
    );
  }

  private async discoverOtodomPage(
    pageNumber: number,
  ): Promise<DiscoveryResult> {
    if (this.discovery.getMode() === "http") {
      const result = await this.discovery.discoverOtodomRentalPage(pageNumber);
      if (result !== null) {
        this.logger.log(
          `Otodom: HTTP discovery page ${String(pageNumber)} -> ${String(result.offers.length)} offers`,
        );
        return result;
      }
      this.logger.warn(
        `Otodom: HTTP discovery failed for page ${String(pageNumber)}; falling back to browser`,
      );
    }

    const url = `${this.otodomBaseUrl}/pl/wyniki/wynajem/mieszkanie/cala-polska?ownerTypeSingleSelect=ALL&by=LATEST&direction=DESC&page=${String(pageNumber)}&limit=72`;
    return this.browserSetup.scrapeWithBrowser<DiscoveryResult>(
      url,
      true,
      async (page) => {
        await page
          .waitForSelector('[data-cy="search.listing"]', { timeout: 15_000 })
          .catch(() => {
            this.logger.warn(
              `Otodom page ${String(pageNumber)}: search.listing not found`,
            );
          });

        const offers = await page.evaluate(() => {
          const links = [
            ...document.querySelectorAll('a[href*="/pl/oferta/"]'),
          ];
          const uniqueUrls = new Set<string>();
          for (const a of links) {
            const href = (a as HTMLAnchorElement).href;
            if (href.includes("otodom.pl/pl/oferta/")) {
              uniqueUrls.add(href);
            }
          }
          return [...uniqueUrls];
        });

        const hasNextPage = await page.evaluate(() => {
          return (
            document.querySelector('[data-cy="pagination.next-page"]') !==
              null ||
            document.querySelector('[aria-label="następna strona"]') !== null ||
            document.querySelector('[aria-label="Next page"]') !== null
          );
        });

        return { offers, hasNextPage };
      },
    );
  }

  private async runEnhancedOlxWorker(isNewOffersOnly: boolean): Promise<void> {
    const workerType = isNewOffersOnly ? "NEW" : "EXISTING";
    this.logger.log(`Starting OLX worker for ${workerType} offers`);

    const sortOrder = SortOrder.NEWEST;
    const queue = isNewOffersOnly ? this.olxNewQueue : this.olxExistingQueue;
    let pageNumber = 1;
    let hasMore = true;

    while (hasMore && pageNumber <= 10) {
      try {
        this.logger.log(`OLX: Fetching page ${String(pageNumber)}`);

        const result = await this.discoverOlxPage(pageNumber, sortOrder);

        if (result.offers.length > 0) {
          this.logger.log(
            `OLX ${workerType} page ${String(pageNumber)} found ${String(result.offers.length)} offers`,
          );

          const olxAllowance = backlogAllowance(await queuedJobs(queue));
          if (olxAllowance < result.offers.length) {
            this.logger.warn(
              `OLX ${workerType} queue is full; queueing ${String(olxAllowance)} of ${String(result.offers.length)} links`,
            );
          }

          for (const [index, offerUrl] of result.offers
            .slice(0, olxAllowance)
            .entries()) {
            queue
              .add(
                "processOffer",
                { url: offerUrl, isNew: isNewOffersOnly },
                {
                  jobId: offerJobId(offerUrl),
                  priority: isNewOffersOnly ? 1 : 5,
                  attempts: 3,
                  backoff: { type: "exponential", delay: 2000 },
                },
              )
              .then((job) => {
                this.logger.debug(
                  `Queued OLX offer ${String(index + 1)}/${String(result.offers.length)}: ${offerUrl} (Job ID: ${job.id ?? "unknown"})`,
                );
              })
              .catch((error: unknown) => {
                this.logger.error(
                  `Failed to queue OLX offer: ${offerUrl}`,
                  error,
                );
              });
          }

          hasMore = result.hasNextPage;
        } else {
          this.logger.log(
            `OLX page ${String(pageNumber)}: No offers found or extraction failed`,
          );
          hasMore = false;
        }

        pageNumber++;
      } catch (error) {
        this.logger.error(`OLX page ${String(pageNumber)} failed:`, error);
        hasMore = false;
      }
    }

    this.logger.log(
      `OLX ${workerType} worker completed: processed ${String(pageNumber - 1)} pages`,
    );
  }

  private async runEnhancedOtodomWorker(
    isNewOffersOnly: boolean,
  ): Promise<void> {
    const workerType = isNewOffersOnly ? "NEW" : "EXISTING";
    this.logger.log(`Starting Otodom worker for ${workerType} offers`);

    const queue = isNewOffersOnly
      ? this.otodomNewQueue
      : this.otodomExistingQueue;
    let pageNumber = 1;
    let hasMore = true;

    while (hasMore && pageNumber <= 10) {
      try {
        this.logger.log(`Otodom: Fetching page ${String(pageNumber)}`);

        const result = await this.discoverOtodomPage(pageNumber);

        if (result.offers.length > 0) {
          this.logger.log(
            `Otodom ${workerType} page ${String(pageNumber)} found ${String(result.offers.length)} offers`,
          );

          const otodomAllowance = backlogAllowance(await queuedJobs(queue));
          if (otodomAllowance < result.offers.length) {
            this.logger.warn(
              `Otodom ${workerType} queue is full; queueing ${String(otodomAllowance)} of ${String(result.offers.length)} links`,
            );
          }

          for (const [index, offerUrl] of result.offers
            .slice(0, otodomAllowance)
            .entries()) {
            queue
              .add(
                "processOffer",
                { url: offerUrl, isNew: isNewOffersOnly },
                {
                  jobId: offerJobId(offerUrl),
                  priority: isNewOffersOnly ? 1 : 5,
                  attempts: 3,
                  backoff: { type: "exponential", delay: 2000 },
                },
              )
              .then((job) => {
                this.logger.debug(
                  `Queued Otodom offer ${String(index + 1)}/${String(result.offers.length)}: ${offerUrl} (Job ID: ${job.id ?? "unknown"})`,
                );
              })
              .catch((error: unknown) => {
                this.logger.error(
                  `Failed to queue Otodom offer: ${offerUrl}`,
                  error,
                );
              });
          }

          hasMore = result.hasNextPage;
        } else {
          this.logger.log(
            `Otodom page ${String(pageNumber)}: No offers found or extraction failed`,
          );
          hasMore = false;
        }

        pageNumber++;
      } catch (error) {
        this.logger.error(`Otodom page ${String(pageNumber)} failed:`, error);
        hasMore = false;
      }
    }

    this.logger.log(
      `Otodom ${workerType} worker completed: processed ${String(pageNumber - 1)} pages`,
    );
  }
}
