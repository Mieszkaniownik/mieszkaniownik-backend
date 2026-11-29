import * as puppeteer from "puppeteer";

import { Injectable, Logger } from "@nestjs/common";

import { ScraperProcessor } from "../scraper.processor";
import { BaseScraperService } from "./base-scraper.service";
import type { OlxApiMode } from "./olx-http-scraper.service";
import { OlxHttpScraperService } from "./olx-http-scraper.service";
import { ParameterParserService } from "./parameter-parser.service";
import { ScraperOfferMapperService } from "./scraper-offer-mapper.service";

@Injectable()
export class OlxScraperService {
  private readonly logger = new Logger(OlxScraperService.name);

  constructor(
    private readonly baseService: BaseScraperService,
    private readonly parameterParser: ParameterParserService,
    private readonly mapperService: ScraperOfferMapperService,
    private readonly scraperProcessor: ScraperProcessor,
    private readonly httpScraper: OlxHttpScraperService,
  ) {}

  getApiMode(): OlxApiMode {
    return this.httpScraper.getMode();
  }

  async processOffer(
    page: puppeteer.Page,
    url: string,
    isNew: boolean,
  ): Promise<void> {
    this.logger.log(
      `OLX Service processing offer: ${url} (isNew: ${String(isNew)})`,
    );

    await this.scraperProcessor.processOlxOffer(page, url, isNew);

    this.logger.debug(`OLX Service completed processing: ${url}`);
  }

  async processOfferViaHttp(url: string, isNew: boolean): Promise<boolean> {
    if (!this.httpScraper.isEnabled()) {
      return false;
    }

    const data = await this.httpScraper.fetchOffer(url);
    if (data === null) {
      return false;
    }

    try {
      const extracted = await this.baseService.extractAndGeocodeAddress(
        data.title,
        data.description,
        data.city,
        data.district ?? undefined,
      );

      const summary = await this.baseService.generateSummary(
        data.title,
        data.description,
      );

      let views = data.views;
      if (data.adId !== null) {
        const pageViews = await this.httpScraper.fetchPageViews(data.adId);
        if (pageViews !== null) {
          views = pageViews;
        }
      }

      const dto = this.mapperService.mapOlxToCreateOfferDto({
        url,
        title: data.title,
        price: data.price,
        city: data.city,
        district: data.district,
        footage: data.footage,
        description: data.description,
        summary,
        street: extracted.street,
        streetNumber: extracted.streetNumber,
        latitude: data.latitude ?? extracted.latitude,
        longitude: data.longitude ?? extracted.longitude,
        rooms: data.rooms,
        rentAdditional: data.rentAdditional,
        furniture: data.furniture,
        views,
        createdAt: data.createdAt ?? new Date(),
        isNew,
        images: data.images,
      });

      const { offer } = await this.baseService.saveOffer(dto);
      const offerId = (offer as { id: number }).id;

      await this.baseService.processMatches(offerId);

      this.logger.log(
        `OLX HTTP fast-path saved offer ${String(offerId)} for ${url}`,
      );
      return true;
    } catch (error) {
      this.logger.warn(
        `OLX HTTP fast-path failed for ${url}: ${error instanceof Error ? error.message : "Unknown error"}`,
      );
      return false;
    }
  }
}
