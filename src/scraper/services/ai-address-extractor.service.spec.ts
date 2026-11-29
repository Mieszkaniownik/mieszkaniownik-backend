import { aiAddressExtractorService } from "./ai-address-extractor.service";

describe("aiAddressExtractorService rate limiting", () => {
  const originalKey = process.env.GROQ_API_KEY;
  const originalBase = process.env.AI_BASE_URL;
  let fetchMock: jest.SpyInstance;

  beforeEach(() => {
    process.env.GROQ_API_KEY = "test-key";
    delete process.env.AI_BASE_URL;
    delete process.env.OPENAI_API_BASE;
    fetchMock = jest.spyOn(globalThis, "fetch");
  });

  afterEach(() => {
    jest.restoreAllMocks();
    if (originalKey === undefined) {
      delete process.env.GROQ_API_KEY;
    } else {
      process.env.GROQ_API_KEY = originalKey;
    }
    if (originalBase !== undefined) {
      process.env.AI_BASE_URL = originalBase;
    }
  });

  it("pauses instead of waiting out a long Retry-After", async () => {
    fetchMock.mockResolvedValue(
      new Response("rate limited", {
        status: 429,
        headers: { "retry-after": "415" },
      }),
    );
    const service = new aiAddressExtractorService();

    const started = Date.now();
    await expect(service.extractAddress("Mieszkanie", "opis")).resolves.toBeNull();
    expect(Date.now() - started).toBeLessThan(2000);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await expect(service.extractAddress("Inne", "opis")).resolves.toBeNull();
    await expect(service.generateSummary("Inne", "opis")).resolves.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("still retries short rate limits", async () => {
    jest.useFakeTimers({ doNotFake: ["nextTick"] });
    fetchMock
      .mockResolvedValueOnce(
        new Response("slow down", { status: 429, headers: { "retry-after": "1" } }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: '{"found":true,"street":"ul. Polna","streetNumber":"3","confidence":"high"}',
                },
              },
            ],
          }),
          { status: 200 },
        ),
      );
    const service = new aiAddressExtractorService();

    const pending = service.extractAddress("Mieszkanie", "opis");
    await jest.advanceTimersByTimeAsync(1500);
    const result = await pending;
    jest.useRealTimers();

    expect(result?.street).toBe("ul. Polna");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("merges AI_EXTRA_BODY into the request without overriding the core fields", async () => {
    process.env.AI_EXTRA_BODY =
      '{"thinking":{"type":"disabled"},"model":"hijack"}';
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            { message: { content: '{"found":false,"confidence":"none"}' } },
          ],
        }),
        { status: 200 },
      ),
    );
    try {
      const service = new aiAddressExtractorService();
      await service.extractAddress("Mieszkanie", "opis");

      const sent = JSON.parse(
        (fetchMock.mock.calls[0] as [string, { body: string }])[1].body,
      ) as Record<string, unknown>;
      expect(sent.thinking).toEqual({ type: "disabled" });
      expect(sent.model).not.toBe("hijack");
    } finally {
      delete process.env.AI_EXTRA_BODY;
    }
  });
});
