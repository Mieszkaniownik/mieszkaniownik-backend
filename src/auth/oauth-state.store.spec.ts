import type { Request } from "express";
import Redis from "ioredis";

import { RedisOAuthStateStore } from "./oauth-state.store";

jest.mock("ioredis");

const RedisMock = Redis as unknown as jest.Mock;

interface RedisInstance {
  set: jest.Mock;
  getdel: jest.Mock;
  on: jest.Mock;
}

function setup(): {
  store: RedisOAuthStateStore;
  redis: RedisInstance;
  request: Request;
  setHeader: jest.Mock;
} {
  const store = new RedisOAuthStateStore();
  const redis = RedisMock.mock.instances.at(-1) as unknown as RedisInstance;
  const setHeader = jest.fn();
  const request = {
    headers: {},
    res: { setHeader },
  } as unknown as Request;
  return { store, redis, request, setHeader };
}

describe("RedisOAuthStateStore", () => {
  beforeEach(() => {
    RedisMock.mockClear();
  });

  it("stores a random state and sets an httpOnly cookie", async () => {
    const { store, redis, request, setHeader } = setup();
    redis.set.mockResolvedValue("OK");

    const state = await new Promise<string | undefined>((resolve, reject) => {
      void store.store(request, {}, (error, generated) => {
        if (error === null) {
          resolve(generated);
        } else {
          reject(error);
        }
      });
    });

    expect(state).toBeDefined();
    expect(redis.set).toHaveBeenCalledWith(
      `oauth:state:${String(state)}`,
      "1",
      "EX",
      600,
    );
    expect(setHeader).toHaveBeenCalledWith(
      "Set-Cookie",
      expect.stringContaining(`oauth_state=${String(state)}`),
    );
    expect(setHeader).toHaveBeenCalledWith(
      "Set-Cookie",
      expect.stringContaining("HttpOnly"),
    );
  });

  it("verifies a matching cookie and consumes the state", async () => {
    const { store, redis, request } = setup();
    request.headers.cookie = "oauth_state=abc123";
    redis.getdel.mockResolvedValue("1");

    const ok = await new Promise<boolean>((resolve, reject) => {
      void store.verify(request, "abc123", (error, result) => {
        if (error === null) {
          resolve(result);
        } else {
          reject(error);
        }
      });
    });

    expect(ok).toBe(true);
    expect(redis.getdel).toHaveBeenCalledWith("oauth:state:abc123");
  });

  it("rejects when the cookie state does not match", async () => {
    const { store, redis, request } = setup();
    request.headers.cookie = "oauth_state=other";

    const ok = await new Promise<boolean>((resolve, reject) => {
      void store.verify(request, "abc123", (error, result) => {
        if (error === null) {
          resolve(result);
        } else {
          reject(error);
        }
      });
    });

    expect(ok).toBe(false);
    expect(redis.getdel).not.toHaveBeenCalled();
  });

  it("rejects an expired or already-consumed state", async () => {
    const { store, redis, request } = setup();
    request.headers.cookie = "oauth_state=abc123";
    redis.getdel.mockResolvedValue(null);

    const ok = await new Promise<boolean>((resolve, reject) => {
      void store.verify(request, "abc123", (error, result) => {
        if (error === null) {
          resolve(result);
        } else {
          reject(error);
        }
      });
    });

    expect(ok).toBe(false);
  });
});
