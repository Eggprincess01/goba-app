import { API_BASE, fetchWithTimeout, haversineKm } from '../services/api';
import {
  AppleDirectionsRoute,
  calculateAppleDirectionsNative,
  searchAppleMapsNative,
} from '../modules/apple-map-search';
import {
  Coordinate,
  HdRoadsPayload,
  NavigationRoute,
  RouteAlternative,
  RouteManeuver,
  SearchPlace,
  TrafficSignalNode,
  TransitBusStop,
  VehicleClassId,
  YouBikeStation,
} from './types';
import {
  auditRouteForMotorcycleRestrictions,
  formatRestrictionWarning,
} from './motorcycleRestrictions';
import { parseRawManeuverLanes } from './laneGuidance';

/**
 * 解碼 Valhalla 6 位精度 Polyline，回傳 GeoJSON / MapLibre 標準 [lon, lat][]
 */
export function decodePolyline6(encoded: string): [number, number][] {
  const coords: [number, number][] = [];
  let index = 0;
  let lat = 0;
  let lon = 0;

  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let b = 0;
    do {
      if (index >= encoded.length) break;
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    const dlat = result & 1 ? ~(result >> 1) : result >> 1;
    lat += dlat;

    shift = 0;
    result = 0;
    do {
      if (index >= encoded.length) break;
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    const dlon = result & 1 ? ~(result >> 1) : result >> 1;
    lon += dlon;

    coords.push([Number((lon / 1e6).toFixed(6)), Number((lat / 1e6).toFixed(6))]);
  }
  return coords;
}

export function mapRawPlaceToSearchPlace(p: any): SearchPlace {
  const pid = String(p.place_id || p.id || `${p.lat}-${p.lon}`);
  return {
    id: pid,
    placeId: pid,
    name: String(p.name || '未知地點'),
    aliases: Array.isArray(p.aliases) ? p.aliases : [],
    brand: p.brand ? String(p.brand) : null,
    address: String(p.address || '台灣'),
    city: p.city ? String(p.city) : null,
    district: p.district ? String(p.district) : null,
    lat: Number(p.lat),
    lon: Number(p.lon),
    navLat: typeof p.nav_lat === 'number' ? Number(p.nav_lat) : Number(p.lat),
    navLon: typeof p.nav_lon === 'number' ? Number(p.nav_lon) : Number(p.lon),
    fuzzyMatch: Boolean(p.fuzzy_match),
    fuzzySimilarity: typeof p.fuzzy_similarity === 'number' ? Number(p.fuzzy_similarity) : undefined,
    category: p.category ? String(p.category) : undefined,
    phone: p.phone ? String(p.phone) : null,
    openingHours: p.opening_hours ? String(p.opening_hours) : null,
    services: Array.isArray(p.services) ? p.services : [],
    source: p.source ? String(p.source) : undefined,
    verificationStatus: p.verification_status || 'unverified',
    businessStatus: p.business_status || 'open',
    distanceKm: typeof p.distance_km === 'number' ? p.distance_km : undefined,
    straightDistanceKm:
      typeof p.straight_distance_km === 'number' ? p.straight_distance_km : p.distance_km,
    estimatedDriveDistanceKm:
      typeof p.estimated_drive_distance_km === 'number' ? p.estimated_drive_distance_km : undefined,
    history: Array.isArray(p.history) ? p.history : [],
  };
}

// 儲存目前進行中的搜尋 AbortController，確保新輸入時立即取消過期搜尋請求（Section 十）
let activeSearchController: AbortController | null = null;

// 客戶端記憶體快取與效能監測計數器（減少重複 API 請求，達成已快取地圖 <1s 秒開與 2D/3D 零重載切換）
const hdRoadsClientCache = new Map<string, { ts: number; data: HdRoadsPayload }>();
const trafficSignalsClientCache = new Map<string, { ts: number; data: TrafficSignalNode[] }>();
const searchClientCache = new Map<string, { ts: number; data: UnifiedSearchResponse }>();
const routeClientCache = new Map<string, { ts: number; data: NavigationRoute }>();
const youBikeClientCache = new Map<string, { ts: number; data: YouBikeResponse }>();
const transitStopsClientCache = new Map<string, { ts: number; data: TransitBusStop[] }>();
const CLIENT_CACHE_TTL_MS = 5 * 60 * 1000;
const YOUBIKE_CACHE_TTL_MS = 45 * 1000;

export interface YouBikeResponse {
  liveAvailable: boolean;
  statusMessage?: string;
  stations: YouBikeStation[];
}

export const mapApiPerfCounters = {
  apiRequests: 0,
  cacheHits: 0,
  lastHdRoadsLatencyMs: 0,
  lastSearchLatencyMs: 0,
  lastRouteTotalMs: 0,
  lastRouteValhallaMs: 0,
  lastRouteNetworkMs: 0,
};

export interface UnifiedSearchResponse {
  places: SearchPlace[];
  searchBasis: string;
  appliedRadiusKm: number | null;
  latencyMs: number;
  cached: boolean;
}

/**
 * 呼叫 GOBA 後端統一搜尋服務 GET /api/maps/search（由後端統一負責意圖辨識、排序、去重、搬遷攔截與快取）
 */
export async function searchUnifiedPlaces(
  query: string,
  options?: {
    gpsCenter?: Coordinate | null;
    mapCenter?: Coordinate | null;
    bbox?: string;
    category?: string;
    sortBy?: 'relevance' | 'distance';
    radiusKm?: number;
    limit?: number;
  }
): Promise<UnifiedSearchResponse> {
  const q = query.trim();
  if (!q) {
    return { places: [], searchBasis: '', appliedRadiusKm: null, latencyMs: 0, cached: false };
  }

  const cacheKey = `${q}|${options?.category || ''}|${options?.sortBy || ''}|${
    options?.gpsCenter ? `${options.gpsCenter.lat.toFixed(3)},${options.gpsCenter.lon.toFixed(3)}` : ''
  }|${options?.radiusKm || ''}`;
  const hit = searchClientCache.get(cacheKey);
  if (hit && Date.now() - hit.ts < CLIENT_CACHE_TTL_MS) {
    mapApiPerfCounters.cacheHits += 1;
    mapApiPerfCounters.lastSearchLatencyMs = 1;
    return { ...hit.data, cached: true, latencyMs: 1 };
  }

  if (activeSearchController) {
    activeSearchController.abort();
  }
  const controller = new AbortController();
  activeSearchController = controller;

  const qs = new URLSearchParams({ q });
  if (options?.gpsCenter) {
    qs.set('lat', String(options.gpsCenter.lat));
    qs.set('lon', String(options.gpsCenter.lon));
  }
  if (options?.mapCenter) {
    qs.set('map_lat', String(options.mapCenter.lat));
    qs.set('map_lon', String(options.mapCenter.lon));
  }
  if (options?.bbox) qs.set('bbox', options.bbox);
  if (options?.category) qs.set('category', options.category);
  if (options?.sortBy) qs.set('sort_by', options.sortBy);
  if (options?.radiusKm) qs.set('radius_km', String(options.radiusKm));
  if (options?.limit) qs.set('limit', String(options.limit));

  const refLat = options?.gpsCenter?.lat ?? options?.mapCenter?.lat ?? 25.033;
  const refLon = options?.gpsCenter?.lon ?? options?.mapCenter?.lon ?? 121.5654;

  const t0 = Date.now();
  mapApiPerfCounters.apiRequests += 1;
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const applePromise = !options?.category
      ? searchAppleMapsNative(q, refLat, refLon)
      : Promise.resolve([]);
    let backendFailed = false;
    const backendPromise = fetch(`${API_BASE}/api/maps/search?${qs.toString()}`, {
      signal: controller.signal,
    }).then(async (res) => {
      if (!res.ok) {
        backendFailed = true;
        return null;
      }
      return res.json();
    }).catch(() => {
      backendFailed = true;
      return null;
    });

    const [appleRaw, json] = await Promise.all([applePromise, backendPromise]);
    if (controller.signal.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    const backendPlaces = Array.isArray(json?.places) ? json.places.map(mapRawPlaceToSearchPlace) : [];
    const applePlaces: SearchPlace[] = appleRaw.map((a) => ({
      id: a.id,
      placeId: a.id,
      name: a.name,
      address: a.address,
      city: a.city || undefined,
      district: a.district || undefined,
      lat: a.lat,
      lon: a.lon,
      navLat: a.lat,
      navLon: a.lon,
      category: a.category,
      phone: a.phone || undefined,
      source: 'apple_maps',
      verificationStatus: 'verified',
      distanceKm: haversineKm(refLat, refLon, a.lat, a.lon),
    }));

    // 合併 Apple Maps 原生搜尋與 GOBA 後端搜尋（依名稱＋60m 去重，Apple Maps 結果優先）
    const merged: SearchPlace[] = [...applePlaces];
    for (const bp of backendPlaces) {
      const dup = merged.some(
        (m) =>
          m.name.toLowerCase() === bp.name.toLowerCase() ||
          haversineKm(m.lat, m.lon, bp.lat, bp.lon) < 0.06
      );
      if (!dup) merged.push(bp);
    }

    const elapsed = Date.now() - t0;
    mapApiPerfCounters.lastSearchLatencyMs = elapsed;
    const out: UnifiedSearchResponse = {
      places: merged,
      searchBasis: applePlaces.length > 0 ? 'Apple 地圖 + 目前 GPS 位置' : String(json?.search_basis || '目前位置'),
      appliedRadiusKm: typeof json?.applied_radius_km === 'number' ? json.applied_radius_km : null,
      latencyMs: elapsed,
      cached: Boolean(json?.cached),
    };
    if (!(backendFailed && applePlaces.length === 0)) {
      if (searchClientCache.size > 80) searchClientCache.clear();
      searchClientCache.set(cacheKey, { ts: Date.now(), data: out });
    }
    return out;
  } finally {
    clearTimeout(timer);
    if (activeSearchController === controller) {
      activeSearchController = null;
    }
  }
}

/**
 * 相容既有簡單呼叫介面
 */
export async function searchDestinationPlaces(
  query: string,
  bias?: Coordinate | null
): Promise<SearchPlace[]> {
  const res = await searchUnifiedPlaces(query, { gpsCenter: bias });
  return res.places;
}

/**
 * 附近類別／地圖可視範圍搜尋（GET /api/maps/nearby，支援「搜尋這個區域」）
 */
export async function fetchNearbyCategoryPlaces(params: {
  category: string;
  center: Coordinate;
  radiusKm?: number;
  bbox?: string;
}): Promise<UnifiedSearchResponse> {
  const qs = new URLSearchParams({
    category: params.category,
    lat: String(params.center.lat),
    lon: String(params.center.lon),
  });
  if (params.radiusKm) qs.set('radius_km', String(params.radiusKm));
  if (params.bbox) qs.set('bbox', params.bbox);

  const res = await fetchWithTimeout(`${API_BASE}/api/maps/nearby?${qs.toString()}`, {}, 9000);
  if (!res.ok) throw new Error('附近地點搜尋失敗，請稍後再試');
  const json = await res.json();
  return {
    places: Array.isArray(json.places) ? json.places.map(mapRawPlaceToSearchPlace) : [],
    searchBasis: String(json.search_basis || '目前地圖區域'),
    appliedRadiusKm: typeof json.applied_radius_km === 'number' ? json.applied_radius_km : null,
    latencyMs: Number(json.latency_ms || 0),
    cached: Boolean(json.cached),
  };
}

/**
 * 依穩定 GOBA Place ID 查詢完整地點詳情（GET /api/maps/place/:id）
 */
export async function fetchPlaceDetailById(
  placeId: string,
  bias?: Coordinate | null
): Promise<SearchPlace | null> {
  const qs = new URLSearchParams();
  if (bias) {
    qs.set('lat', String(bias.lat));
    qs.set('lon', String(bias.lon));
  }
  try {
    const res = await fetchWithTimeout(
      `${API_BASE}/api/maps/place/${encodeURIComponent(placeId)}?${qs.toString()}`,
      {},
      7000
    );
    if (!res.ok) return null;
    const json = await res.json();
    if (json?.place) {
      if (json.place.relocated_target) {
        return mapRawPlaceToSearchPlace(json.place.relocated_target);
      }
      return mapRawPlaceToSearchPlace(json.place);
    }
  } catch {
    // ignore
  }
  return null;
}

/**
 * 提交地點錯誤回報（POST /api/maps/feedback -> 進入待核實佇列，不直接覆蓋正式資料）
 */
export async function submitPlaceErrorFeedback(params: {
  placeId?: string;
  issueType:
    | 'address_wrong'
    | 'relocated'
    | 'closed'
    | 'name_wrong'
    | 'duplicate'
    | 'missing_place'
    | 'other';
  proposedChanges: {
    name?: string;
    address?: string;
    phone?: string;
    opening_hours?: string;
    lat?: number;
    lon?: number;
    manual_pin_confirmed?: boolean;
    note?: string;
  };
  originalSnapshot?: any;
}): Promise<{ feedback_id: number; message: string; coordinate_warning?: string | null }> {
  const res = await fetchWithTimeout(
    `${API_BASE}/api/maps/feedback`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        place_id: params.placeId,
        issue_type: params.issueType,
        proposed_changes: params.proposedChanges,
        original_snapshot: params.originalSnapshot,
      }),
    },
    9000
  );
  const json = await res.json().catch(() => null);
  if (!res.ok || !json) {
    throw new Error(json?.detail || '回報送出失敗，請檢查網路連線');
  }
  return {
    feedback_id: Number(json.feedback_id || 0),
    message: String(json.message || '感謝您的回報，已送交審核佇列！'),
    coordinate_warning: json.coordinate_warning ? String(json.coordinate_warning) : null,
  };
}

export interface AddressGeocodeCandidate {
  address: string;
  lat: number;
  lon: number;
  score: number;
  addr_type?: string;
}

/**
 * 台灣門牌地址地理編碼（GET /api/maps/geocode-address），供新增／修改地點前預覽座標，絕不回傳預設假座標
 */
export async function geocodeTaiwanAddress(address: string): Promise<AddressGeocodeCandidate[]> {
  const q = address.trim();
  if (q.length < 4) return [];
  try {
    const res = await fetchWithTimeout(
      `${API_BASE}/api/maps/geocode-address?address=${encodeURIComponent(q)}`,
      {},
      7500
    );
    if (!res.ok) return [];
    const json = await res.json();
    return Array.isArray(json?.candidates) ? json.candidates : [];
  } catch {
    return [];
  }
}

export async function fetchAdminFeedbackQueue(): Promise<any[]> {
  try {
    const res = await fetchWithTimeout(`${API_BASE}/api/maps/admin/feedback`, {}, 8000);
    if (!res.ok) return [];
    const json = await res.json();
    return Array.isArray(json.feedbacks) ? json.feedbacks : [];
  } catch {
    return [];
  }
}

export async function reviewAdminFeedback(
  feedbackId: number,
  action: 'approve' | 'reject',
  reviewerNote = ''
): Promise<any> {
  const res = await fetchWithTimeout(
    `${API_BASE}/api/maps/admin/review`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        feedback_id: feedbackId,
        action,
        reviewer_note: reviewerNote,
      }),
    },
    9000
  );
  return await res.json();
}

/**
 * 反向地理編碼：點擊地圖任意點取得台灣地址與地標名稱
 */
export async function reverseGeocodeLocation(
  lat: number,
  lon: number
): Promise<{ name: string; address: string }> {
  try {
    const res = await fetchWithTimeout(
      `${API_BASE}/api/maps/reverse?lat=${lat}&lon=${lon}`,
      {},
      6000
    );
    if (res.ok) {
      const json = await res.json();
      if (json?.name) {
        return { name: String(json.name), address: String(json.address || '台灣') };
      }
    }
  } catch {
    // ignore
  }
  return { name: '地圖選取位置', address: `${lat.toFixed(5)}, ${lon.toFixed(5)}` };
}

/**
 * 透過 GOBA 後端（Valhalla 路線引擎）規劃多運具路線（同步傳遞 destination_place_id 確保攔截歷史搬遷舊址）
 */
function mapRawManeuvers(raw: any): RouteManeuver[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((m: any, idx: number) => {
    // 車道資料：後端若透傳 Valhalla lanes / OSM turn:lanes 就解析；沒有就維持 null，
    // 前端只用 lane_count 或靠邊提示，絕不虛構車道方向。
    const parsedLanes = parseRawManeuverLanes(m);
    return {
    index: typeof m.index === 'number' ? m.index : idx,
    type: Number(m.type || 0),
    instruction: String(m.instruction || '沿路線行駛'),
    rawInstruction: m.raw_instruction ? String(m.raw_instruction) : undefined,
    streetNames: Array.isArray(m.street_names) ? m.street_names : [],
    distanceKm: Number(m.distance_km || 0),
    durationSec: Number(m.duration_sec || 0),
    beginShapeIndex: Number(m.begin_shape_index || 0),
    endShapeIndex:
      typeof m.end_shape_index === 'number'
        ? Number(m.end_shape_index)
        : Number(m.begin_shape_index || 0),
    coordinate:
      Array.isArray(m.coordinate) && m.coordinate.length >= 2
        ? [Number(m.coordinate[0]), Number(m.coordinate[1])]
        : null,
    verifiedLegalUTurn: Boolean(
      m.verified_legal_uturn || Number(m.type) === 12 || Number(m.type) === 13
    ),
    hasTrafficSignal: Boolean(m.has_traffic_signal),
    laneCount: typeof m.lane_count === 'number' ? Number(m.lane_count) : null,
    lanes: parsedLanes?.lanes ?? null,
    laneGuidanceSource: parsedLanes?.source ?? null,
    speedLimitKmh: typeof m.speed_limit_kmh === 'number' ? Number(m.speed_limit_kmh) : null,
    exitNumber: m.exit_number ? String(m.exit_number) : null,
    signToward: m.sign_toward ? String(m.sign_toward) : null,
    };
  });
}

function mapRawTrafficSignals(raw: any): TrafficSignalNode[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((s: any, idx: number) => ({
    id: String(s.id || `route-sig-${idx}`),
    lat: Number(s.lat),
    lon: Number(s.lon),
    shapeIndex: typeof s.shape_index === 'number' ? Number(s.shape_index) : undefined,
    streetName: s.street_name ? String(s.street_name) : undefined,
  }));
}

function computeSegmentBearing(a: [number, number], b: [number, number]): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLon = toRad(b[0] - a[0]);
  const lat1 = toRad(a[1]);
  const lat2 = toRad(b[1]);
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function guessManeuverType(
  text: string,
  isLast: boolean,
  coords?: [number, number][],
  shapeIdx?: number
): number {
  if (isLast) return 4;
  const t = text.toLowerCase();
  if (/迴轉|掉頭|u-turn/.test(t)) return 12;

  // 1. 優先以實際折線幾何轉向角判定（最準確，不受「靠左後右轉」等文字干擾）
  if (coords && typeof shapeIdx === 'number' && shapeIdx > 0 && shapeIdx < coords.length - 1) {
    let prevIdx = shapeIdx - 1;
    while (prevIdx > 0 && haversineKm(coords[prevIdx][1], coords[prevIdx][0], coords[shapeIdx][1], coords[shapeIdx][0]) < 0.012) {
      prevIdx -= 1;
    }
    let nextIdx = shapeIdx + 1;
    while (nextIdx < coords.length - 1 && haversineKm(coords[shapeIdx][1], coords[shapeIdx][0], coords[nextIdx][1], coords[nextIdx][0]) < 0.012) {
      nextIdx += 1;
    }
    const inDist = haversineKm(coords[prevIdx][1], coords[prevIdx][0], coords[shapeIdx][1], coords[shapeIdx][0]);
    const outDist = haversineKm(coords[shapeIdx][1], coords[shapeIdx][0], coords[nextIdx][1], coords[nextIdx][0]);
    if (inDist >= 0.005 && outDist >= 0.005) {
      const inB = computeSegmentBearing(coords[prevIdx], coords[shapeIdx]);
      const outB = computeSegmentBearing(coords[shapeIdx], coords[nextIdx]);
      const delta = ((outB - inB + 540) % 360) - 180; // + = 右轉, - = 左轉
      if (Math.abs(delta) >= 145) return 12;
      if (delta >= 38) return delta >= 115 ? 11 : 10;
      if (delta <= -38) return delta <= -115 ? 14 : 15;
      if (delta >= 16) return 9;
      if (delta <= -16) return 16;
    }
  }

  // 2. 文字備援：先比對明確「右轉/左轉」，最後才比對車道維持「靠右/靠左」
  const rightTurnIdx = Math.max(t.lastIndexOf('右轉'), t.lastIndexOf('向右轉'), t.lastIndexOf('turn right'));
  const leftTurnIdx = Math.max(t.lastIndexOf('左轉'), t.lastIndexOf('向左轉'), t.lastIndexOf('turn left'));
  if (rightTurnIdx >= 0 && rightTurnIdx > leftTurnIdx) return 10;
  if (leftTurnIdx >= 0 && leftTurnIdx > rightTurnIdx) return 15;
  if (/向右微轉|靠右|keep right|slight right/.test(t)) return 9;
  if (/向左微轉|靠左|keep left|slight left/.test(t)) return 16;
  return 8;
}

function findNearestCoordIndex(coords: [number, number][], target: [number, number], minIdx: number): number {
  let bestIdx = Math.min(minIdx, Math.max(0, coords.length - 1));
  let bestDist = Infinity;
  for (let i = minIdx; i < coords.length; i++) {
    const dx = coords[i][0] - target[0];
    const dy = coords[i][1] - target[1];
    const d2 = dx * dx + dy * dy;
    if (d2 < bestDist) {
      bestDist = d2;
      bestIdx = i;
    }
  }
  return bestIdx;
}

function computeBbox(coords: [number, number][], origin: Coordinate, dest: Coordinate): [number, number, number, number] {
  if (!coords.length) {
    return [
      Math.min(origin.lon, dest.lon),
      Math.min(origin.lat, dest.lat),
      Math.max(origin.lon, dest.lon),
      Math.max(origin.lat, dest.lat),
    ];
  }
  let minLon = Infinity, minLat = Infinity, maxLon = -Infinity, maxLat = -Infinity;
  for (const [lon, lat] of coords) {
    if (lon < minLon) minLon = lon;
    if (lat < minLat) minLat = lat;
    if (lon > maxLon) maxLon = lon;
    if (lat > maxLat) maxLat = lat;
  }
  return [minLon, minLat, maxLon, maxLat];
}

function convertAppleRouteToManeuvers(appleRoute: AppleDirectionsRoute): RouteManeuver[] {
  const coords = appleRoute.coordinates || [];
  const totalDistKm = Math.max(0.01, appleRoute.distanceKm || 0.01);
  const totalDurSec = Math.max(1, appleRoute.durationSec || 1);
  const lastIdx = Math.max(0, coords.length - 1);
  const steps = (appleRoute.steps || []).filter((s) => s.instructions && s.instructions.trim().length > 0);

  const maneuvers: RouteManeuver[] = [
    {
      index: 0,
      type: 1,
      instruction: '出發沿路線行駛',
      streetNames: [],
      distanceKm: 0,
      durationSec: 0,
      beginShapeIndex: 0,
      endShapeIndex: 0,
      coordinate: coords[0] ?? null,
    },
  ];

  let cursor = 0;
  for (const st of steps) {
    const stepCoord = Array.isArray(st.coordinate) && st.coordinate.length === 2 ? st.coordinate : coords[cursor];
    const beginIdx = stepCoord ? findNearestCoordIndex(coords, stepCoord, cursor) : cursor;
    cursor = beginIdx;
    const distKm = Math.max(0, (st.distanceMeters || 0) / 1000);
    const estDur = (distKm / totalDistKm) * totalDurSec;
    maneuvers.push({
      index: maneuvers.length,
      type: guessManeuverType(st.instructions, false, coords, beginIdx),
      instruction: st.instructions,
      streetNames: [],
      distanceKm: distKm,
      durationSec: estDur,
      beginShapeIndex: beginIdx,
      endShapeIndex: beginIdx,
      coordinate: stepCoord ?? null,
    });
  }

  maneuvers.push({
    index: maneuvers.length,
    type: 4,
    instruction: '抵達目的地',
    streetNames: [],
    distanceKm: 0,
    durationSec: 0,
    beginShapeIndex: lastIdx,
    endShapeIndex: lastIdx,
    coordinate: coords[lastIdx] ?? null,
  });

  return maneuvers;
}

function remapTrafficSignalsToCoords(
  signals: TrafficSignalNode[],
  coords: [number, number][]
): TrafficSignalNode[] {
  if (!signals.length || coords.length < 2) return [];
  return signals.map((sig) => ({
    ...sig,
    shapeIndex: findNearestCoordIndex(coords, [sig.lon, sig.lat], 0),
  }));
}

function reportValhallaCalibrationSample(params: {
  vehicleType: VehicleClassId;
  origin: Coordinate;
  destination: Coordinate;
  appleRoute: AppleDirectionsRoute;
  valhallaRoute: NavigationRoute | null;
}) {
  if (!params.valhallaRoute) return;
  fetchWithTimeout(
    `${API_BASE}/api/maps/valhalla-calibrate`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        vehicle_type: params.vehicleType,
        origin_lat: params.origin.lat,
        origin_lon: params.origin.lon,
        dest_lat: params.destination.lat,
        dest_lon: params.destination.lon,
        apple_distance_km: params.appleRoute.distanceKm,
        apple_duration_sec: params.appleRoute.durationSec,
        valhalla_distance_km: params.valhallaRoute.distanceKm,
        valhalla_duration_sec: params.valhallaRoute.durationSec,
      }),
    },
    5000
  ).catch(() => {});
}

export function reportTripCalibration(payload: {
  vehicle_type: VehicleClassId;
  predicted_duration_sec: number;
  actual_duration_sec: number;
  stopped_sec: number;
  distance_km: number;
  reroute_count: number;
  origin_lat: number;
  origin_lon: number;
  dest_lat: number;
  dest_lon: number;
}) {
  fetchWithTimeout(
    `${API_BASE}/api/maps/trip-calibrate`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
    5000
  ).catch(() => {});
}

export async function fetchValhallaRoute(params: {
  origin: Coordinate;
  originHeadingDeg?: number | null;
  waypoints?: Coordinate[];
  destination: Coordinate;
  destinationPlaceId?: string;
  vehicleType: VehicleClassId;
  avoidTolls?: boolean;
  avoidHighways?: boolean;
  alternates?: number;
}): Promise<NavigationRoute> {
  const originPayload: { lat: number; lon: number; heading?: number } = {
    lat: params.origin.lat,
    lon: params.origin.lon,
  };
  if (
    typeof params.originHeadingDeg === 'number' &&
    !Number.isNaN(params.originHeadingDeg) &&
    params.originHeadingDeg >= 0 &&
    params.originHeadingDeg <= 360
  ) {
    originPayload.heading = Math.round(params.originHeadingDeg) % 360;
  }

  const waypoints = Array.isArray(params.waypoints) ? params.waypoints : [];
  const altCount = typeof params.alternates === 'number' ? params.alternates : 2;
  // 機車避行：普通機車（白牌）禁行國道與快速公路，規劃時一律要求後端避開高速公路；
  // 大型重機可走快速公路與國道3號甲線，不強制避開，改以規劃後禁行稽核提醒（見下方）。
  const effectiveAvoidHighways = Boolean(params.avoidHighways) || params.vehicleType === 'scooter';
  const tReqStart = Date.now();
  const useAppleForCar = params.vehicleType === 'car' && waypoints.length === 0;
  const wpSig = waypoints.map((w) => `${w.lat.toFixed(4)},${w.lon.toFixed(4)}`).join(';');
  const routeCacheKey =
    originPayload.heading == null
      ? `${params.origin.lat.toFixed(4)},${params.origin.lon.toFixed(4)}|${params.destination.lat.toFixed(4)},${params.destination.lon.toFixed(4)}|${wpSig}|${altCount}|${params.vehicleType}|${params.avoidTolls ? 1 : 0}|${effectiveAvoidHighways ? 1 : 0}`
      : null;

  if (routeCacheKey) {
    const cachedRoute = routeClientCache.get(routeCacheKey);
    if (cachedRoute && Date.now() - cachedRoute.ts < 120000) {
      mapApiPerfCounters.cacheHits += 1;
      mapApiPerfCounters.lastRouteTotalMs = 1;
      mapApiPerfCounters.lastRouteValhallaMs = 0;
      mapApiPerfCounters.lastRouteNetworkMs = 0;
      return {
        ...cachedRoute.data,
        timingMs: {
          valhallaMs: 0,
          signalsMs: 0,
          serverTotalMs: 0,
          networkMs: 0,
          totalMs: 1,
          cached: true,
        },
      };
    }
  }

  const applePromise = useAppleForCar
    ? calculateAppleDirectionsNative({
        originLat: params.origin.lat,
        originLon: params.origin.lon,
        destLat: params.destination.lat,
        destLon: params.destination.lon,
        avoidTolls: params.avoidTolls,
        avoidHighways: params.avoidHighways,
      })
    : Promise.resolve([] as AppleDirectionsRoute[]);

  mapApiPerfCounters.apiRequests += 1;
  const res = await fetchWithTimeout(
    `${API_BASE}/api/maps/route`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        origin: originPayload,
        waypoints: waypoints.map((w) => ({ lat: w.lat, lon: w.lon })),
        destination: { lat: params.destination.lat, lon: params.destination.lon },
        destination_place_id: params.destinationPlaceId,
        vehicle_type: params.vehicleType,
        avoid_tolls: Boolean(params.avoidTolls),
        avoid_highways: effectiveAvoidHighways,
        alternates: altCount,
      }),
    },
    14000
  );

  const json = await res.json().catch(() => null);
  const totalClientMs = Date.now() - tReqStart;
  if (!res.ok || !json) {
    throw new Error(json?.detail || '路線規劃失敗，請檢查網路或重新選擇目的地');
  }

  const srvTiming = json.timing_ms || {};
  const valhallaMs = Number(srvTiming.valhalla_ms || 0);
  const signalsMs = Number(srvTiming.signals_ms || 0);
  const serverTotalMs = Number(srvTiming.total_ms || 0);
  const networkMs = Math.max(0, totalClientMs - serverTotalMs);
  mapApiPerfCounters.lastRouteTotalMs = totalClientMs;
  mapApiPerfCounters.lastRouteValhallaMs = valhallaMs;
  mapApiPerfCounters.lastRouteNetworkMs = networkMs;

  const maneuvers = mapRawManeuvers(json.maneuvers);
  const trafficSignals = mapRawTrafficSignals(json.traffic_signals);
  const alternatives: RouteAlternative[] = Array.isArray(json.alternatives)
    ? json.alternatives.map((alt: any, idx: number) => ({
        index: typeof alt.index === 'number' ? alt.index : idx + 1,
        label: String(alt.label || `備選路線 ${idx + 1}`),
        distanceKm: Number(alt.distance_km || 0),
        durationSec: Number(alt.duration_sec || 0),
        bbox:
          Array.isArray(alt.bbox) && alt.bbox.length === 4
            ? [Number(alt.bbox[0]), Number(alt.bbox[1]), Number(alt.bbox[2]), Number(alt.bbox[3])]
            : [
                Math.min(params.origin.lon, params.destination.lon),
                Math.min(params.origin.lat, params.destination.lat),
                Math.max(params.origin.lon, params.destination.lon),
                Math.max(params.origin.lat, params.destination.lat),
              ],
        coordinates: Array.isArray(alt.coordinates) ? alt.coordinates : [],
        maneuvers: mapRawManeuvers(alt.maneuvers),
        trafficSignals: mapRawTrafficSignals(alt.traffic_signals),
        trafficSignalCount:
          typeof alt.traffic_signal_count === 'number' ? Number(alt.traffic_signal_count) : undefined,
      }))
    : [];

  const builtRoute: NavigationRoute = {
    engine: 'valhalla',
    vehicleType: params.vehicleType,
    transitPending: Boolean(json.transit_pending),
    headingVerified: Boolean(json.heading_verified),
    headingUnverified: Boolean(json.heading_unverified),
    warning: json.warning ? String(json.warning) : null,
    distanceKm: Number(json.distance_km || 0),
    durationSec: Number(json.duration_sec || 0),
    bbox:
      Array.isArray(json.bbox) && json.bbox.length === 4
        ? [Number(json.bbox[0]), Number(json.bbox[1]), Number(json.bbox[2]), Number(json.bbox[3])]
        : [
            Math.min(params.origin.lon, params.destination.lon),
            Math.min(params.origin.lat, params.destination.lat),
            Math.max(params.origin.lon, params.destination.lon),
            Math.max(params.origin.lat, params.destination.lat),
          ],
    coordinates: Array.isArray(json.coordinates) ? json.coordinates : [],
    maneuvers,
    trafficSignals,
    trafficSignalCount:
      typeof json.traffic_signal_count === 'number'
        ? Number(json.traffic_signal_count)
        : trafficSignals.length,
    alternatives,
    timingMs: {
      valhallaMs,
      signalsMs,
      serverTotalMs,
      networkMs,
      totalMs: totalClientMs,
      cached: Boolean(srvTiming.cached),
    },
    fetchedAt: Date.now(),
  };

  // 機車禁行稽核：後端依 vehicle_type 規劃，前端再以台灣禁行規則（國道／快速公路編號
  // + 著名禁行路段清單）檢查主路線路名，行經疑似禁行段時併入路線警告提醒騎士確認。
  const restrictionWarning = formatRestrictionWarning(
    auditRouteForMotorcycleRestrictions(params.vehicleType, builtRoute.maneuvers)
  );
  if (restrictionWarning) {
    builtRoute.warning = builtRoute.warning
      ? `${builtRoute.warning}\n${restrictionWarning}`
      : restrictionWarning;
  }

  if (routeCacheKey) {
    if (routeClientCache.size > 40) routeClientCache.clear();
    routeClientCache.set(routeCacheKey, { ts: Date.now(), data: builtRoute });
  }

  const appleRoutes = await applePromise;
  if (useAppleForCar && appleRoutes.length > 0) {
    const primaryApple = appleRoutes[0];
    reportValhallaCalibrationSample({
      vehicleType: params.vehicleType,
      origin: params.origin,
      destination: params.destination,
      appleRoute: primaryApple,
      valhallaRoute: builtRoute,
    });
    const appleAlts: RouteAlternative[] = appleRoutes.slice(1).map((ar, idx) => {
      const remappedSignals = remapTrafficSignalsToCoords(builtRoute.trafficSignals || [], ar.coordinates);
      return {
        index: idx + 1,
        label: ar.name ? `備選 · ${ar.name}` : `Apple 備選 ${idx + 1}`,
        distanceKm: ar.distanceKm,
        durationSec: ar.durationSec,
        bbox: computeBbox(ar.coordinates, params.origin, params.destination),
        coordinates: ar.coordinates,
        maneuvers: convertAppleRouteToManeuvers(ar),
        trafficSignals: remappedSignals,
        trafficSignalCount: remappedSignals.length,
      };
    });
    const remappedPrimarySignals = remapTrafficSignalsToCoords(builtRoute.trafficSignals || [], primaryApple.coordinates);
    const mergedAppleRoute: NavigationRoute = {
      ...builtRoute,
      engine: 'apple_mkdirections',
      distanceKm: primaryApple.distanceKm,
      durationSec: primaryApple.durationSec,
      bbox: computeBbox(primaryApple.coordinates, params.origin, params.destination),
      coordinates: primaryApple.coordinates,
      maneuvers: convertAppleRouteToManeuvers(primaryApple),
      trafficSignals: remappedPrimarySignals,
      trafficSignalCount: remappedPrimarySignals.length,
      alternatives: appleAlts.length > 0 ? appleAlts : builtRoute.alternatives,
      timingMs: {
        ...builtRoute.timingMs!,
        totalMs: Date.now() - tReqStart,
      },
      fetchedAt: Date.now(),
    };
    if (routeCacheKey) {
      routeClientCache.set(routeCacheKey, { ts: Date.now(), data: mergedAppleRoute });
    }
    return mergedAppleRoute;
  }

  return builtRoute;
}

/**
 * 查詢地圖中心周邊的 OSM / Valhalla 紅綠燈號誌位置（GET /api/maps/traffic-signals）
 */
export async function fetchTrafficSignalsNear(
  center: Coordinate,
  radiusMeters = 850
): Promise<TrafficSignalNode[]> {
  const key = `${(Math.round(center.lat / 0.008) * 0.008).toFixed(3)},${(
    Math.round(center.lon / 0.008) * 0.008
  ).toFixed(3)},${radiusMeters}`;
  const hit = trafficSignalsClientCache.get(key);
  if (hit && Date.now() - hit.ts < CLIENT_CACHE_TTL_MS) {
    mapApiPerfCounters.cacheHits += 1;
    return hit.data;
  }
  mapApiPerfCounters.apiRequests += 1;
  try {
    const res = await fetchWithTimeout(
      `${API_BASE}/api/maps/traffic-signals?lat=${center.lat.toFixed(4)}&lon=${center.lon.toFixed(
        4
      )}&radius_m=${radiusMeters}`,
      {},
      6500
    );
    if (!res.ok) return [];
    const json = await res.json();
    if (!Array.isArray(json?.signals)) return [];
    const out: TrafficSignalNode[] = json.signals.map((s: any, idx: number) => ({
      id: String(s.id || `sig-${idx}`),
      lat: Number(s.lat),
      lon: Number(s.lon),
    }));
    if (trafficSignalsClientCache.size > 60) trafficSignalsClientCache.clear();
    trafficSignalsClientCache.set(key, { ts: Date.now(), data: out });
    return out;
  } catch {
    return [];
  }
}

/**
 * 放大至路口等級（zoom >= 16.0）時取得真實 OSM 高精度道路面積、路口輪廓、中央分隔島、
 * 真實車道分隔線、雙黃線、斑馬線與停止線（GET /api/maps/hd-roads），具客戶端網格快取避免重複下載
 */
export async function fetchHdRoadsNear(center: Coordinate): Promise<HdRoadsPayload | null> {
  const key = `${(Math.round(center.lat / 0.003) * 0.003).toFixed(4)},${(
    Math.round(center.lon / 0.003) * 0.003
  ).toFixed(4)}`;
  const hit = hdRoadsClientCache.get(key);
  if (hit && Date.now() - hit.ts < CLIENT_CACHE_TTL_MS) {
    mapApiPerfCounters.cacheHits += 1;
    mapApiPerfCounters.lastHdRoadsLatencyMs = 1;
    return hit.data;
  }
  const t0 = Date.now();
  mapApiPerfCounters.apiRequests += 1;
  try {
    const res = await fetchWithTimeout(
      `${API_BASE}/api/maps/hd-roads?lat=${center.lat.toFixed(5)}&lon=${center.lon.toFixed(5)}`,
      {},
      8500
    );
    if (!res.ok) return null;
    const json = await res.json();
    if (json?.status === 'ok' && json?.layers) {
      mapApiPerfCounters.lastHdRoadsLatencyMs = Date.now() - t0;
      const payload = json as HdRoadsPayload;
      if (hdRoadsClientCache.size > 40) hdRoadsClientCache.clear();
      hdRoadsClientCache.set(key, { ts: Date.now(), data: payload });
      return payload;
    }
  } catch {
    // ignore
  }
  return null;
}

export function formatDurationZh(seconds: number): string {
  const totalMins = Math.max(1, Math.round(seconds / 60));
  if (totalMins < 60) return `${totalMins} 分鐘`;
  const hrs = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  return mins > 0 ? `${hrs} 小時 ${mins} 分` : `${hrs} 小時`;
}

export function formatEtaTime(secondsFromNow: number): string {
  const arrival = new Date(Date.now() + secondsFromNow * 1000);
  return `${String(arrival.getHours()).padStart(2, '0')}:${String(arrival.getMinutes()).padStart(2, '0')}`;
}

/**
 * 查詢即時 YouBike 2.0 / 2.0E 站點資訊（GET /api/maps/youbike，絕不使用假數字）
 */
export async function fetchYouBikeNear(
  center: Coordinate,
  radiusMeters = 1500
): Promise<YouBikeResponse> {
  const key = `${(Math.round(center.lat / 0.004) * 0.004).toFixed(3)},${(
    Math.round(center.lon / 0.004) * 0.004
  ).toFixed(3)},${radiusMeters}`;
  const hit = youBikeClientCache.get(key);
  if (hit && Date.now() - hit.ts < YOUBIKE_CACHE_TTL_MS) {
    mapApiPerfCounters.cacheHits += 1;
    return hit.data;
  }
  mapApiPerfCounters.apiRequests += 1;
  try {
    const res = await fetchWithTimeout(
      `${API_BASE}/api/maps/youbike?lat=${center.lat.toFixed(5)}&lon=${center.lon.toFixed(
        5
      )}&radius_m=${radiusMeters}`,
      {},
      7500
    );
    if (!res.ok) {
      return { liveAvailable: false, statusMessage: '即時資訊暫時無法取得', stations: [] };
    }
    const json = await res.json();
    const stations: YouBikeStation[] = Array.isArray(json.stations)
      ? json.stations.map((s: any) => ({
          id: String(s.id || `youbike_${s.sno}`),
          sno: String(s.sno || ''),
          name: String(s.name || 'YouBike 站點'),
          shortName: String(s.short_name || s.name || 'YouBike'),
          area: String(s.area || ''),
          address: String(s.address || ''),
          lat: Number(s.lat),
          lon: Number(s.lon),
          availableBikes: typeof s.available_bikes === 'number' ? s.available_bikes : null,
          available20: typeof s.available_2_0 === 'number' ? s.available_2_0 : null,
          available20E: typeof s.available_2_0e === 'number' ? s.available_2_0e : null,
          availableReturnDocks:
            typeof s.available_return_docks === 'number' ? s.available_return_docks : null,
          totalDocks: typeof s.total_docks === 'number' ? s.total_docks : null,
          active: s.active !== false,
          updatedAt: String(s.updated_at || ''),
          source: String(s.source || '官方開放資料'),
          distanceKm: typeof s.distance_km === 'number' ? s.distance_km : undefined,
        }))
      : [];
    const out: YouBikeResponse = {
      liveAvailable: Boolean(json.live_available),
      statusMessage: json.status_message ? String(json.status_message) : undefined,
      stations,
    };
    if (youBikeClientCache.size > 30) youBikeClientCache.clear();
    youBikeClientCache.set(key, { ts: Date.now(), data: out });
    return out;
  } catch {
    return { liveAvailable: false, statusMessage: '即時資訊暫時無法取得', stations: [] };
  }
}

/**
 * 查詢可互動公車站牌（GET /api/maps/transit-stops，含獨立 place_id、方向區分與停靠路線）
 */
export async function fetchTransitStopsNear(
  center: Coordinate,
  radiusMeters = 650
): Promise<TransitBusStop[]> {
  const key = `${(Math.round(center.lat / 0.005) * 0.005).toFixed(3)},${(
    Math.round(center.lon / 0.005) * 0.005
  ).toFixed(3)},${radiusMeters}`;
  const hit = transitStopsClientCache.get(key);
  if (hit && Date.now() - hit.ts < CLIENT_CACHE_TTL_MS * 2) {
    mapApiPerfCounters.cacheHits += 1;
    return hit.data;
  }
  mapApiPerfCounters.apiRequests += 1;
  try {
    const res = await fetchWithTimeout(
      `${API_BASE}/api/maps/transit-stops?lat=${center.lat.toFixed(5)}&lon=${center.lon.toFixed(
        5
      )}&radius_m=${radiusMeters}`,
      {},
      7500
    );
    if (!res.ok) return [];
    const json = await res.json();
    const out: TransitBusStop[] = Array.isArray(json.stops)
      ? json.stops.map((s: any) => ({
          id: String(s.id),
          osmId: typeof s.osm_id === 'number' ? s.osm_id : undefined,
          stopType: (s.stop_type === 'mrt' || s.stop_type === 'rail' ? s.stop_type : 'bus') as
            | 'bus'
            | 'mrt'
            | 'rail',
          name: String(s.name || '公車站'),
          directionLabel: String(s.direction_label || '公車站牌'),
          lat: Number(s.lat),
          lon: Number(s.lon),
          ref: s.ref ? String(s.ref) : undefined,
          routes: Array.isArray(s.routes)
            ? s.routes.map((r: any) => ({
                routeName: String(r.route_name || ''),
                direction: String(r.direction || ''),
                etaText: String(r.eta_text || '即時到站資訊暫時無法取得'),
              }))
            : [],
          distanceKm: typeof s.distance_km === 'number' ? s.distance_km : undefined,
        }))
      : [];
    if (transitStopsClientCache.size > 40) transitStopsClientCache.clear();
    transitStopsClientCache.set(key, { ts: Date.now(), data: out });
    return out;
  } catch {
    return [];
  }
}

export interface ViewportPoi {
  place_id: string;
  name: string;
  category: string;
  address: string;
  city: string;
  district: string;
  lat: number;
  lon: number;
  phone?: string;
  opening_hours?: string;
}

const viewportPoiClientCache = new Map<string, { ts: number; data: ViewportPoi[] }>();

/**
 * 查詢視口內 GOBA 自建台灣地標（GET /api/maps/pois-viewport）
 */
export async function fetchViewportPois(
  center: Coordinate,
  zoom: number
): Promise<ViewportPoi[]> {
  if (zoom < 13.8) return [];
  const zBucket = zoom >= 16.0 ? 16 : zoom >= 15.0 ? 15 : 14;
  const gridStep = zBucket >= 16 ? 0.008 : zBucket >= 15 ? 0.016 : 0.03;
  const gLat = Math.round(center.lat / gridStep) * gridStep;
  const gLon = Math.round(center.lon / gridStep) * gridStep;
  const key = `${gLat.toFixed(3)},${gLon.toFixed(3)},z${zBucket}`;
  const hit = viewportPoiClientCache.get(key);
  if (hit && Date.now() - hit.ts < CLIENT_CACHE_TTL_MS * 3) {
    mapApiPerfCounters.cacheHits += 1;
    return hit.data;
  }
  const spanLat = zBucket >= 16 ? 0.012 : zBucket >= 15 ? 0.024 : 0.048;
  const spanLon = spanLat * 1.15;
  const minLat = gLat - spanLat;
  const maxLat = gLat + spanLat;
  const minLon = gLon - spanLon;
  const maxLon = gLon + spanLon;
  const limit = zBucket >= 16 ? 28 : zBucket >= 15 ? 22 : 16;
  mapApiPerfCounters.apiRequests += 1;
  try {
    const res = await fetchWithTimeout(
      `${API_BASE}/api/maps/pois-viewport?min_lat=${minLat.toFixed(5)}&min_lon=${minLon.toFixed(
        5
      )}&max_lat=${maxLat.toFixed(5)}&max_lon=${maxLon.toFixed(5)}&zoom=${zoom.toFixed(
        1
      )}&limit=${limit}`,
      {},
      6000
    );
    if (!res.ok) return [];
    const json = await res.json();
    const out: ViewportPoi[] = Array.isArray(json.pois) ? json.pois : [];
    if (viewportPoiClientCache.size > 50) viewportPoiClientCache.clear();
    viewportPoiClientCache.set(key, { ts: Date.now(), data: out });
    return out;
  } catch {
    return [];
  }
}

export type ManeuverArrowKind =
  | 'start'
  | 'arrive'
  | 'straight'
  | 'left_90'
  | 'right_90'
  | 'sharp_left'
  | 'sharp_right'
  | 'keep_left'
  | 'keep_right'
  | 'ramp_left'
  | 'ramp_right'
  | 'exit_left'
  | 'exit_right'
  | 'uturn_left'
  | 'uturn_right'
  | 'roundabout';

/**
 * P0 #5：嚴格依據 Valhalla maneuver.type 決定語意箭頭類型，
 * 絕不將「靠左／靠右／匣道分流」與 90 度左右轉混為一談！
 */
export function getManeuverArrowKind(type: number): ManeuverArrowKind {
  switch (type) {
    case 1:
    case 2:
    case 3:
      return 'start';
    case 4:
    case 5:
    case 6:
      return 'arrive';
    case 9: // kSlightRight
    case 23: // kStayRight
      return 'keep_right';
    case 10: // kRight
      return 'right_90';
    case 11: // kSharpRight
      return 'sharp_right';
    case 12: // kUturnRight
      return 'uturn_right';
    case 13: // kUturnLeft
      return 'uturn_left';
    case 14: // kSharpLeft
      return 'sharp_left';
    case 15: // kLeft
      return 'left_90';
    case 16: // kSlightLeft
    case 24: // kStayLeft
      return 'keep_left';
    case 18: // kRampRight
      return 'ramp_right';
    case 19: // kRampLeft
      return 'ramp_left';
    case 20: // kExitRight
      return 'exit_right';
    case 21: // kExitLeft
      return 'exit_left';
    case 26:
    case 27:
      return 'roundabout';
    default:
      return 'straight';
  }
}

export function getManeuverIconName(type: number): string {
  const kind = getManeuverArrowKind(type);
  if (kind === 'start') return 'navigate';
  if (kind === 'arrive') return 'flag';
  if (kind === 'right_90' || kind === 'sharp_right') return 'return-up-forward';
  if (kind === 'left_90' || kind === 'sharp_left') return 'return-up-back';
  if (kind === 'keep_right' || kind === 'ramp_right' || kind === 'exit_right') return 'trending-up';
  if (kind === 'keep_left' || kind === 'ramp_left' || kind === 'exit_left') return 'git-branch';
  if (kind === 'uturn_left' || kind === 'uturn_right') return 'refresh';
  if (kind === 'roundabout') return 'sync-circle';
  return 'arrow-up';
}
