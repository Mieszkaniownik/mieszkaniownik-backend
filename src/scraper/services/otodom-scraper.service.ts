import * as puppeteer from "puppeteer";

import { Injectable, Logger } from "@nestjs/common";

import { BuildingType } from "../../generated/prisma/client";
import { ScraperProcessor } from "../scraper.processor";
import { BaseScraperService } from "./base-scraper.service";
import type { OtodomApiMode } from "./otodom-http-scraper.service";
import { OtodomHttpScraperService } from "./otodom-http-scraper.service";
import { ParameterParserService } from "./parameter-parser.service";
import { ScraperOfferMapperService } from "./scraper-offer-mapper.service";

@Injectable()
export class OtodomScraperService {
  private readonly logger = new Logger(OtodomScraperService.name);

  constructor(
    private readonly baseService: BaseScraperService,
    private readonly parameterParser: ParameterParserService,
    private readonly mapperService: ScraperOfferMapperService,
    private readonly scraperProcessor: ScraperProcessor,
    private readonly httpScraper: OtodomHttpScraperService,
  ) {}

  getApiMode(): OtodomApiMode {
    return this.httpScraper.getMode();
  }

  async processOffer(
    page: puppeteer.Page,
    url: string,
    isNew: boolean,
  ): Promise<void> {
    this.logger.log(
      `Otodom Service processing offer: ${url} (isNew: ${String(isNew)})`,
    );

    await this.scraperProcessor.processOtodomOffer(page, url, isNew);

    this.logger.debug(`Otodom Service completed processing: ${url}`);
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
      const descriptionForExtraction = [data.street, data.description]
        .filter((value): value is string => value !== null && value !== "")
        .join(". ");

      const { street, streetNumber, latitude, longitude } =
        await this.baseService.extractAndGeocodeAddress(
          data.title,
          descriptionForExtraction === "" ? null : descriptionForExtraction,
          data.city,
          data.district ?? undefined,
        );

      const summary = await this.baseService.generateSummary(
        data.title,
        data.description,
      );

      let views = data.views;
      if (data.adId !== null && data.createdAt !== null) {
        const pageViews = await this.httpScraper.fetchPageViews(
          data.adId,
          data.createdAt.toISOString(),
        );
        if (pageViews !== null) {
          views = pageViews;
        }
      }

      const dto = this.mapperService.mapOtodomToCreateOfferDto({
        url,
        title: data.title,
        price: data.price,
        city: data.city,
        district: data.district,
        footage: data.footage,
        description: data.description,
        summary,
        street,
        streetNumber,
        latitude,
        longitude,
        rooms: data.rooms,
        floor: data.floor,
        buildingType: BuildingType.APARTMENT,
        views,
        createdAt: data.createdAt ?? new Date(),
        isNew,
        images: data.images,
      });

      const { offer } = await this.baseService.saveOffer(dto);
      const offerId = (offer as { id: number }).id;

      await this.baseService.processMatches(offerId);

      this.logger.log(
        `Otodom HTTP fast-path saved offer ${String(offerId)} for ${url}`,
      );
      return true;
    } catch (error) {
      this.logger.warn(
        `Otodom HTTP fast-path failed for ${url}: ${error instanceof Error ? error.message : "Unknown error"}`,
      );
      return false;
    }
  }
}
