import type { AnalyseService } from "../analyse/analyse.service";
import { HeatmapService } from "./heatmap.service";

function offer(id: number) {
  return {
    id,
    title: `Offer ${String(id)}`,
    price: 2000,
    views: 10,
    latitude: 52.2,
    longitude: 21,
    createdAt: new Date(),
    footage: 40,
    rooms: 2,
    city: "Warszawa",
    images: ["1", "2", "3", "4", "5", "6", "7"],
    link: `https://example.test/${String(id)}`,
    viewsPerDay: 5,
    pricePerSqm: 50,
    offerDensity: 3,
    normalizedIntensity: 0.5,
  };
}

function serviceWith(analyseOffers: jest.Mock) {
  return new HeatmapService({ analyseOffers } as unknown as AnalyseService);
}

const stats = {
  avgViews: 1,
  minViews: 1,
  totalOffers: 1,
  avgViewsPerDay: 1,
  maxViewsPerDay: 1,
  minViewsPerDay: 1,
};

describe("HeatmapService", () => {
  it("computes the public map once for identical queries", async () => {
    const analyseOffers = jest
      .fn()
      .mockResolvedValue({ offers: [offer(1)], stats });
    const service = serviceWith(analyseOffers);

    await Promise.all([
      service.generateHeatmapData({ city: "Warszawa" }),
      service.generateHeatmapData({ city: "Warszawa" }),
    ]);
    await service.generateHeatmapData({ city: "Warszawa" });
    expect(analyseOffers).toHaveBeenCalledTimes(1);

    await service.generateHeatmapData({ city: "Kraków" });
    expect(analyseOffers).toHaveBeenCalledTimes(2);
  });

  it("never caches a user's own matches", async () => {
    const analyseOffers = jest
      .fn()
      .mockResolvedValue({ offers: [offer(1)], stats });
    const service = serviceWith(analyseOffers);

    await service.generateHeatmapData({}, 5);
    await service.generateHeatmapData({}, 5);

    expect(analyseOffers).toHaveBeenCalledTimes(2);
  });

  it("does not keep a failed computation", async () => {
    const analyseOffers = jest
      .fn()
      .mockRejectedValueOnce(new Error("db down"))
      .mockResolvedValue({ offers: [offer(1)], stats });
    const service = serviceWith(analyseOffers);

    await expect(service.generateHeatmapData({})).rejects.toThrow("db down");
    await new Promise((resolve) => setTimeout(resolve, 0));
    const result = await service.generateHeatmapData({});

    expect(result.points).toHaveLength(1);
  });

  it("sends at most five images per point", async () => {
    const analyseOffers = jest
      .fn()
      .mockResolvedValue({ offers: [offer(1)], stats });

    const result = await serviceWith(analyseOffers).generateHeatmapData({});

    expect(result.points[0].images).toHaveLength(5);
  });
});
