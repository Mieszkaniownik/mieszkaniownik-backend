import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";

import { DatabaseService } from "../database/database.service";
import { Offer } from "../generated/prisma/client";
import { CreateOfferDto } from "./dto/create-offer.dto";
import { UpdateOfferDto } from "./dto/update-offer.dto";

const MAX_INT4 = 2_147_483_647;

const MIN_OFFERS_PER_CITY = 3;
const LOCATIONS_CACHE_MS = 10 * 60_000;

export interface LocationOption {
  name: string;
  offers: number;
}

export interface CityLocations extends LocationOption {
  districts: LocationOption[];
}

@Injectable()
export class OfferService {
  private readonly logger = new Logger(OfferService.name);

  private locationsCache: { at: number; value: CityLocations[] } | null = null;

  constructor(private readonly database: DatabaseService) {}

  async getLocations(): Promise<CityLocations[]> {
    const now = Date.now();
    if (
      this.locationsCache !== null &&
      now - this.locationsCache.at < LOCATIONS_CACHE_MS
    ) {
      return this.locationsCache.value;
    }

    const rows = await this.database.offer.groupBy({
      by: ["city", "district"],
      where: { city: { notIn: ["", "Nieznane"] } },
      _count: { _all: true },
    });

    const cities = new Map<string, CityLocations>();
    for (const row of rows) {
      const city = row.city.trim();
      if (city === "") {
        continue;
      }
      const entry = cities.get(city) ?? { name: city, offers: 0, districts: [] };
      entry.offers += row._count._all;
      const district = row.district?.trim() ?? "";
      if (district !== "") {
        entry.districts.push({ name: district, offers: row._count._all });
      }
      cities.set(city, entry);
    }

    const value = [...cities.values()]
      .filter((city) => city.offers >= MIN_OFFERS_PER_CITY)
      .sort((a, b) => b.offers - a.offers || a.name.localeCompare(b.name, "pl"))
      .map((city) => ({
        ...city,
        districts: city.districts.sort((a, b) =>
          a.name.localeCompare(b.name, "pl"),
        ),
      }));

    this.locationsCache = { at: now, value };
    return value;
  }

  async findAll(
    page = 1,
    limit = 20,
  ): Promise<{
    total: number;
    page: number;
    limit: number;
    offers: Offer[];
  }> {
    const take = Math.min(Math.max(limit, 1), 100);
    const currentPage = Math.max(page, 1);

    const [total, offers] = await Promise.all([
      this.database.offer.count(),
      this.database.offer.findMany({
        orderBy: { createdAt: "desc" },
        skip: (currentPage - 1) * take,
        take,
      }),
    ]);

    return { total, page: currentPage, limit: take, offers };
  }

  async findOne(id: number): Promise<Offer> {
    if (id > MAX_INT4) {
      throw new NotFoundException(`Offer with ID ${String(id)} not found`);
    }
    const offer = await this.database.offer.findUnique({ where: { id } });
    if (offer === null) {
      throw new NotFoundException(`Offer with ID ${String(id)} not found`);
    }
    return offer;
  }

  async findByLink(link: string): Promise<Offer | null> {
    return this.database.offer.findUnique({ where: { link } });
  }

  async findOneOrCreate(createOfferDto: CreateOfferDto): Promise<{
    offer: Offer;
    created: boolean;
  }> {
    const { link } = createOfferDto;

    if (!link) {
      throw new Error("Link is required to create or update an offer");
    }

    const existingOffer = await this.database.offer.findUnique({
      where: { link },
    });

    if (existingOffer === null) {
      this.logger.debug(`Creating new offer: ${link}`);
      const newOffer = await this.create(createOfferDto);
      return { offer: newOffer, created: true };
    }

    this.logger.debug(`Updating existing offer: ${link}`);
    const updatedOffer = await this.update(
      existingOffer.id,
      createOfferDto as UpdateOfferDto,
    );
    return { offer: updatedOffer, created: false };
  }

  async create(createOfferDto: CreateOfferDto): Promise<Offer> {
    const existing = await this.database.offer.findFirst({
      where: {
        link: createOfferDto.link,
      },
    });

    if (existing !== null) {
      throw new ConflictException("Offer with this link already exists");
    }

    const dataToCreate = Object.assign({}, createOfferDto, {
      createdAt: createOfferDto.createdAt ?? new Date(),
    });

    return this.database.offer.create({
      data: dataToCreate,
    });
  }

  async update(id: number, updateOfferDto: UpdateOfferDto): Promise<Offer> {
    await this.findOne(id);

    return this.database.offer.update({
      where: { id },
      data: Object.assign({}, updateOfferDto, {
        updatedAt: new Date(),
      }),
    });
  }

  async remove(id: number): Promise<Offer> {
    await this.findOne(id);
    return this.database.offer.delete({
      where: { id },
    });
  }

  async deleteExpiredOffers(): Promise<{ count: number }> {
    const thresholdDate = new Date();
    thresholdDate.setMonth(thresholdDate.getMonth() - 3);

    const result = await this.database.offer.deleteMany({
      where: {
        updatedAt: {
          lte: thresholdDate,
        },
        available: false,
      },
    });

    return { count: result.count };
  }

  async markAsUnavailable(id: number): Promise<Offer> {
    await this.findOne(id);
    return this.database.offer.update({
      where: { id },
      data: {
        available: false,
        updatedAt: new Date(),
      },
    });
  }

  async getStatistics(): Promise<{
    total: number;
    available: number;
    bySource: Record<string, number>;
    byCity: Record<string, number>;
  }> {
    const [total, available, bySource, byCity] = await Promise.all([
      this.database.offer.count(),
      this.database.offer.count({ where: { available: true } }),
      this.database.offer.groupBy({
        by: ["source"],
        _count: { id: true },
      }),
      this.database.offer.groupBy({
        by: ["city"],
        _count: { id: true },
        orderBy: {
          _count: {
            id: "desc",
          },
        },
        take: 10,
      }),
    ]);

    return {
      total,
      available,
      bySource: Object.fromEntries(
        bySource.map((item) => [item.source, item._count.id]),
      ),
      byCity: Object.fromEntries(
        byCity.map((item) => [item.city, item._count.id]),
      ),
    };
  }
}
