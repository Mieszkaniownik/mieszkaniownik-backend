import { Injectable, Logger } from "@nestjs/common";

import { AnalyseService } from "../analyse/analyse.service";
import type { AnalyseQueryDto } from "../analyse/dto/analyse-query.dto";
import type {
  HeatmapData,
  HeatmapPoint,
  HeatmapQuery,
} from "./dto/heatmap.interface";

const CACHE_TTL_MS = 60_000;
const CACHE_MAX_ENTRIES = 50;
const MAX_IMAGES_PER_POINT = 5;

@Injectable()
export class HeatmapService {
  private readonly logger = new Logger(HeatmapService.name);
  private readonly cache = new Map<
    string,
    { at: number; result: Promise<HeatmapData> }
  >();

  constructor(private readonly analyseService: AnalyseService) {}

  generateHeatmapData(
    query: HeatmapQuery = {},
    userId?: number,
  ): Promise<HeatmapData> {
    if (userId !== undefined) {
      return this.computeHeatmapData(query, userId);
    }

    const key = JSON.stringify(query);
    const now = Date.now();
    const cached = this.cache.get(key);
    if (cached !== undefined && now - cached.at < CACHE_TTL_MS) {
      return cached.result;
    }

    const result = this.computeHeatmapData(query, undefined);
    this.cache.set(key, { at: now, result });
    result.catch(() => {
      if (this.cache.get(key)?.result === result) {
        this.cache.delete(key);
      }
    });
    if (this.cache.size > CACHE_MAX_ENTRIES) {
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) {
        this.cache.delete(oldest);
      }
    }
    return result;
  }

  private async computeHeatmapData(
    query: HeatmapQuery,
    userId?: number,
  ): Promise<HeatmapData> {
    this.logger.log("Generating heatmap data with query:", query);
    this.logger.log(`Applied limit: ${String(Number(query.limit) || 5000)}`);

    const analyzedData = await this.analyseService.analyseOffers(
      query as unknown as AnalyseQueryDto,
      userId,
    );

    this.logger.log(
      `Analyse returned ${String(analyzedData.offers.length)} offers for heatmap`,
    );

    if (analyzedData.offers.length === 0) {
      return {
        points: [],
        avgViews: 0,
        minViews: 0,
        totalOffers: 0,
        avgViewsPerDay: 0,
        maxViewsPerDay: 0,
        minViewsPerDay: 0,
      };
    }

    const points: HeatmapPoint[] = analyzedData.offers.map((offer) => ({
      lat: offer.latitude,
      lng: offer.longitude,
      intensity: offer.normalizedIntensity,
      weight: offer.views,
      offerId: offer.id,
      matchId: offer.matchId,
      title: offer.title,
      price: offer.price,
      footage: offer.footage,
      pricePerSqm: offer.pricePerSqm,
      offerDensity: offer.offerDensity,
      viewsPerDay: offer.viewsPerDay,
      address: (() => {
        if (offer.street !== undefined && offer.streetNumber !== undefined) {
          return `${offer.street} ${offer.streetNumber}`;
        }
        return offer.district ?? offer.city;
      })(),
      images: (offer.images ?? []).slice(0, MAX_IMAGES_PER_POINT),
      link: offer.link,
    }));

    this.logger.log(
      `Generated ${String(points.length)} heatmap points from analyzed data`,
    );

    return {
      points,
      avgViews: analyzedData.stats.avgViews,
      minViews: analyzedData.stats.minViews,
      totalOffers: analyzedData.stats.totalOffers,
      maxPricePerSqm: analyzedData.stats.maxPricePerSqm,
      minPricePerSqm: analyzedData.stats.minPricePerSqm,
      avgPricePerSqm: analyzedData.stats.avgPricePerSqm,
      maxDensity: analyzedData.stats.maxDensity,
      minDensity: analyzedData.stats.minDensity,
      avgDensity: analyzedData.stats.avgDensity,
      maxFootage: analyzedData.stats.maxFootage,
      minFootage: analyzedData.stats.minFootage,
      avgFootage: analyzedData.stats.avgFootage,
      avgViewsPerDay: analyzedData.stats.avgViewsPerDay,
      maxViewsPerDay: analyzedData.stats.maxViewsPerDay,
      minViewsPerDay: analyzedData.stats.minViewsPerDay,
      bounds: analyzedData.stats.bounds,
    };
  }

  async getHeatmapStats(userId?: number) {
    return this.analyseService.getDataAvailabilityStats(userId);
  }
}
