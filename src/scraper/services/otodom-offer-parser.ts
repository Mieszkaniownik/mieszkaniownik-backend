import type { CheerioAPI } from "cheerio";
import { load } from "cheerio";

import type { OtodomOfferData } from "../dto/otodom-offer-data.interface";

const LISTING_TYPES = new Set([
  "product",
  "offer",
  "realestatelisting",
  "residence",
  "apartment",
  "house",
  "singlefamilyresidence",
  "rentaloffer",
  "accommodation",
]);

const VIEW_KEYS = new Set([
  "views",
  "viewscount",
  "viewcount",
  "viewsamount",
  "viewscounter",
  "pageviews",
  "pageviewcount",
  "displayedcount",
]);

const CITY_KEYS = new Set(["city", "cityname", "addresscity", "citylabel"]);

const DISTRICT_KEYS = new Set(["district", "districtname", "addressregion"]);

interface PartialOffer {
  title?: string;
  description?: string;
  price?: number;
  city?: string;
  adId?: string;
  district?: string;
  street?: string;
  footage?: number;
  rooms?: number;
  floor?: number;
  images?: string[];
  createdAt?: Date;
  views?: number;
}

export function parseOtodomOfferHtml(
  html: string,
  url: string,
): OtodomOfferData | null {
  const $ = load(html);

  const jsonLd = extractJsonLd($);
  const meta = extractMeta($);
  const embedded = extractEmbedded($);

  const merged: PartialOffer = { ...meta, ...jsonLd, ...embedded };

  const title = normalizeString(merged.title);
  const city = normalizeString(merged.city);
  const price = merged.price;

  if (
    title === null ||
    city === null ||
    price === undefined ||
    !Number.isFinite(price) ||
    price <= 0
  ) {
    return null;
  }

  let source: OtodomOfferData["source"] = "meta";
  if (embedded.title !== undefined || embedded.city !== undefined) {
    source = "embedded";
  } else if (jsonLd.title !== undefined || jsonLd.city !== undefined) {
    source = "json-ld";
  }

  return {
    url,
    title,
    price,
    city,
    adId: merged.adId ?? null,
    description: normalizeString(merged.description),
    district: normalizeString(merged.district),
    street: normalizeString(merged.street),
    footage: toPositiveNumber(merged.footage) ?? null,
    rooms: toPositiveNumber(merged.rooms) ?? null,
    floor: toPositiveNumber(merged.floor) ?? null,
    images: merged.images ?? [],
    createdAt: merged.createdAt ?? null,
    views: Math.max(0, Math.round(merged.views ?? 0)),
    source,
  };
}

function extractJsonLd($: CheerioAPI): PartialOffer {
  const result: PartialOffer = {};

  $('script[type="application/ld+json"]').each((_, element) => {
    const raw = $(element).text();
    if (raw === "") {
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return;
    }

    for (const node of flattenJsonLd(parsed)) {
      const types = getTypes(node);
      if (!types.some((type) => LISTING_TYPES.has(type))) {
        continue;
      }

      const mapped = mapJsonLdNode(node);
      if (result.title === undefined && mapped.title !== undefined) {
        result.title = mapped.title;
      }
      if (
        result.description === undefined &&
        mapped.description !== undefined
      ) {
        result.description = mapped.description;
      }
      if (result.price === undefined && mapped.price !== undefined) {
        result.price = mapped.price;
      }
      if (result.city === undefined && mapped.city !== undefined) {
        result.city = mapped.city;
      }
      if (result.district === undefined && mapped.district !== undefined) {
        result.district = mapped.district;
      }
      if (result.street === undefined && mapped.street !== undefined) {
        result.street = mapped.street;
      }
      if (result.footage === undefined && mapped.footage !== undefined) {
        result.footage = mapped.footage;
      }
      if (result.rooms === undefined && mapped.rooms !== undefined) {
        result.rooms = mapped.rooms;
      }
      if (result.floor === undefined && mapped.floor !== undefined) {
        result.floor = mapped.floor;
      }
      if (result.images === undefined && mapped.images !== undefined) {
        result.images = mapped.images;
      }
      if (result.createdAt === undefined && mapped.createdAt !== undefined) {
        result.createdAt = mapped.createdAt;
      }
    }
  });

  return result;
}

function mapJsonLdNode(node: Record<string, unknown>): PartialOffer {
  const out: PartialOffer = {};

  const title = asString(node.name) ?? asString(node.headline);
  if (title !== null) {
    out.title = title;
  }

  const description = asString(node.description);
  if (description !== null) {
    out.description = description;
  }

  const price = toNumber(pickOfferPrice(node));
  if (price !== undefined) {
    out.price = price;
  }

  const images = normalizeImages(node.image);
  if (images !== undefined) {
    out.images = images;
  }

  const createdAt = toDate(
    node.datePosted ?? node.dateCreated ?? node.datePublished,
  );
  if (createdAt !== undefined) {
    out.createdAt = createdAt;
  }

  const address = asRecord(node.address);
  if (address !== null) {
    const city = asString(address.addressLocality);
    if (city !== null) {
      out.city = city;
    }
    const district = asString(address.addressRegion);
    if (district !== null) {
      out.district = district;
    }
    const street = asString(address.streetAddress);
    if (street !== null) {
      out.street = street;
    }
  }

  const rooms = toNumber(node.numberOfRooms);
  if (rooms !== undefined) {
    out.rooms = rooms;
  }

  const floorSize = asRecord(node.floorSize);
  const footage = toNumber(floorSize?.value ?? node.size ?? node.floorSize);
  if (footage !== undefined) {
    out.footage = footage;
  }

  const floor = toNumber(node.floorLevel ?? node.floor);
  if (floor !== undefined) {
    out.floor = floor;
  }

  return out;
}

function extractMeta($: CheerioAPI): PartialOffer {
  const out: PartialOffer = {};

  const title =
    metaContent($, [
      'meta[property="og:title"]',
      'meta[name="twitter:title"]',
    ]) ?? stripSiteName($("title").first().text());
  if (title !== null) {
    out.title = title;
  }

  const description = metaContent($, [
    'meta[property="og:description"]',
    'meta[name="description"]',
  ]);
  if (description !== null) {
    out.description = description;
  }

  const price = toNumber(
    metaContent($, [
      'meta[property="product:price:amount"]',
      'meta[property="og:price:amount"]',
    ]),
  );
  if (price !== undefined) {
    out.price = price;
  }

  const image = metaContent($, [
    'meta[property="og:image"]',
    'meta[name="twitter:image"]',
  ]);
  if (image !== null) {
    out.images = [image];
  }

  return out;
}

function extractEmbedded($: CheerioAPI): PartialOffer {
  const raw = $("#__NEXT_DATA__").text();
  if (raw === "") {
    return {};
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {};
  }

  const out: PartialOffer = {};

  const root = asRecord(parsed);
  const pageProps = asRecord(asRecord(root?.props)?.pageProps);
  const ad = asRecord(pageProps?.ad);
  const unified = asRecord(pageProps?.unifiedAd);

  if (ad !== null) {
    const target = asRecord(ad.target);

    const adId = ad.id;
    if (typeof adId === "number" || typeof adId === "string") {
      out.adId = String(adId);
    }

    const title = asString(ad.title) ?? asString(target?.Title);
    if (title !== null) {
      out.title = title;
    }

    const description = normalizeString(
      stripHtml(asString(ad.description) ?? ""),
    );
    if (description !== null) {
      out.description = description;
    }

    const price = toNumber(target?.Price);
    if (price !== undefined) {
      out.price = price;
    }

    const area = toNumber(target?.Area) ?? embeddedArea(ad.topInformation);
    if (area !== undefined) {
      out.footage = area;
    }

    const rooms = toNumber(target?.Rooms_num);
    if (rooms !== undefined) {
      out.rooms = rooms;
    }

    const floor = toNumber(target?.Floor_no);
    if (floor !== undefined) {
      out.floor = floor;
    }

    const createdAt =
      toDate(ad.createdAt) ?? toDate(asRecord(ad.lifecycle)?.createdAt);
    if (createdAt !== undefined) {
      out.createdAt = createdAt;
    }

    const images = embeddedImages(ad.images);
    if (images !== undefined) {
      out.images = images;
    }

    const location = embeddedLocation(ad, unified);
    if (location.city !== undefined) {
      out.city = location.city;
    }
    if (location.district !== undefined) {
      out.district = location.district;
    }
    if (location.street !== undefined) {
      out.street = location.street;
    }
  }

  const views = deepFindNumber(parsed, VIEW_KEYS);
  if (views !== undefined) {
    out.views = views;
  }

  if (out.city === undefined) {
    const city = deepFindString(parsed, CITY_KEYS);
    if (city !== undefined) {
      out.city = city;
    }
  }
  if (out.district === undefined) {
    const district = deepFindString(parsed, DISTRICT_KEYS);
    if (district !== undefined) {
      out.district = district;
    }
  }

  return out;
}

function embeddedArea(value: unknown): number | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }

  for (const item of value) {
    const record = asRecord(item);
    if (record === null) {
      continue;
    }
    if (asString(record.label) === "area") {
      const values: unknown = record.values;
      const first: unknown = Array.isArray(values)
        ? (values as unknown[])[0]
        : values;
      const area = toNumber(first);
      if (area !== undefined) {
        return area;
      }
    }
  }

  return undefined;
}

function embeddedImages(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }

  const urls: string[] = [];
  for (const item of value) {
    const record = asRecord(item);
    if (record === null) {
      continue;
    }
    const url =
      record.large ??
      record.medium ??
      record.url ??
      record.small ??
      record.thumbnail;
    if (typeof url === "string" && /^https?:\/\//.test(url)) {
      urls.push(url);
    }
  }

  const unique = [...new Set(urls)].slice(0, 10);
  return unique.length > 0 ? unique : undefined;
}

function embeddedLocation(
  ad: Record<string, unknown>,
  unified: Record<string, unknown> | null,
): { city?: string; district?: string; street?: string } {
  const out: { city?: string; district?: string; street?: string } = {};

  const location = asRecord(ad.location);
  const reverseGeocoding = asRecord(location?.reverseGeocoding);
  const entries = reverseGeocoding?.locations;

  if (Array.isArray(entries)) {
    for (const item of entries) {
      const record = asRecord(item);
      if (record === null) {
        continue;
      }
      const level = asString(record.locationLevel);
      const name = asString(record.name);
      if (name === null) {
        continue;
      }
      if (level === "city_or_village" && out.city === undefined) {
        out.city = name;
      }
      if (level === "district" && out.district === undefined) {
        out.district = name;
      }
    }
  }

  const address = asRecord(location?.address);
  const streetObject = asRecord(address?.street);
  const streetFromAddress = asString(streetObject?.name);
  const streetFromUnified = asString(asRecord(unified?.location)?.streetName);
  const street = streetFromAddress ?? streetFromUnified;
  if (street !== null) {
    out.street = street;
  }

  return out;
}

function stripHtml(value: string): string {
  if (value === "") {
    return "";
  }
  const withSpaces = value
    .replaceAll(/<br\s*\/?>/gi, " ")
    .replaceAll(/<\/(p|div|li|h[1-6]|tr)>/gi, " ");
  const text = load(`<body>${withSpaces}</body>`)("body").text();
  return text.replaceAll(/\s+/g, " ").trim();
}

function flattenJsonLd(parsed: unknown): Record<string, unknown>[] {
  if (Array.isArray(parsed)) {
    return parsed.flatMap((item) => flattenJsonLd(item));
  }

  const record = asRecord(parsed);
  if (record === null) {
    return [];
  }

  const graph = record["@graph"];
  if (Array.isArray(graph)) {
    return graph.flatMap((item) => flattenJsonLd(item));
  }

  return [record];
}

function getTypes(node: Record<string, unknown>): string[] {
  const raw = node["@type"];
  if (typeof raw === "string") {
    return [raw.toLowerCase()];
  }
  if (Array.isArray(raw)) {
    return raw
      .filter((value): value is string => typeof value === "string")
      .map((value) => value.toLowerCase());
  }
  return [];
}

function pickOfferPrice(node: Record<string, unknown>): unknown {
  const offers = node.offers;
  if (Array.isArray(offers)) {
    for (const entry of offers) {
      const record = asRecord(entry);
      if (record !== null && record.price !== undefined) {
        return record.price;
      }
    }
    return node.price;
  }
  const record = asRecord(offers);
  if (record !== null && record.price !== undefined) {
    return record.price;
  }
  return node.price;
}

function normalizeImages(value: unknown): string[] | undefined {
  const collected: string[] = [];

  const push = (candidate: unknown): void => {
    if (typeof candidate === "string" && /^https?:\/\//.test(candidate)) {
      collected.push(candidate);
      return;
    }
    const record = asRecord(candidate);
    if (record !== null) {
      const url = record.url ?? record.contentUrl;
      if (typeof url === "string" && /^https?:\/\//.test(url)) {
        collected.push(url);
      }
    }
  };

  if (Array.isArray(value)) {
    for (const item of value) {
      push(item);
    }
  } else if (value !== undefined) {
    push(value);
  }

  const unique = [...new Set(collected)].slice(0, 10);
  return unique.length > 0 ? unique : undefined;
}

function deepFindNumber(
  value: unknown,
  keys: Set<string>,
  depth = 0,
): number | undefined {
  if (depth > 12 || value === null || typeof value !== "object") {
    return undefined;
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      const found = deepFindNumber(item, keys, depth + 1);
      if (found !== undefined) {
        return found;
      }
    }
    return undefined;
  }

  const record = value as Record<string, unknown>;
  for (const [key, entry] of Object.entries(record)) {
    if (keys.has(key.toLowerCase())) {
      const numericValue = toNumber(entry);
      if (numericValue !== undefined) {
        return numericValue;
      }
    }
  }

  for (const entry of Object.values(record)) {
    const found = deepFindNumber(entry, keys, depth + 1);
    if (found !== undefined) {
      return found;
    }
  }

  return undefined;
}

function deepFindString(
  value: unknown,
  keys: Set<string>,
  depth = 0,
): string | undefined {
  if (depth > 12 || value === null || typeof value !== "object") {
    return undefined;
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      const found = deepFindString(item, keys, depth + 1);
      if (found !== undefined) {
        return found;
      }
    }
    return undefined;
  }

  const record = value as Record<string, unknown>;
  for (const [key, entry] of Object.entries(record)) {
    if (keys.has(key.toLowerCase()) && typeof entry === "string") {
      const normalized = normalizeString(entry);
      if (normalized !== null) {
        return normalized;
      }
    }
  }

  for (const entry of Object.values(record)) {
    const found = deepFindString(entry, keys, depth + 1);
    if (found !== undefined) {
      return found;
    }
  }

  return undefined;
}

function metaContent($: CheerioAPI, selectors: string[]): string | null {
  for (const selector of selectors) {
    const normalized = normalizeString($(selector).attr("content"));
    if (normalized !== null) {
      return normalized;
    }
  }
  return null;
}

function stripSiteName(raw: string): string | null {
  const stripped = raw.replace(/\s*[-|]\s*Otodom.*$/i, "").trim();
  return stripped === "" ? null : stripped;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" ? normalizeString(value) : null;
}

function normalizeString(value: string | null | undefined): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

function toPositiveNumber(value: number | undefined): number | undefined {
  return value !== undefined && Number.isFinite(value) && value > 0
    ? value
    : undefined;
}

function toNumber(value: unknown): number | undefined {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : undefined;
  }
  if (typeof value !== "string") {
    return undefined;
  }

  const cleaned = value
    .replaceAll("\u00A0", " ")
    .replaceAll(/\s/g, "")
    .replaceAll(/[^\d.,-]/g, "");

  if (cleaned === "") {
    return undefined;
  }

  let normalized = cleaned;
  if (cleaned.includes(",") && cleaned.includes(".")) {
    normalized = cleaned.replaceAll(".", "").replace(",", ".");
  } else if (cleaned.includes(",")) {
    normalized = cleaned.replace(",", ".");
  }

  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function toDate(value: unknown): Date | undefined {
  if (typeof value !== "string" && typeof value !== "number") {
    return undefined;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}
