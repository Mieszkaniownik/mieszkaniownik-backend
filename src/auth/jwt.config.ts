import type { JwtSignOptions } from "@nestjs/jwt";

const MIN_SECRET_LENGTH = 32;

const KNOWN_WEAK_SECRETS = new Set([
  "mieszkaniownik-jwt-secret",
  "mieszkaniownik-jwt-secret-change-this",
  "change-me",
  "changeme",
  "secret",
]);

export function getJwtSecret(): string {
  let secret = process.env.JWT_SECRET?.trim();

  if (secret === undefined || secret === "") {
    if (process.env.NODE_ENV === "test") {
      secret = "test-only-jwt-secret-0123456789abcdef0123456789";
    } else {
      throw new Error(
        "JWT_SECRET is not set. Generate one with `openssl rand -base64 32`.",
      );
    }
  }

  const isWeak =
    secret.length < MIN_SECRET_LENGTH || KNOWN_WEAK_SECRETS.has(secret);

  if (isWeak && process.env.NODE_ENV !== "test") {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        `JWT_SECRET is too weak for production (need at least ${String(MIN_SECRET_LENGTH)} characters and not a known default).`,
      );
    }
    console.warn(
      "[auth] WARNING: JWT_SECRET is weak. Set a 32+ character random value before production.",
    );
  }

  return secret;
}

export function getJwtExpiresIn(): JwtSignOptions["expiresIn"] {
  return (process.env.JWT_EXPIRATION ?? "1h") as JwtSignOptions["expiresIn"];
}
