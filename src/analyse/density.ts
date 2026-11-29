export interface GeoPoint {
  latitude: number | null;
  longitude: number | null;
}

export function calculateDensity(points: GeoPoint[], radius = 0.01): number[] {
  const cells = new Map<string, number[]>();
  const cellOf = (value: number) => Math.floor(value / radius);
  const keyOf = (latCell: number, lngCell: number) => `${String(latCell)},${String(lngCell)}`;

  for (const [index, point] of points.entries()) {
    if (point.latitude === null || point.longitude === null) {
      continue;
    }
    const key = keyOf(cellOf(point.latitude), cellOf(point.longitude));
    const bucket = cells.get(key);
    if (bucket === undefined) {
      cells.set(key, [index]);
    } else {
      bucket.push(index);
    }
  }

  return points.map((point) => {
    if (point.latitude === null || point.longitude === null) {
      return 0;
    }
    const latCell = cellOf(point.latitude);
    const lngCell = cellOf(point.longitude);
    let nearby = 0;
    for (let dLat = -1; dLat <= 1; dLat++) {
      for (let dLng = -1; dLng <= 1; dLng++) {
        const bucket = cells.get(keyOf(latCell + dLat, lngCell + dLng));
        if (bucket === undefined) {
          continue;
        }
        for (const other of bucket) {
          const otherPoint = points[other];
          if (
            otherPoint.latitude !== null &&
            otherPoint.longitude !== null &&
            Math.hypot(
              point.latitude - otherPoint.latitude,
              point.longitude - otherPoint.longitude,
            ) <= radius
          ) {
            nearby++;
          }
        }
      }
    }
    return nearby;
  });
}
