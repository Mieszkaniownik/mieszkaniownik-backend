import Redis from "ioredis";
import { randomBytes } from "node:crypto";

import { Injectable, Logger, OnModuleDestroy } from "@nestjs/common";

const CODE_PREFIX = "oauth:exchange:";
const CODE_TTL_SECONDS = 60;

@Injectable()
export class OAuthExchangeService implements OnModuleDestroy {
  private readonly logger = new Logger(OAuthExchangeService.name);
  private readonly redis: Redis;

  constructor() {
    this.redis = new Redis({
      host: process.env.REDIS_HOST ?? "localhost",
      port: Number.parseInt(process.env.REDIS_PORT ?? "6379", 10),
      password: process.env.REDIS_PASSWORD,
    });

    this.redis.on("error", (error: Error) => {
      this.logger.error("OAuth exchange Redis error:", error.message);
    });
  }

  async createCode(token: string): Promise<string> {
    const code = randomBytes(32).toString("base64url");
    await this.redis.set(
      `${CODE_PREFIX}${code}`,
      token,
      "EX",
      CODE_TTL_SECONDS,
    );
    return code;
  }

  async consumeCode(code: string): Promise<string | null> {
    if (code === "") {
      return null;
    }
    return this.redis.getdel(`${CODE_PREFIX}${code}`);
  }

  async onModuleDestroy(): Promise<void> {
    await this.redis.quit();
  }
}
