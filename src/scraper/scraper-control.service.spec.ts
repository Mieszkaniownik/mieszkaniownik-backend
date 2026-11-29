import { ConflictException } from "@nestjs/common";

import type { AdminAuditService } from "../database/admin-audit.service";
import type { DatabaseService } from "../database/database.service";
import { ScraperControlService } from "./scraper-control.service";

interface FakeQueue {
  name: string;
  pause: jest.Mock;
  resume: jest.Mock;
  getJobCounts: jest.Mock;
}

function createQueue(name: string): FakeQueue {
  return {
    name,
    pause: jest.fn().mockResolvedValue(null),
    resume: jest.fn().mockResolvedValue(null),
    getJobCounts: jest.fn().mockResolvedValue({
      waiting: 0,
      active: 0,
      completed: 0,
      failed: 0,
      delayed: 0,
      paused: 0,
    }),
  };
}

function createService() {
  const queues = [
    createQueue("olx-existing"),
    createQueue("otodom-existing"),
    createQueue("olx-new"),
    createQueue("otodom-new"),
  ];

  let stored: Record<string, unknown> | null = null;

  const database = {
    appSetting: {
      findUnique: jest.fn(() =>
        stored === null ? null : { key: "scraper:control", value: stored },
      ),
      upsert: jest.fn(
        (options: { create: { value: Record<string, unknown> } }) => {
          stored = options.create.value;
          return { key: "scraper:control", value: stored };
        },
      ),
    },
  };

  const audit = { log: jest.fn().mockResolvedValue(null) };

  const service = new ScraperControlService(
    queues[0] as never,
    queues[1] as never,
    queues[2] as never,
    queues[3] as never,
    database as unknown as DatabaseService,
    audit as unknown as AdminAuditService,
  );

  return { service, queues, database, audit };
}

describe("ScraperControlService", () => {
  const originalEnabled = process.env.SCRAPER_ENABLED;

  afterEach(() => {
    if (originalEnabled === undefined) {
      delete process.env.SCRAPER_ENABLED;
    } else {
      process.env.SCRAPER_ENABLED = originalEnabled;
    }
  });

  it("falls back to SCRAPER_ENABLED when no settings row exists", async () => {
    process.env.SCRAPER_ENABLED = "false";
    await expect(createService().service.isEnabled()).resolves.toBe(false);

    process.env.SCRAPER_ENABLED = "true";
    await expect(createService().service.isEnabled()).resolves.toBe(true);
  });

  it("lets an admin start the scraper even when SCRAPER_ENABLED=false", async () => {
    const { service } = createService();
    process.env.SCRAPER_ENABLED = "false";

    await service.start("admin@example.com");

    await expect(service.isEnabled()).resolves.toBe(true);
    await expect(service.getState()).resolves.toMatchObject({ enabled: true });
  });

  it("prefers the persisted state over the environment flag", async () => {
    const { service } = createService();
    process.env.SCRAPER_ENABLED = "true";

    await service.stop("admin@example.com");

    await expect(service.isEnabled()).resolves.toBe(false);
  });

  it("pauses and resumes the queues on stop and start", async () => {
    const { service, queues } = createService();

    await service.stop("admin@example.com");
    for (const queue of queues) {
      expect(queue.pause).toHaveBeenCalledTimes(1);
    }

    await service.start("admin@example.com");
    for (const queue of queues) {
      expect(queue.resume).toHaveBeenCalledTimes(1);
    }
  });

  it("refuses to run when disabled", async () => {
    const { service } = createService();
    await service.stop("admin@example.com");

    await expect(
      service.beginRun("manual", "admin@example.com"),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it("refuses a second run while one is active", async () => {
    const { service } = createService();
    process.env.SCRAPER_ENABLED = "true";

    await service.beginRun("manual", "admin@example.com");

    await expect(
      service.beginRun("manual", "admin@example.com"),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it("records the run result and duration", async () => {
    const { service } = createService();
    process.env.SCRAPER_ENABLED = "true";

    await service.beginRun("manual", "admin@example.com");
    await service.finishRun(false, "boom");

    const state = await service.getState();
    expect(state.running).toBe(false);
    expect(state.lastStatus).toBe("error");
    expect(state.lastError).toBe("boom");
    expect(state.lastDurationMs).toBeGreaterThanOrEqual(0);
  });

  it("writes an audit entry for start and stop", async () => {
    const { service, audit } = createService();

    await service.stop("admin@example.com");
    await service.start("admin@example.com");

    expect(audit.log).toHaveBeenCalledWith("admin@example.com", "scraper.stop");
    expect(audit.log).toHaveBeenCalledWith(
      "admin@example.com",
      "scraper.start",
    );
  });
});
