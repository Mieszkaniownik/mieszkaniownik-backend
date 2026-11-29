import type { Queue } from "bullmq";

import { InjectQueue } from "@nestjs/bullmq";
import { ConflictException, Injectable, Logger } from "@nestjs/common";

import { AdminAuditService } from "../database/admin-audit.service";
import { DatabaseService } from "../database/database.service";
import { Prisma } from "../generated/prisma/client";

const SETTINGS_KEY = "scraper:control";
const ACTIVE_RUN_TTL_MS = 2 * 60 * 60 * 1000;

export type ScraperTrigger = "cron" | "manual" | "startup";

export interface ScraperControlState {
  enabled: boolean;
  updatedAt?: string;
  updatedBy?: string;
  running?: boolean;
  runStartedAt?: string;
  lastRunAt?: string;
  lastFinishedAt?: string;
  lastStatus?: "success" | "error" | "running";
  lastTrigger?: ScraperTrigger;
  lastError?: string | null;
  lastDurationMs?: number;
}

export interface ScraperStatus {
  state: ScraperControlState;
  running: boolean;
  queues: Record<string, Record<string, number>>;
}

@Injectable()
export class ScraperControlService {
  private readonly logger = new Logger(ScraperControlService.name);
  private readonly queues: Queue[];
  private enabledCache: { value: boolean; at: number } | undefined;
  private static readonly ENABLED_CACHE_TTL_MS = 5000;

  constructor(
    @InjectQueue("olx-existing") olxExisting: Queue,
    @InjectQueue("otodom-existing") otodomExisting: Queue,
    @InjectQueue("olx-new") olxNew: Queue,
    @InjectQueue("otodom-new") otodomNew: Queue,
    private readonly database: DatabaseService,
    private readonly audit: AdminAuditService,
  ) {
    this.queues = [olxExisting, otodomExisting, olxNew, otodomNew];
  }

  private isEnabledByEnv(): boolean {
    return process.env.SCRAPER_ENABLED !== "false";
  }

  async getState(): Promise<ScraperControlState> {
    const row = await this.database.appSetting.findUnique({
      where: { key: SETTINGS_KEY },
    });

    const stored = (row?.value ?? {}) as Partial<ScraperControlState>;

    return {
      ...stored,
      enabled:
        typeof stored.enabled === "boolean"
          ? stored.enabled
          : this.isEnabledByEnv(),
    };
  }

  async isEnabled(): Promise<boolean> {
    const now = Date.now();
    if (
      this.enabledCache !== undefined &&
      now - this.enabledCache.at < ScraperControlService.ENABLED_CACHE_TTL_MS
    ) {
      return this.enabledCache.value;
    }
    const state = await this.getState();
    this.enabledCache = { value: state.enabled, at: now };
    return state.enabled;
  }

  isRunActive(state: ScraperControlState): boolean {
    if (state.running !== true || state.runStartedAt === undefined) {
      return false;
    }

    const startedAt = Date.parse(state.runStartedAt);
    if (Number.isNaN(startedAt)) {
      return false;
    }

    return Date.now() - startedAt < ACTIVE_RUN_TTL_MS;
  }

  private async save(
    patch: Partial<ScraperControlState>,
    actorEmail: string,
  ): Promise<ScraperControlState> {
    const next: ScraperControlState = {
      ...(await this.getState()),
      ...patch,
      updatedAt: new Date().toISOString(),
      updatedBy: actorEmail,
    };

    const value = next as unknown as Prisma.InputJsonValue;

    await this.database.appSetting.upsert({
      where: { key: SETTINGS_KEY },
      create: { key: SETTINGS_KEY, value, updatedBy: actorEmail },
      update: { value, updatedBy: actorEmail },
    });

    this.enabledCache = undefined;

    return next;
  }

  async start(actorEmail: string): Promise<ScraperControlState> {
    const state = await this.save({ enabled: true }, actorEmail);
    await this.resumeQueues();
    await this.audit.log(actorEmail, "scraper.start");
    return state;
  }

  async stop(actorEmail: string): Promise<ScraperControlState> {
    const state = await this.save({ enabled: false }, actorEmail);
    await this.pauseQueues();
    await this.audit.log(actorEmail, "scraper.stop");
    return state;
  }

  async beginRun(
    trigger: ScraperTrigger,
    actorEmail: string,
  ): Promise<ScraperControlState> {
    const state = await this.getState();

    if (!state.enabled) {
      throw new ConflictException("Scraper is disabled");
    }

    if (this.isRunActive(state)) {
      throw new ConflictException("A scraper run is already in progress");
    }

    const now = new Date().toISOString();

    return this.save(
      {
        running: true,
        runStartedAt: now,
        lastRunAt: now,
        lastTrigger: trigger,
        lastStatus: "running",
        lastError: null,
      },
      actorEmail,
    );
  }

  async finishRun(success: boolean, errorMessage?: string): Promise<void> {
    const state = await this.getState();
    const finishedAt = new Date().toISOString();
    const startedAt =
      state.runStartedAt === undefined
        ? Number.NaN
        : Date.parse(state.runStartedAt);

    await this.save(
      {
        running: false,
        lastFinishedAt: finishedAt,
        lastStatus: success ? "success" : "error",
        lastError: success ? null : (errorMessage ?? "Unknown error"),
        lastDurationMs: Number.isNaN(startedAt)
          ? undefined
          : Date.now() - startedAt,
      },
      state.updatedBy ?? "system",
    );
  }

  async status(): Promise<ScraperStatus> {
    const state = await this.getState();

    const queues: Record<string, Record<string, number>> = {};

    await Promise.all(
      this.queues.map(async (queue) => {
        try {
          queues[queue.name] = await queue.getJobCounts(
            "waiting",
            "active",
            "completed",
            "failed",
            "delayed",
            "paused",
          );
        } catch (error) {
          this.logger.warn(
            `Failed to read queue ${queue.name}: ${error instanceof Error ? error.message : String(error)}`,
          );
          queues[queue.name] = {};
        }
      }),
    );

    return { state, running: this.isRunActive(state), queues };
  }

  private async pauseQueues(): Promise<void> {
    await Promise.all(
      this.queues.map(async (queue) => {
        try {
          await queue.pause();
        } catch (error) {
          this.logger.warn(
            `Failed to pause queue ${queue.name}: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }),
    );
  }

  private async resumeQueues(): Promise<void> {
    await Promise.all(
      this.queues.map(async (queue) => {
        try {
          await queue.resume();
        } catch (error) {
          this.logger.warn(
            `Failed to resume queue ${queue.name}: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }),
    );
  }
}
