import type { CheerioAPI } from "cheerio";
import { load } from "cheerio";

import type { OlxOfferData } from "../dto/olx-offer-data.interface";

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

interface PartialOffer {
  title?: string;
  description?: string;
  price?: number;
  city?: string;
  adId?: string;
  district?: string;
  footage?: number;
  rooms?: number;
  rentAdditional?: number;
  furniture?: boolean;
  latitude?: number;
  longitude?: number;
  images?: string[];
  createdAt?: Date;
  views?: number;
}

export function parseOlxOfferHtml(
  html: string,
  url: string,
): OlxOfferData | null {
  const $ = load(html);

  const state = extractPrerenderedState(html);
  const stateData = state === null ? {} : mapState(state);
  const jsonLd = extractJsonLd($);
  const meta = extractMeta($);

  const merged: PartialOffer = { ...meta, ...jsonLd, ...stateData };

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

  let source: OlxOfferData["source"] = "meta";
  if (stateData.title !== undefined || stateData.price !== undefined) {
    source = "state";
  } else if (jsonLd.title !== undefined || jsonLd.price !== undefined) {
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
    footage: toPositiveNumber(merged.footage) ?? null,
    rooms: toPositiveNumber(merged.rooms) ?? null,
    rentAdditional: toPositiveNumber(merged.rentAdditional) ?? null,
    furniture: merged.furniture ?? null,
    latitude: toFiniteNumber(merged.latitude),
    longitude: toFiniteNumber(merged.longitude),
    images: merged.images ?? [],
    createdAt: merged.createdAt ?? null,
    views: Math.max(0, Math.round(merged.views ?? 0)),
    source,
  };
}

function mapState(state: Record<string, unknown>): PartialOffer {
  const stateAd = asRecord(state.ad);
  const ad = asRecord(stateAd?.ad) ?? stateAd;
  if (ad === null) {
    return {};
  }

  const out: PartialOffer = {};

  const title = asString(ad.title);
  if (title !== null) {
    out.title = title;
  }

  const adId = ad.id;
  if (typeof adId === "number" || typeof adId === "string") {
    out.adId = String(adId);
  }

  const description = normalizeString(
    stripHtml(asString(ad.description) ?? ""),
  );
  if (description !== null) {
    out.description = description;
  }

  const priceObject = asRecord(ad.price);
  const regularPrice = asRecord(priceObject?.regularPrice);
  const price =
    toNumber(regularPrice?.value) ??
    toNumber(priceObject?.value) ??
    toNumber(priceObject?.displayValue);
  if (price !== undefined) {
    out.price = price;
  }

  const createdAt = toDate(ad.createdTime) ?? toDate(ad.lastRefreshTime);
  if (createdAt !== undefined) {
    out.createdAt = createdAt;
  }

  const images = normalizeImages(ad.photos);
  if (images !== undefined) {
    out.images = images;
  }

  const location = asRecord(ad.location);
  if (location !== null) {
    const city = asString(location.cityName);
    if (city !== null) {
      out.city = city;
    }
    const district = asString(location.districtName);
    if (district !== null) {
      out.district = district;
    }
  }

  const map = asRecord(ad.map);
  if (map !== null) {
    const latitude = toNumber(map.lat);
    const longitude = toNumber(map.lon);
    if (latitude !== undefined) {
      out.latitude = latitude;
    }
    if (longitude !== undefined) {
      out.longitude = longitude;
    }
  }

  const parameters = ad.params;

  const area = findParameter(
    parameters,
    (key) => key === "m" || key === "area" || key === "powierzchnia",
  );
  if (area !== null) {
    const footage = toNumber(area.normalizedValue ?? area.value);
    if (footage !== undefined) {
      out.footage = footage;
    }
  }

  const rooms = findParameter(parameters, (key) => key === "rooms");
  if (rooms !== null) {
    const roomCount = parseFirstInteger(rooms.value ?? rooms.normalizedValue);
    if (roomCount !== undefined) {
      out.rooms = roomCount;
    }
  }

  const rent = findParameter(parameters, (key) => key === "rent");
  if (rent !== null) {
    const rentValue = toNumber(rent.normalizedValue ?? rent.value);
    if (rentValue !== undefined) {
      out.rentAdditional = rentValue;
    }
  }

  const furniture = findParameter(
    parameters,
    (key, name) =>
      key === "furniture" ||
      key === "furnish" ||
      key === "furnishing" ||
      key === "umeblowane" ||
      name.includes("umeblow"),
  );
  if (furniture !== null) {
    const value = toBoolean(furniture.normalizedValue ?? furniture.value);
    if (value !== undefined) {
      out.furniture = value;
    }
  }

  const views = deepFindNumber(state, VIEW_KEYS);
  if (views !== undefined) {
    out.views = views;
  }

  return out;
}

function extractPrerenderedState(html: string): Record<string, unknown> | null {
  const markerIndex = html.indexOf("__PRERENDERED_STATE__");
  if (markerIndex === -1) {
    return null;
  }

  const assignIndex = html.indexOf("=", markerIndex);
  if (assignIndex === -1) {
    return null;
  }

  const quoteStart = html.indexOf('"', assignIndex);
  if (quoteStart === -1) {
    return null;
  }

  let index = quoteStart + 1;
  let raw = "";
  while (index < html.length && html[index] !== '"') {
    if (html[index] === "\\") {
      raw += html[index];
      if (index + 1 < html.length) {
        raw += html[index + 1];
      }
      index += 2;
      continue;
    }
    raw += html[index];
    index += 1;
  }

  try {
    const jsonString = JSON.parse(`"${raw}"`) as unknown;
    if (typeof jsonString !== "string") {
      return null;
    }
    return asRecord(JSON.parse(jsonString));
  } catch {
    return null;
  }
}

function extractJsonLd($: CheerioAPI): PartialOffer {
  const out: PartialOffer = {};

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
      if (
        types.length > 0 &&
        !types.some((type) => type === "product" || type === "offer")
      ) {
        continue;
      }

      if (out.title === undefined) {
        const title = asString(node.name);
        if (title !== null) {
          out.title = title;
        }
      }
      if (out.description === undefined) {
        const description = asString(node.description);
        if (description !== null) {
          out.description = description;
        }
      }
      if (out.price === undefined) {
        const offers = asRecord(node.offers);
        const price = toNumber(offers?.price ?? node.price);
        if (price !== undefined) {
          out.price = price;
        }
      }
      if (out.images === undefined) {
        const images = normalizeImages(node.image);
        if (images !== undefined) {
          out.images = images;
        }
      }
      if (out.district === undefined) {
        const offers = asRecord(node.offers);
        const areaServed = asRecord(offers?.areaServed);
        const district = asString(areaServed?.name);
        if (district !== null) {
          out.district = district;
        }
      }
    }
  });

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

function findParameter(
  parameters: unknown,
  predicate: (key: string, name: string) => boolean,
): Record<string, unknown> | null {
  if (!Array.isArray(parameters)) {
    return null;
  }
  for (const item of parameters) {
    const record = asRecord(item);
    if (record === null) {
      continue;
    }
    const key = (asString(record.key) ?? "").toLowerCase();
    const name = (asString(record.name) ?? "").toLowerCase();
    if (predicate(key, name)) {
      return record;
    }
  }
  return null;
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
      const url = record.url ?? record.link ?? record.src;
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

function parseFirstInteger(value: unknown): number | undefined {
  if (typeof value === "number") {
    return Number.isFinite(value) ? Math.trunc(value) : undefined;
  }
  if (typeof value !== "string") {
    return undefined;
  }
  const match = /\d+/.exec(value);
  if (match === null) {
    return undefined;
  }
  const parsed = Number.parseInt(match[0], 10);
  return Number.isNaN(parsed) ? undefined : parsed;
}

function toBoolean(value: unknown): boolean | undefined {
  if (typeof value === "boolean") {
    return value;
  }
  if (typeof value !== "string") {
    return undefined;
  }
  const normalized = value.trim().toLowerCase();
  if (["yes", "tak", "true", "1"].includes(normalized)) {
    return true;
  }
  if (["no", "nie", "false", "0"].includes(normalized)) {
    return false;
  }
  return undefined;
}

function deepFindNumber(
  value: unknown,
  keys: Set<string>,
  depth = 0,
): number | undefined {
  if (depth > 10 || value === null || typeof value !== "object") {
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
      const numeric = toNumber(entry);
      if (numeric !== undefined) {
        return numeric;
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
  const stripped = raw.replace(/\s*[•|-]\s*OLX.*$/i, "").trim();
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

function toFiniteNumber(value: number | undefined): number | null {
  return value !== undefined && Number.isFinite(value) ? value : null;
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
