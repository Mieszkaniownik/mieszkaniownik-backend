import { existsSync } from "node:fs";

const SYSTEM_CHROMIUM_CANDIDATES = [
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
];

export function resolveChromiumExecutable(): string | undefined {
  const configured = [
    process.env.PUPPETEER_EXECUTABLE_PATH,
    process.env.CHROME_BIN,
  ].filter((value): value is string => value !== undefined && value !== "");

  return [...configured, ...SYSTEM_CHROMIUM_CANDIDATES].find((candidate) =>
    existsSync(candidate),
  );
}
