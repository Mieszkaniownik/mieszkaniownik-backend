import { existsSync } from "node:fs";

import { resolveChromiumExecutable } from "./chromium-executable";

jest.mock("node:fs", () => ({ existsSync: jest.fn() }));

const existsSyncMock = existsSync as unknown as jest.Mock;

describe("resolveChromiumExecutable", () => {
  const originalExecutable = process.env.PUPPETEER_EXECUTABLE_PATH;
  const originalChromeBin = process.env.CHROME_BIN;

  afterEach(() => {
    if (originalExecutable === undefined) {
      delete process.env.PUPPETEER_EXECUTABLE_PATH;
    } else {
      process.env.PUPPETEER_EXECUTABLE_PATH = originalExecutable;
    }
    if (originalChromeBin === undefined) {
      delete process.env.CHROME_BIN;
    } else {
      process.env.CHROME_BIN = originalChromeBin;
    }
    existsSyncMock.mockReset();
  });

  it("prefers the configured path when it exists", () => {
    process.env.PUPPETEER_EXECUTABLE_PATH = "/custom/chrome";
    delete process.env.CHROME_BIN;
    existsSyncMock.mockImplementation(
      (path: string) => path === "/custom/chrome",
    );

    expect(resolveChromiumExecutable()).toBe("/custom/chrome");
  });

  it("falls back to a system binary when the configured path is missing", () => {
    process.env.PUPPETEER_EXECUTABLE_PATH = "/missing/chrome";
    delete process.env.CHROME_BIN;
    existsSyncMock.mockImplementation(
      (path: string) => path === "/usr/bin/chromium",
    );

    expect(resolveChromiumExecutable()).toBe("/usr/bin/chromium");
  });

  it("returns undefined when no binary exists so Puppeteer can use its cache", () => {
    delete process.env.PUPPETEER_EXECUTABLE_PATH;
    delete process.env.CHROME_BIN;
    existsSyncMock.mockReturnValue(false);

    expect(resolveChromiumExecutable()).toBeUndefined();
  });
});
