import type { Cookie } from "puppeteer";

import {
  buildCookieHeaderWithTokens,
  refreshCognitoTokens,
} from "./otodom-cognito";
import { fetchOtodomPageViews } from "./otodom-http-scraper.service";

/* eslint-disable @typescript-eslint/no-unsafe-member-access */
jest.mock("puppeteer", () => ({ launch: jest.fn() }));

const cookies = (list: { name: string; value: string }[]): Cookie[] =>
  list as unknown as Cookie[];

const restoreFetch = (original: typeof fetch): void => {
  globalThis.fetch = original;
};

describe("fetchOtodomPageViews", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    restoreFetch(originalFetch);
  });

  it("returns null when no cookie header is provided", async () => {
    await expect(
      fetchOtodomPageViews("1", "2026-01-01T00:00:00Z", ""),
    ).resolves.toBeNull();
  });

  it("posts the query text and parses viewsCount", async () => {
    const fetchMock = jest.fn();
    fetchMock.mockReturnValue({
      ok: true,
      json: () => ({ data: { adPageStatistics: { viewsCount: 134 } } }),
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await expect(
      fetchOtodomPageViews("66411296", "2025-01-29T11:49:01Z", "a=b"),
    ).resolves.toBe(134);

    expect(String(fetchMock.mock.calls[0][0])).toBe(
      "https://www.otodom.pl/api/query",
    );

    const init = fetchMock.mock.calls[0][1] as {
      method: string;
      body: string;
      headers: Record<string, string>;
    };
    expect(init.method).toBe("POST");
    const body = JSON.parse(init.body) as Record<string, unknown>;
    expect(body.operationName).toBe("AdPageStatistics");
    expect(body.variables).toEqual({
      adID: "66411296",
      from: "2025-01-29T11:49:01Z",
    });
    expect(body.query).toContain("adPageStatistics(advertId: $adID");
    expect(body.extensions).toBeUndefined();
    expect(init.headers.Cookie).toBe("a=b");
  });

  it("returns null when the response is not ok", async () => {
    const fetchMock = jest.fn();
    fetchMock.mockReturnValue({
      ok: false,
      json: () => ({ errors: [{ message: "Forbidden Access" }] }),
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await expect(
      fetchOtodomPageViews("66411296", "2025-01-29T11:49:01Z", "a=b"),
    ).resolves.toBeNull();
  });
});

describe("refreshCognitoTokens", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    restoreFetch(originalFetch);
  });

  it("returns tokens from AuthenticationResult", async () => {
    const fetchMock = jest.fn();
    fetchMock.mockReturnValue({
      ok: true,
      json: () => ({
        AuthenticationResult: {
          AccessToken: "access",
          IdToken: "id",
          ExpiresIn: 900,
        },
      }),
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await expect(refreshCognitoTokens("refresh")).resolves.toEqual({
      accessToken: "access",
      idToken: "id",
      expiresIn: 900,
    });
  });

  it("returns null on a failed refresh", async () => {
    const fetchMock = jest.fn();
    fetchMock.mockReturnValue({
      ok: false,
      json: () => ({ __type: "NotAuthorizedException" }),
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await expect(refreshCognitoTokens("bad")).resolves.toBeNull();
  });
});

describe("buildCookieHeaderWithTokens", () => {
  it("replaces access_token/id_token and keeps other cookies", () => {
    const header = buildCookieHeaderWithTokens(
      cookies([
        { name: "datadome", value: "d" },
        { name: "access_token", value: "old" },
        { name: "id_token", value: "oldid" },
      ]),
      { accessToken: "new", idToken: "newid" },
    );

    expect(header).toContain("datadome=d");
    expect(header).toContain("access_token=new");
    expect(header).toContain("id_token=newid");
    expect(header).not.toContain("access_token=old");
  });

  it("appends tokens when the cookies are missing", () => {
    const header = buildCookieHeaderWithTokens(
      cookies([{ name: "datadome", value: "d" }]),
      { accessToken: "new", idToken: "newid" },
    );

    expect(header).toContain("access_token=new");
    expect(header).toContain("id_token=newid");
  });

  it("keeps original cookies when nothing was refreshed", () => {
    const header = buildCookieHeaderWithTokens(
      cookies([{ name: "access_token", value: "old" }]),
      null,
    );

    expect(header).toBe("access_token=old");
  });
});
