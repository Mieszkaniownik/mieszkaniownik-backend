export function corsOriginCallback(
  origin: string | undefined,
  callback: (error: Error | null, allow?: boolean) => void,
): void {
  if (origin == null) {
    callback(null, true);
    return;
  }

  const isDevelopment = process.env.NODE_ENV === "development";

  const envOrigins =
    process.env.CORS_ORIGIN?.split(",")
      .map((o) => o.trim())
      .filter(Boolean) ?? [];
  const allowedDomains = [
    "http://mieszkaniownik-dev.local",
    "http://mieszkaniownik-prod.local",
    ...envOrigins,
  ];

  if (allowedDomains.includes(origin)) {
    callback(null, true);
    return;
  }

  if (isDevelopment) {
    console.warn(`[CORS] Allowing origin in development mode: ${origin}`);
    callback(null, true);
    return;
  }

  console.error(`[CORS] Origin not allowed: ${origin}`);
  callback(null, false);
}
