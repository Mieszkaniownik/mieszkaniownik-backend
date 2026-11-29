import { parseOtodomOfferHtml } from "./otodom-offer-parser";

const FULL_JSON_LD = `<!doctype html><html><head>
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "Product",
  "name": "Mieszkanie 2 pokoje, Wrocław, Krzyki",
  "description": "Słoneczne mieszkanie w centrum.",
  "image": ["https://img.otodom.pl/1.jpg", "https://img.otodom.pl/2.jpg"],
  "offers": { "@type": "Offer", "price": "3 200", "priceCurrency": "PLN" },
  "address": {
    "@type": "PostalAddress",
    "streetAddress": "ul. Powstańców Śląskich 12",
    "addressLocality": "Wrocław",
    "addressRegion": "Krzyki",
    "postalCode": "53-000"
  },
  "numberOfRooms": 2,
  "floorSize": { "@type": "QuantitativeValue", "value": "55,5" },
  "datePosted": "2026-01-15T10:00:00Z"
}
</script>
</head><body></body></html>`;

describe("parseOtodomOfferHtml", () => {
  it("extracts a full offer from JSON-LD", () => {
    const data = parseOtodomOfferHtml(
      FULL_JSON_LD,
      "https://www.otodom.pl/pl/oferta/x",
    );

    expect(data).not.toBeNull();
    expect(data?.title).toContain("Mieszkanie");
    expect(data?.price).toBe(3200);
    expect(data?.city).toBe("Wrocław");
    expect(data?.district).toBe("Krzyki");
    expect(data?.street).toBe("ul. Powstańców Śląskich 12");
    expect(data?.rooms).toBe(2);
    expect(data?.footage).toBeCloseTo(55.5);
    expect(data?.images).toHaveLength(2);
    expect(data?.createdAt).toBeInstanceOf(Date);
    expect(data?.source).toBe("json-ld");
  });

  it("extracts from a JSON-LD @graph array", () => {
    const html = `<html><head><script type="application/ld+json">
      { "@context": "https://schema.org", "@graph": [
        { "@type": "WebSite", "name": "Otodom" },
        { "@type": "Apartment", "name": "Apartament Test",
          "offers": { "price": 4100 },
          "address": { "addressLocality": "Kraków" } }
      ] }
    </script></head></html>`;

    const data = parseOtodomOfferHtml(
      html,
      "https://www.otodom.pl/pl/oferta/y",
    );

    expect(data?.title).toBe("Apartament Test");
    expect(data?.price).toBe(4100);
    expect(data?.city).toBe("Kraków");
  });

  it("returns null when essential fields are missing", () => {
    const data = parseOtodomOfferHtml("<html><body>nothing</body></html>", "u");
    expect(data).toBeNull();
  });

  it("fills the price from Open Graph meta when JSON-LD lacks it", () => {
    const html = `<html><head>
      <meta property="product:price:amount" content="2500" />
      <script type="application/ld+json">
        { "@type": "Product", "name": "Mieszkanie",
          "address": { "addressLocality": "Gdańsk" } }
      </script>
    </head></html>`;

    const data = parseOtodomOfferHtml(
      html,
      "https://www.otodom.pl/pl/oferta/z",
    );

    expect(data?.title).toBe("Mieszkanie");
    expect(data?.price).toBe(2500);
    expect(data?.city).toBe("Gdańsk");
    expect(data?.source).toBe("json-ld");
  });

  it("reads the view count from __NEXT_DATA__", () => {
    const html = `<html><head>
      <script id="__NEXT_DATA__" type="application/json">
        {"props":{"pageProps":{"ad":{"stats":{"views":1234}}}}}
      </script>
      <script type="application/ld+json">
        { "@type": "Product", "name": "M", "offers": { "price": 3000 },
          "address": { "addressLocality": "Poznań" } }
      </script>
    </head></html>`;

    const data = parseOtodomOfferHtml(
      html,
      "https://www.otodom.pl/pl/oferta/w",
    );

    expect(data?.views).toBe(1234);
  });

  it("falls back to embedded city data when JSON-LD has no address", () => {
    const html = `<html><head>
      <script id="__NEXT_DATA__" type="application/json">
        {"props":{"pageProps":{"ad":{"city":"Łódź"}}}}
      </script>
      <script type="application/ld+json">
        { "@type": "Product", "name": "Kawalerka", "offers": { "price": 2200 } }
      </script>
    </head></html>`;

    const data = parseOtodomOfferHtml(
      html,
      "https://www.otodom.pl/pl/oferta/v",
    );

    expect(data?.city).toBe("Łódź");
  });
});
