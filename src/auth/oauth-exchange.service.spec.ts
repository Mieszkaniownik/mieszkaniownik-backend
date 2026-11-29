import Redis from "ioredis";

import { OAuthExchangeService } from "./oauth-exchange.service";

jest.mock("ioredis");

const RedisMock = Redis as unknown as jest.Mock;

interface RedisInstanceMock {
  set: jest.Mock;
  getdel: jest.Mock;
  on: jest.Mock;
  quit: jest.Mock;
}

function createService(): {
  service: OAuthExchangeService;
  redis: RedisInstanceMock;
} {
  const service = new OAuthExchangeService();
  const redis = RedisMock.mock.instances[0] as RedisInstanceMock;
  return { service, redis };
}

describe("OAuthExchangeService", () => {
  beforeEach(() => {
    RedisMock.mockClear();
  });

  it("stores the token under a random, TTL-limited key", async () => {
    const { service, redis } = createService();
    redis.set.mockResolvedValue("OK");

    const code = await service.createCode("jwt-token");

    expect(typeof code).toBe("string");
    expect(code.length).toBeGreaterThan(20);
    expect(redis.set).toHaveBeenCalledWith(
      `oauth:exchange:${code}`,
      "jwt-token",
      "EX",
      60,
    );
  });

  it("consumes a code exactly once via GETDEL", async () => {
    const { service, redis } = createService();
    redis.getdel.mockResolvedValue("jwt-token");

    await expect(service.consumeCode("abc")).resolves.toBe("jwt-token");
    expect(redis.getdel).toHaveBeenCalledWith("oauth:exchange:abc");
  });

  it("rejects an empty code without touching Redis", async () => {
    const { service, redis } = createService();

    await expect(service.consumeCode("")).resolves.toBeNull();
    expect(redis.getdel).not.toHaveBeenCalled();
  });
});
