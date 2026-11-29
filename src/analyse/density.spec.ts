import { calculateDensity, type GeoPoint } from "./density";

function bruteForce(points: GeoPoint[], radius: number): number[] {
  return points.map((point) => {
    if (point.latitude === null || point.longitude === null) {
      return 0;
    }
    let nearby = 0;
    for (const other of points) {
      if (other.latitude === null || other.longitude === null) {
        continue;
      }
      if (
        Math.hypot(
          point.latitude - other.latitude,
          point.longitude - other.longitude,
        ) <= radius
      ) {
        nearby++;
      }
    }
    return nearby;
  });
}

function random(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1_664_525 + 1_013_904_223) % 4_294_967_296;
    return state / 4_294_967_296;
  };
}

describe("calculateDensity", () => {
  it("matches the all-pairs comparison on clustered, scattered and missing points", () => {
    const next = random(42);
    const points: GeoPoint[] = [];
    for (let index = 0; index < 600; index++) {
      if (index % 17 === 0) {
        points.push({ latitude: null, longitude: null });
      } else if (index % 3 === 0) {
        points.push({
          latitude: 52.2 + next() * 0.08,
          longitude: 21 + next() * 0.08,
        });
      } else {
        points.push({
          latitude: 49 + next() * 5,
          longitude: 14 + next() * 9,
        });
      }
    }

    expect(calculateDensity(points, 0.01)).toEqual(bruteForce(points, 0.01));
  });

  it("counts a point itself and points exactly on the radius, across cell borders", () => {
    const points: GeoPoint[] = [
      { latitude: 50.0, longitude: 20.0 },
      { latitude: 50.01, longitude: 20.0 },
      { latitude: 49.99, longitude: 20.0 },
      { latitude: 50.0, longitude: 20.0101 },
    ];

    expect(calculateDensity(points, 0.01)).toEqual(bruteForce(points, 0.01));
    expect(calculateDensity(points, 0.01)[0]).toBeGreaterThanOrEqual(3);
  });

  it("gives 0 to points without coordinates and handles an empty list", () => {
    expect(calculateDensity([], 0.01)).toEqual([]);
    expect(calculateDensity([{ latitude: null, longitude: 1 }])).toEqual([0]);
  });

  it("handles a few thousand points quickly", () => {
    const next = random(7);
    const points: GeoPoint[] = Array.from({ length: 8000 }, () => ({
      latitude: 50 + next() * 4,
      longitude: 15 + next() * 6,
    }));

    const started = Date.now();
    calculateDensity(points, 0.01);

    expect(Date.now() - started).toBeLessThan(1500);
  });
});
