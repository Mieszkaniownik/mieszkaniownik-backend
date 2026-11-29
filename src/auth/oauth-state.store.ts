import type { Request } from "express";
import Redis from "ioredis";
import { randomBytes } from "node:crypto";

import { Logger } from "@nestjs/common";

const STATE_PREFIX = "oauth:state:";
const STATE_COOKIE = "oauth_state";
const STATE_TTL_SECONDS = 600;

type StoreCallback = (error: Error | null, state?: string) => void;
type VerifyCallback = (
  error: Error | null,
  ok: boolean,
  info?: { message: string },
) => void;

function readCookie(
  header: string | undefined,
  name: string,
): string | undefined {
  if (header === undefined) {
    return undefined;
  }
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index === -1) {
      continue;
    }
    if (part.slice(0, index).trim() === name) {
      return decodeURIComponent(part.slice(index + 1).trim());
    }
  }
  return undefined;
}

export class RedisOAuthStateStore {
  private readonly logger = new Logger(RedisOAuthStateStore.name);
  private readonly redis: Redis;

  constructor() {
    this.redis = new Redis({
      host: process.env.REDIS_HOST ?? "localhost",
      port: Number.parseInt(process.env.REDIS_PORT ?? "6379", 10),
      password: process.env.REDIS_PASSWORD,
    });

    this.redis.on("error", (error: Error) => {
      this.logger.error("OAuth state Redis error:", error.message);
    });
  }

  async store(
    request: Request,
    _meta: unknown,
    callback: StoreCallback,
  ): Promise<void> {
    try {
      const state = randomBytes(32).toString("base64url");
      await this.redis.set(
        `${STATE_PREFIX}${state}`,
        "1",
        "EX",
        STATE_TTL_SECONDS,
      );

      const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
      request.res?.setHeader(
        "Set-Cookie",
        `${STATE_COOKIE}=${state}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${String(STATE_TTL_SECONDS)}${secure}`,
      );

      callback(null, state);
    } catch (error) {
      callback(error as Error);
    }
  }

  async verify(
    request: Request,
    state: string | undefined,
    callback: VerifyCallback,
  ): Promise<void> {
    const cookieState = readCookie(request.headers.cookie, STATE_COOKIE);

    if (
      state === undefined ||
      state === "" ||
      cookieState === undefined ||
      cookieState !== state
    ) {
      callback(null, false, { message: "Invalid authorization state." });
      return;
    }

    try {
      const value = await this.redis.getdel(`${STATE_PREFIX}${state}`);
      const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
      request.res?.setHeader(
        "Set-Cookie",
        `${STATE_COOKIE}=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax${secure}`,
      );

      if (value === null) {
        callback(null, false, {
          message: "Invalid or expired authorization state.",
        });
        return;
      }

      callback(null, true);
    } catch (error) {
      callback(error as Error, false);
    }
  }
}

export const oauthStateStore = new RedisOAuthStateStore();
