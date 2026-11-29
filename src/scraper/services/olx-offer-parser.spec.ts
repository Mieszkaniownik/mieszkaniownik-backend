/* eslint-disable unicorn/numeric-separators-style */
import { parseOlxOfferHtml } from "./olx-offer-parser";

function buildStateHtml(state: unknown): string {
  return `<html><head><title>OLX.pl</title></head><body><script>window.__PRERENDERED_STATE__= ${JSON.stringify(
    JSON.stringify(state),
  )};</script></body></html>`;
}

describe("parseOlxOfferHtml", () => {
  it("extracts a full offer from __PRERENDERED_STATE__", () => {
    const state = {
      ad: {
        ad: {
          id: 1,
          title: "Mieszkanie 2 pokoje, Warszawa, Mokotów",
          description:
            "<p>Słoneczne mieszkanie <strong>umeblowane</strong></p>",
          createdTime: "2026-01-15T10:00:00+01:00",
          price: { regularPrice: { value: 2950, currencyCode: "PLN" } },
          map: { lat: 52.1857, lon: 21.02973 },
          location: { cityName: "Warszawa", districtName: "Mokotów" },
          photos: ["https://img.olx.pl/1.jpg", "https://img.olx.pl/2.jpg"],
          params: [
            {
              key: "m",
              name: "Powierzchnia",
              value: "39,05 m²",
              normalizedValue: "39.05",
            },
            {
              key: "rooms",
              name: "Liczba pokoi",
              value: "2 pokoje",
              normalizedValue: "two",
            },
            {
              key: "rent",
              name: "Czynsz (dodatkowo)",
              value: "760 zł",
              normalizedValue: "760",
            },
            {
              key: "furniture",
              name: "Umeblowane",
              value: "Tak",
              normalizedValue: "yes",
            },
          ],
        },
      },
    };

    const data = parseOlxOfferHtml(
      buildStateHtml(state),
      "https://www.olx.pl/d/oferta/x-CID3-ID1.html",
    );

    expect(data).not.toBeNull();
    expect(data?.title).toContain("Mieszkanie");
    expect(data?.price).toBe(2950);
    expect(data?.city).toBe("Warszawa");
    expect(data?.district).toBe("Mokotów");
    expect(data?.footage).toBeCloseTo(39.05);
    expect(data?.rooms).toBe(2);
    expect(data?.rentAdditional).toBe(760);
    expect(data?.furniture).toBe(true);
    expect(data?.latitude).toBeCloseTo(52.1857);
    expect(data?.longitude).toBeCloseTo(21.02973);
    expect(data?.images).toHaveLength(2);
    expect(data?.createdAt).toBeInstanceOf(Date);
    expect(data?.description).not.toContain("<p>");
    expect(data?.source).toBe("state");
  });

  it("returns null when the price is missing", () => {
    const state = {
      ad: { ad: { title: "X", location: { cityName: "Warszawa" } } },
    };
    const data = parseOlxOfferHtml(buildStateHtml(state), "u");
    expect(data).toBeNull();
  });

  it("returns null when the city is missing", () => {
    const state = {
      ad: { ad: { title: "X", price: { regularPrice: { value: 2000 } } } },
    };
    const data = parseOlxOfferHtml(buildStateHtml(state), "u");
    expect(data).toBeNull();
  });

  it("maps Polish boolean and room values", () => {
    const state = {
      ad: {
        ad: {
          title: "Kawalerka",
          price: { regularPrice: { value: 1800 } },
          location: { cityName: "Kraków", districtName: "Stare Miasto" },
          params: [
            { key: "rooms", name: "Liczba pokoi", value: "1 pokój" },
            { key: "furniture", name: "Umeblowane", value: "Nie" },
          ],
        },
      },
    };
    const data = parseOlxOfferHtml(buildStateHtml(state), "u");
    expect(data?.rooms).toBe(1);
    expect(data?.furniture).toBe(false);
  });

  it("uses JSON-LD price when the state omits it", () => {
    const state = {
      ad: {
        ad: {
          title: "Mieszkanie",
          location: { cityName: "Gdańsk" },
          params: [],
        },
      },
    };
    const html = `<html><head>
      <script type="application/ld+json">
        {"@type":"Product","name":"Mieszkanie","offers":{"price":3300}}
      </script>
      <script>window.__PRERENDERED_STATE__= ${JSON.stringify(JSON.stringify(state))};</script>
    </head></html>`;

    const data = parseOlxOfferHtml(html, "u");
    expect(data?.price).toBe(3300);
    expect(data?.city).toBe("Gdańsk");
    expect(data?.source).toBe("state");
  });
});
