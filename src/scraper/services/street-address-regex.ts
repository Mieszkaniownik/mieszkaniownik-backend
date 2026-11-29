import type { AddressExtractionResult } from "../dto/address-extraction.interface";

const PREFIXES: Record<string, string> = {
  ul: "ul.",
  ulica: "ul.",
  al: "al.",
  aleja: "al.",
  os: "os.",
  osiedle: "os.",
  pl: "pl.",
  plac: "pl.",
};

const STREET_PATTERN = new RegExp(
  String.raw`(?<![\p{L}])(ulica|ul|aleja|al|osiedle|os|plac|pl)\.?\s+` +
    String.raw`((?:\d{1,2}\s+)?\p{Lu}[\p{L}'-]*(?:\s+[\p{L}'-]+){0,3}?)\s+` +
    String.raw`(\d{1,4}[A-Za-z]?(?:\s?\/\s?\d{1,4}[A-Za-z]?)?)(?![\d\p{L}])` +
    String.raw`(?!\s*(?:pok|m2|m²|zł|pln|piętr|pietr))`,
  "iu",
);

const STOP_WORDS = new Set([
  "m2",
  "m²",
  "pok",
  "pokoje",
  "pokój",
  "zł",
  "pln",
  "piętro",
  "pietro",
]);

export function extractStreetAddress(
  title: string,
  description?: string,
): AddressExtractionResult | null {
  const sources: ["title" | "description", string][] = [["title", title]];
  if (description !== undefined && description !== "") {
    sources.push(["description", description]);
  }

  for (const [from, text] of sources) {
    const match = STREET_PATTERN.exec(text);
    if (match === null) {
      continue;
    }
    const [, rawPrefix, rawName, rawNumber] = match;
    const nameWords = rawName.trim().split(/\s+/u);
    if (nameWords.some((word) => STOP_WORDS.has(word.toLowerCase()))) {
      continue;
    }

    const prefix = PREFIXES[rawPrefix.toLowerCase()];
    const street = `${prefix} ${nameWords.join(" ")}`;
    const streetNumber = rawNumber.replaceAll(/\s+/gu, "");
    const inTitle = title.includes(rawName);
    const inDescription = description?.includes(rawName) ?? false;

    return {
      street,
      streetNumber,
      fullAddress: `${street} ${streetNumber}`,
      confidence: 0.9,
      extractedFrom:
        inTitle && inDescription ? "both" : from === "title" ? "title" : "description",
      rawText: description === undefined ? title : `${title}. ${description}`,
    };
  }

  return null;
}
