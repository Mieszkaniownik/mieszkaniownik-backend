import type { Cookie, CookieSameSite } from "puppeteer";

export const IMPORTED_SESSION_MAX_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const OTODOM_DOMAIN = "otodom.pl";

function isOtodomDomain(domain: string): boolean {
  const bare = domain.replace(/^\./, "").toLowerCase();
  return bare === OTODOM_DOMAIN || bare.endsWith(`.${OTODOM_DOMAIN}`);
}

function toSameSite(value: unknown): CookieSameSite | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  switch (value.toLowerCase()) {
    case "strict": {
      return "Strict";
    }
    case "lax": {
      return "Lax";
    }
    case "none":
    case "no_restriction": {
      return "None";
    }
    default: {
      return undefined;
    }
  }
}

function toExpires(raw: Record<string, unknown>): number {
  const candidate = raw.expirationDate ?? raw.expires;
  if (typeof candidate === "number" && Number.isFinite(candidate)) {
    return candidate > 0 ? candidate : -1;
  }
  return -1;
}

function fromObject(raw: unknown): Cookie | null {
  if (typeof raw !== "object" || raw === null) {
    return null;
  }
  const record = raw as Record<string, unknown>;
  const { name, value } = record;
  if (typeof name !== "string" || name === "" || typeof value !== "string") {
    return null;
  }
  const domain =
    typeof record.domain === "string" && record.domain !== ""
      ? record.domain
      : `.${OTODOM_DOMAIN}`;
  if (!isOtodomDomain(domain)) {
    return null;
  }

  const expires = toExpires(record);
  return {
    name,
    value,
    domain,
    path:
      typeof record.path === "string" && record.path !== "" ? record.path : "/",
    expires,
    size: name.length + value.length,
    httpOnly: record.httpOnly === true,
    secure: record.secure !== false,
    session: expires === -1,
    sameSite: toSameSite(record.sameSite),
  };
}

function fromHeader(header: string): Cookie[] {
  const cleaned = header.replace(/^\s*cookie\s*:/i, "");
  const cookies: Cookie[] = [];
  for (const part of cleaned.split(";")) {
    const index = part.indexOf("=");
    if (index <= 0) {
      continue;
    }
    const name = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    const cookie = fromObject({ name, value });
    if (cookie !== null) {
      cookies.push(cookie);
    }
  }
  return cookies;
}

export function parseImportedCookies(input: unknown): Cookie[] {
  let source: unknown = input;

  if (typeof source === "string") {
    const trimmed = source.trim();
    if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
      try {
        source = JSON.parse(trimmed) as unknown;
      } catch {
        throw new Error("Cookie import looks like JSON but does not parse");
      }
    } else {
      return dedupe(fromHeader(trimmed));
    }
  }

  if (
    typeof source === "object" &&
    source !== null &&
    !Array.isArray(source) &&
    "cookies" in source
  ) {
    source = (source as { cookies: unknown }).cookies;
  }

  if (typeof source === "string") {
    return parseImportedCookies(source);
  }
  if (!Array.isArray(source)) {
    throw new Error(
      "Cookie import must be a cookie array, { cookies: [...] }, or a Cookie header string",
    );
  }

  const cookies = source
    .map((raw) => fromObject(raw))
    .filter((cookie): cookie is Cookie => cookie !== null);
  return dedupe(cookies);
}

function dedupe(cookies: Cookie[]): Cookie[] {
  const byKey = new Map<string, Cookie>();
  for (const cookie of cookies) {
    byKey.set(`${cookie.name}|${cookie.domain}|${cookie.path}`, cookie);
  }
  return [...byKey.values()];
}
