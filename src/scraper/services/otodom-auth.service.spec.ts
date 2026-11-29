import { OtodomAuthService } from "./otodom-auth.service";

const store = new Map<string, string>();

jest.mock("puppeteer", () => ({ launch: jest.fn() }));

jest.mock("ioredis", () =>
  jest.fn().mockImplementation(() => ({
    get: jest.fn(async (key: string) => store.get(key) ?? null),
    setex: jest.fn(async (key: string, _ttl: number, value: string) => {
      store.set(key, value);
      return "OK";
    }),
    del: jest.fn(async (key: string) => {
      store.delete(key);
      return 1;
    }),
  })),
);

type LoginFn = () => Promise<unknown>;

describe("OtodomAuthService", () => {
  const originalEmail = process.env.OTODOM_EMAIL;
  const originalPassword = process.env.OTODOM_PASSWORD;

  beforeEach(() => {
    store.clear();
  });

  afterEach(() => {
    process.env.OTODOM_EMAIL = originalEmail;
    process.env.OTODOM_PASSWORD = originalPassword;
    if (originalEmail === undefined) {
      delete process.env.OTODOM_EMAIL;
    }
    if (originalPassword === undefined) {
      delete process.env.OTODOM_PASSWORD;
    }
    jest.restoreAllMocks();
  });

  it("uses an imported session even without login credentials", async () => {
    delete process.env.OTODOM_EMAIL;
    delete process.env.OTODOM_PASSWORD;
    const service = new OtodomAuthService();

    await service.importCookies([
      { name: "refresh_token", value: "rt", domain: ".otodom.pl" },
    ]);

    const auth = await service.ensureAuthenticated();
    expect(auth?.cookies.map((c) => c.name)).toEqual(["refresh_token"]);
    await expect(service.getAuthStatus()).resolves.toMatchObject({
      configured: false,
      authenticated: true,
      cookieCount: 1,
    });
  });

  it("does not launch a browser login while an imported session is valid", async () => {
    process.env.OTODOM_EMAIL = "user@example.com";
    process.env.OTODOM_PASSWORD = "secret";
    const service = new OtodomAuthService();
    const login = jest
      .spyOn(service as unknown as { performLogin: LoginFn }, "performLogin")
      .mockResolvedValue(null);

    await service.importCookies("refresh_token=rt; id_token=it");
    await service.ensureAuthenticated();

    expect(login).not.toHaveBeenCalled();
  });

  it("backs off exponentially after failed logins", async () => {
    process.env.OTODOM_EMAIL = "user@example.com";
    process.env.OTODOM_PASSWORD = "secret";
    const service = new OtodomAuthService();
    const login = jest
      .spyOn(service as unknown as { performLogin: LoginFn }, "performLogin")
      .mockResolvedValue(null);
    const internals = service as unknown as { loginCooldownUntil: number };

    let now = 1_000_000;
    jest.spyOn(Date, "now").mockImplementation(() => now);

    await service.ensureAuthenticated();
    expect(internals.loginCooldownUntil - now).toBe(5 * 60 * 1000);

    await service.ensureAuthenticated();
    expect(login).toHaveBeenCalledTimes(1);

    now = internals.loginCooldownUntil + 1;
    await service.ensureAuthenticated();
    expect(login).toHaveBeenCalledTimes(2);
    expect(internals.loginCooldownUntil - now).toBe(10 * 60 * 1000);

    for (let index = 0; index < 10; index += 1) {
      now = internals.loginCooldownUntil + 1;
      await service.ensureAuthenticated();
    }
    expect(internals.loginCooldownUntil - now).toBe(6 * 60 * 60 * 1000);
  });
});
