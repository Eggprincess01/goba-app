import type { Coordinate, SearchPlace } from './types';

/** 未四捨五入的 haversine（services/api 的版本會捨入到 0.01 公里，不適合累計短路段）。 */
function haversineKmExact(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * 沿途搜尋（高德式「沿路線找加油站／停車場／超商／充電站」）的前端幾何層。
 *
 * 做法（不需後端新 API）：
 * 1. 沿目前路線前方取樣數個查詢點（目前位置前方約 1.5 / 4 / 8 公里處，依剩餘里程調整）。
 * 2. 對每個取樣點呼叫既有 POI 分類搜尋（searchUnifiedPlaces，見 valhalla.ts）。
 * 3. 把結果投影回路線折線，算出「前方距離」（沿路線還要開多遠才到）與「偏離路線距離」，
 *    只保留在前方、且偏離不遠的點，依前方距離排序去重。
 *
 * 誠實邊界：這是「路線前方取樣點周邊搜尋＋幾何過濾」，不是後端走廊（corridor）查詢；
 * 繞行時間要等使用者選定後重算路線才知道，UI 不顯示假的繞行分鐘數。
 */

export interface AlongRoutePlace {
  place: SearchPlace;
  /** 沿路線距離目前位置多遠（公里，正值代表在前方） */
  aheadKm: number;
  /** 偏離路線折線的直線距離（公里） */
  detourKm: number;
}

interface RouteGeometry {
  coords: [number, number][];
  /** 每個頂點距路線起點的累計里程（公里） */
  cumulativeKm: number[];
  totalKm: number;
}

export function buildRouteGeometry(coords: [number, number][]): RouteGeometry | null {
  if (!Array.isArray(coords) || coords.length < 2) return null;
  const cumulativeKm: number[] = [0];
  for (let i = 1; i < coords.length; i++) {
    const [lon1, lat1] = coords[i - 1];
    const [lon2, lat2] = coords[i];
    cumulativeKm.push(cumulativeKm[i - 1] + haversineKmExact(lat1, lon1, lat2, lon2));
  }
  const totalKm = cumulativeKm[cumulativeKm.length - 1];
  if (totalKm <= 0) return null;
  return { coords, cumulativeKm, totalKm };
}

/** 把座標投影到路線折線，回傳沿線里程（公里，距起點）與偏離距離（公里）。 */
export function projectOntoRoute(
  geo: RouteGeometry,
  point: Coordinate
): { alongKm: number; offKm: number } {
  let bestAlongKm = 0;
  let bestOffKm = Infinity;
  const cosLat = Math.cos((point.lat * Math.PI) / 180);
  // 以公里為單位的局部平面近似（台灣緯度下誤差可忽略）
  const toXY = (lat: number, lon: number): [number, number] => [
    (lon - point.lon) * 111.32 * cosLat,
    (lat - point.lat) * 110.57,
  ];
  for (let i = 1; i < geo.coords.length; i++) {
    const [lon1, lat1] = geo.coords[i - 1];
    const [lon2, lat2] = geo.coords[i];
    const [ax, ay] = toXY(lat1, lon1);
    const [bx, by] = toXY(lat2, lon2);
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
    const px = ax + dx * t;
    const py = ay + dy * t;
    const offKm = Math.hypot(px, py);
    if (offKm < bestOffKm) {
      bestOffKm = offKm;
      const segKm = geo.cumulativeKm[i] - geo.cumulativeKm[i - 1];
      bestAlongKm = geo.cumulativeKm[i - 1] + segKm * t;
    }
  }
  return { alongKm: bestAlongKm, offKm: bestOffKm };
}

/** 路線在指定沿線里程處的座標（夾在起訖點之間）。 */
export function pointAtAlongKm(geo: RouteGeometry, alongKm: number): Coordinate {
  const target = Math.max(0, Math.min(geo.totalKm, alongKm));
  let idx = geo.cumulativeKm.findIndex((km) => km >= target);
  if (idx <= 0) idx = 1;
  if (idx >= geo.coords.length) idx = geo.coords.length - 1;
  const segStartKm = geo.cumulativeKm[idx - 1];
  const segKm = geo.cumulativeKm[idx] - segStartKm;
  const t = segKm > 0 ? (target - segStartKm) / segKm : 0;
  const [lon1, lat1] = geo.coords[idx - 1];
  const [lon2, lat2] = geo.coords[idx];
  return { lat: lat1 + (lat2 - lat1) * t, lon: lon1 + (lon2 - lon1) * t };
}

/**
 * 沿途搜尋的取樣查詢點：目前位置前方約 1.5 / 4 / 8 公里（不超過目的地），
 * 剩餘里程很短時只取前方中點附近一個點，避免查到目的地後方。
 */
export function alongRouteSamplePoints(
  geo: RouteGeometry,
  currentAlongKm: number
): Coordinate[] {
  const remainingKm = geo.totalKm - currentAlongKm;
  if (remainingKm <= 0.3) return [];
  const offsets =
    remainingKm < 3 ? [remainingKm * 0.5] : remainingKm < 8 ? [1.5, remainingKm * 0.6] : [1.5, 4, 8];
  const seen = new Set<string>();
  const points: Coordinate[] = [];
  for (const offset of offsets) {
    const p = pointAtAlongKm(geo, currentAlongKm + offset);
    const key = `${p.lat.toFixed(3)},${p.lon.toFixed(3)}`;
    if (!seen.has(key)) {
      seen.add(key);
      points.push(p);
    }
  }
  return points;
}

/**
 * 把多個取樣點的搜尋結果合併成沿途清單：
 * 只留前方（aheadKm > 0.1）且偏離路線 ≤ maxDetourKm 的點，依前方距離排序、去重。
 */
export function rankAlongRoutePlaces(
  geo: RouteGeometry,
  currentAlongKm: number,
  places: SearchPlace[],
  maxDetourKm = 2.5,
  limit = 12
): AlongRoutePlace[] {
  const byKey = new Map<string, AlongRoutePlace>();
  for (const place of places) {
    if (typeof place.lat !== 'number' || typeof place.lon !== 'number') continue;
    const { alongKm, offKm } = projectOntoRoute(geo, { lat: place.lat, lon: place.lon });
    const aheadKm = alongKm - currentAlongKm;
    if (aheadKm <= 0.1 || offKm > maxDetourKm) continue;
    const key = place.placeId || place.id || `${place.name}@${place.lat.toFixed(4)},${place.lon.toFixed(4)}`;
    const existing = byKey.get(key);
    if (!existing || offKm < existing.detourKm) {
      byKey.set(key, { place, aheadKm, detourKm: offKm });
    }
  }
  return Array.from(byKey.values())
    .sort((a, b) => a.aheadKm - b.aheadKm || a.detourKm - b.detourKm)
    .slice(0, limit);
}
