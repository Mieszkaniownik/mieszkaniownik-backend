import type { DatabaseService } from "../database/database.service";
import { OfferService } from "./offer.service";

function serviceWith(rows: { city: string; district: string | null; n: number }[]) {
  const groupBy = jest.fn().mockResolvedValue(
    rows.map((row) => ({
      city: row.city,
      district: row.district,
      _count: { _all: row.n },
    })),
  );
  const service = new OfferService({
    offer: { groupBy },
  } as unknown as DatabaseService);
  return { service, groupBy };
}

describe("OfferService.getLocations", () => {
  it("groups districts under their city, biggest city first, districts alphabetical", async () => {
    const { service } = serviceWith([
      { city: "Kraków", district: "Podgórze", n: 36 },
      { city: "Kraków", district: "Krowodrza", n: 35 },
      { city: "Kraków", district: null, n: 5 },
      { city: "Warszawa", district: "Mokotów", n: 100 },
    ]);

    const result = await service.getLocations();

    expect(result.map((city) => city.name)).toEqual(["Warszawa", "Kraków"]);
    const krakow = result[1];
    expect(krakow.offers).toBe(76);
    expect(krakow.districts.map((district) => district.name)).toEqual([
      "Krowodrza",
      "Podgórze",
    ]);
  });

  it("drops scraper noise: tiny cities and blank names", async () => {
    const { service } = serviceWith([
      { city: "Gdańsk", district: "Wrzeszcz", n: 10 },
      { city: "Wieś Trzy", district: null, n: 2 },
      { city: "  ", district: null, n: 50 },
    ]);

    const result = await service.getLocations();

    expect(result.map((city) => city.name)).toEqual(["Gdańsk"]);
  });

  it("serves repeated calls from the cache", async () => {
    const { service, groupBy } = serviceWith([
      { city: "Łódź", district: "Bałuty", n: 9 },
    ]);

    await service.getLocations();
    await service.getLocations();

    expect(groupBy).toHaveBeenCalledTimes(1);
  });
});
