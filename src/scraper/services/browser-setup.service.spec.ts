import { EventEmitter } from "node:events";
import * as puppeteer from "puppeteer";

import { BrowserSetupService } from "./browser-setup.service";
import type { OtodomAuthService } from "./otodom-auth.service";

jest.mock("puppeteer", () => ({ launch: jest.fn() }));
jest.mock("./chromium-executable", () => ({
  resolveChromiumExecutable: () => undefined,
}));

const launchMock = puppeteer.launch as unknown as jest.Mock;

function fakeBrowser() {
  const emitter = new EventEmitter();
  return Object.assign(emitter, {
    close: jest.fn(async () => {
      emitter.emit("disconnected");
    }),
  });
}

describe("BrowserSetupService pool limit", () => {
  let service: BrowserSetupService;
  let inFlight: number;
  let peak: number;

  beforeEach(() => {
    jest.spyOn(process, "on").mockImplementation(() => process);
    inFlight = 0;
    peak = 0;
    launchMock.mockReset();
    launchMock.mockImplementation(async () => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 20));
      inFlight -= 1;
      return fakeBrowser();
    });
    service = new BrowserSetupService({} as OtodomAuthService);
  });

  afterEach(async () => {
    await service.onModuleDestroy();
    jest.restoreAllMocks();
  });

  it("never has more than one OLX browser alive, even with concurrent callers", async () => {
    let alive = 0;
    let peakAlive = 0;

    const worker = async () => {
      const browser = await service.createBrowser(false);
      alive += 1;
      peakAlive = Math.max(peakAlive, alive);
      await new Promise((resolve) => setTimeout(resolve, 5));
      alive -= 1;
      await service.closeBrowser(browser, false);
    };

    await Promise.all([worker(), worker(), worker()]);

    expect(launchMock).toHaveBeenCalledTimes(3);
    expect(peak).toBe(1);
    expect(peakAlive).toBe(1);
  });

  it("releases the reserved slot when a launch fails", async () => {
    launchMock.mockRejectedValueOnce(new Error("boom"));

    await expect(service.createBrowser(true)).rejects.toThrow("boom");

    const browser = await service.createBrowser(true);
    expect(browser).toBeDefined();
    await service.closeBrowser(browser, true);
  });
});
