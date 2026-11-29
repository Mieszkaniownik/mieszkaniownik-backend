import { parseImportedCookies } from "./otodom-cookie-import";

describe("parseImportedCookies", () => {
  it("parses a Cookie-Editor export and keeps only otodom.pl cookies", () => {
    const cookies = parseImportedCookies([
      {
        name: "refresh_token",
        value: "rt",
        domain: ".otodom.pl",
        path: "/",
        expirationDate: 1_900_000_000.5,
        httpOnly: true,
        secure: true,
        sameSite: "no_restriction",
      },
      { name: "id_token", value: "it", domain: "www.otodom.pl" },
      { name: "_ga", value: "x", domain: ".google.com" },
      { name: "evil", value: "x", domain: "nototodom.pl" },
    ]);

    expect(cookies.map((c) => c.name)).toEqual(["refresh_token", "id_token"]);
    expect(cookies[0]).toMatchObject({
      expires: 1_900_000_000.5,
      session: false,
      httpOnly: true,
      sameSite: "None",
    });
    expect(cookies[1]).toMatchObject({ path: "/", expires: -1, session: true });
  });

  it("accepts { cookies: [...] } and DevTools-style `expires`", () => {
    const cookies = parseImportedCookies({
      cookies: [
        { name: "a", value: "1", domain: ".otodom.pl", expires: 1_800_000_000 },
      ],
    });
    expect(cookies).toHaveLength(1);
    expect(cookies[0].expires).toBe(1_800_000_000);
  });

  it("parses a raw Cookie header, with or without the `Cookie:` prefix", () => {
    const cookies = parseImportedCookies({
      cookies: "Cookie: refresh_token=abc=def; id_token=xyz;  ; junk",
    });
    expect(cookies.map((c) => [c.name, c.value, c.domain])).toEqual([
      ["refresh_token", "abc=def", ".otodom.pl"],
      ["id_token", "xyz", ".otodom.pl"],
    ]);
  });

  it("accepts a JSON string body", () => {
    const cookies = parseImportedCookies(
      JSON.stringify([{ name: "a", value: "1", domain: "otodom.pl" }]),
    );
    expect(cookies).toHaveLength(1);
  });

  it("lets later duplicates win", () => {
    const cookies = parseImportedCookies([
      { name: "a", value: "old", domain: ".otodom.pl" },
      { name: "a", value: "new", domain: ".otodom.pl" },
    ]);
    expect(cookies).toHaveLength(1);
    expect(cookies[0].value).toBe("new");
  });

  it("rejects input that is not a cookie list", () => {
    expect(() => parseImportedCookies({ foo: 1 })).toThrow(
      /Cookie import must be/,
    );
    expect(() => parseImportedCookies("{not json")).toThrow(/does not parse/);
  });

  it("returns an empty list when nothing is for otodom.pl", () => {
    expect(
      parseImportedCookies([{ name: "a", value: "1", domain: "olx.pl" }]),
    ).toEqual([]);
  });
});
