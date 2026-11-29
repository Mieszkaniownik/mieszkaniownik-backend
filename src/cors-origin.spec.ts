import { corsOriginCallback } from "./cors-origin";

describe("corsOriginCallback", () => {
  const env = { ...process.env };
  beforeEach(() => {
    process.env.NODE_ENV = "production";
    process.env.CORS_ORIGIN = "https://mieszkaniownik.ksztabert.eu";
    jest.spyOn(console, "error").mockImplementation(() => undefined);
  });
  afterEach(() => {
    process.env = { ...env };
    jest.restoreAllMocks();
  });

  it("allows the configured origin", () => {
    const cb = jest.fn();
    corsOriginCallback("https://mieszkaniownik.ksztabert.eu", cb);
    expect(cb).toHaveBeenCalledWith(null, true);
  });

  it.each([
    "https://MIESZKANIOWNIK.ksztabert.eu",
    "https://mieszkaniownik.ksztabert.eu:444",
    "https://mieszkaniownik.ksztabert.eu/",
    "https://evil.example",
  ])("denies %s without an error", (origin) => {
    const cb = jest.fn();
    expect(() => corsOriginCallback(origin, cb)).not.toThrow();
    expect(cb).toHaveBeenCalledWith(null, false);
  });
});
