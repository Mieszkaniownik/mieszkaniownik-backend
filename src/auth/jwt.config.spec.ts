import { getJwtExpiresIn, getJwtSecret } from "./jwt.config";

describe("jwt.config", () => {
  const originalSecret = process.env.JWT_SECRET;
  const originalNodeEnv = process.env.NODE_ENV;

  afterEach(() => {
    if (originalSecret === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = originalSecret;
    }

    if (originalNodeEnv === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = originalNodeEnv;
    }

    jest.restoreAllMocks();
  });

  it("throws when JWT_SECRET is missing outside tests", () => {
    delete process.env.JWT_SECRET;
    process.env.NODE_ENV = "development";

    expect(() => getJwtSecret()).toThrow(/JWT_SECRET is not set/);
  });

  it("rejects weak/default secrets in production", () => {
    process.env.NODE_ENV = "production";
    process.env.JWT_SECRET = "mieszkaniownik-jwt-secret-change-this";

    expect(() => getJwtSecret()).toThrow(/too weak/);
  });

  it("returns a strong secret in production", () => {
    process.env.NODE_ENV = "production";
    const secret = "a".repeat(48);
    process.env.JWT_SECRET = secret;

    expect(getJwtSecret()).toBe(secret);
  });

  it("warns but returns a weak secret in development", () => {
    process.env.NODE_ENV = "development";
    process.env.JWT_SECRET = "short";
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {
    });

    expect(getJwtSecret()).toBe("short");
    expect(warn).toHaveBeenCalled();
  });

  it("defaults token expiry to 1h", () => {
    delete process.env.JWT_EXPIRATION;

    expect(getJwtExpiresIn()).toBe("1h");
  });
});
