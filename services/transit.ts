/**
 * 大眾運輸服務層（TDX 運輸資料流通服務平臺）
 * ------------------------------------------------------------
 * 資料來源：交通部 TDX（https://tdx.transportdata.tw），API 文件見
 * 平台 Swagger（開發指引 > API 說明）與官方範例程式
 * https://github.com/tdxmotc/SampleCode 。
 *
 * 認證：OIDC Client Credentials。先以 Client Id / Client Secret 向
 *   POST https://tdx.transportdata.tw/auth/realms/TDXConnect/protocol/openid-connect/token
 * 換取 Access Token（預設效期 86400 秒），再以
 *   Authorization: Bearer <token>
 * 呼叫 https://tdx.transportdata.tw/api/basic 底下的資料 API。
 * Token 端點限制：每個 Client_Id 每分鐘最多 20 次，因此本模組會
 * 快取 Token（到期前 60 秒才重取）且同一時間只發一個換取請求。
 *
 * 金鑰設定：複製 app/.env.example 為 app/.env，填入
 *   EXPO_PUBLIC_TDX_CLIENT_ID / EXPO_PUBLIC_TDX_CLIENT_SECRET
 * 詳細申請步驟見專案根目錄 docs/TDX設定說明.md。
 *
 * ⚠️ 安全提醒：EXPO_PUBLIC_ 開頭的變數會被打包進 App，任何人都能
 * 從安裝包中取出。個人開發／測試可接受；正式上架前建議改由自家
 * 後端代理 TDX 請求、金鑰只放後端（見說明文件「正式上架建議」）。
 *
 * 降級設計：未設定金鑰時所有查詢函式都不會發出網路請求，而是回傳
 * { status: 'not_configured' }，UI 應退回既有行為（步行距離參考＋
 * 一鍵開啟地圖查班次）並顯示提示。查詢函式一律不 throw，結果以
 * TransitResult<T> 判別式聯集回傳，方便 UI 分支處理。
 */

import { fetchWithTimeout, getReadableError, haversineKm } from './api';

// ---------------------------------------------------------------------------
// 基本型別
// ---------------------------------------------------------------------------

export interface TransitCoordinate {
  lat: number;
  lon: number;
}

export type TransitMode = 'bus' | 'metro' | 'tra';

/** 查詢結果：ok / 未設定金鑰（降級）/ 查詢失敗 */
export type TransitResult<T> =
  | { status: 'ok'; data: T; fetchedAt: number }
  | { status: 'not_configured'; message: string }
  | { status: 'error'; message: string; code: TransitErrorCode };

export type TransitErrorCode =
  | 'auth_failed'
  | 'rate_limited'
  | 'http_error'
  | 'network_error'
  | 'invalid_response';

export interface TransitConfigStatus {
  configured: boolean;
  /** 缺少的環境變數名稱（未設定時供 UI／文件提示） */
  missing: string[];
}

const NOT_CONFIGURED_MESSAGE =
  '尚未設定 TDX 金鑰，無法查詢即時班次；請依 docs/TDX設定說明.md 申請並填入 app/.env。';

// ---------------------------------------------------------------------------
// 金鑰與 Token
// ---------------------------------------------------------------------------

const TDX_TOKEN_URL =
  'https://tdx.transportdata.tw/auth/realms/TDXConnect/protocol/openid-connect/token';
const TDX_API_BASE = 'https://tdx.transportdata.tw/api/basic';

function readEnv(name: string): string {
  // Expo 會在打包時把 EXPO_PUBLIC_ 變數內嵌進 bundle；必須用靜態成員存取
  // process.env.EXPO_PUBLIC_XXX 才能被正確替換，故不可用動態索引讀取。
  if (name === 'EXPO_PUBLIC_TDX_CLIENT_ID') {
    return (process.env.EXPO_PUBLIC_TDX_CLIENT_ID ?? '').trim();
  }
  if (name === 'EXPO_PUBLIC_TDX_CLIENT_SECRET') {
    return (process.env.EXPO_PUBLIC_TDX_CLIENT_SECRET ?? '').trim();
  }
  return '';
}

export function getTransitConfigStatus(): TransitConfigStatus {
  const missing: string[] = [];
  if (!readEnv('EXPO_PUBLIC_TDX_CLIENT_ID')) missing.push('EXPO_PUBLIC_TDX_CLIENT_ID');
  if (!readEnv('EXPO_PUBLIC_TDX_CLIENT_SECRET')) missing.push('EXPO_PUBLIC_TDX_CLIENT_SECRET');
  return { configured: missing.length === 0, missing };
}

export function isTransitConfigured(): boolean {
  return getTransitConfigStatus().configured;
}

class TransitRequestError extends Error {
  code: TransitErrorCode;
  httpStatus?: number;
  constructor(code: TransitErrorCode, message: string, httpStatus?: number) {
    super(message);
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

let cachedToken: { value: string; expiresAtMs: number } | null = null;
let tokenInflight: Promise<string> | null = null;

async function fetchAccessToken(): Promise<string> {
  const clientId = readEnv('EXPO_PUBLIC_TDX_CLIENT_ID');
  const clientSecret = readEnv('EXPO_PUBLIC_TDX_CLIENT_SECRET');
  const body =
    `grant_type=client_credentials` +
    `&client_id=${encodeURIComponent(clientId)}` +
    `&client_secret=${encodeURIComponent(clientSecret)}`;

  let res: Response;
  try {
    res = await fetchWithTimeout(
      TDX_TOKEN_URL,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
      },
      10000
    );
  } catch (err) {
    throw new TransitRequestError('network_error', getReadableError(err, '無法連線至 TDX 認證服務'));
  }

  if (res.status === 429) {
    throw new TransitRequestError(
      'rate_limited',
      'TDX 認證請求過於頻繁（每分鐘上限 20 次），請稍候再試',
      429
    );
  }
  if (!res.ok) {
    throw new TransitRequestError(
      'auth_failed',
      `TDX 金鑰驗證失敗（HTTP ${res.status}），請確認 app/.env 的 Client Id / Secret 是否正確`,
      res.status
    );
  }

  const json: unknown = await res.json().catch(() => null);
  const record = asRecord(json);
  const token = typeof record?.access_token === 'string' ? record.access_token : '';
  const expiresInSec =
    typeof record?.expires_in === 'number' && record.expires_in > 0 ? record.expires_in : 86400;
  if (!token) {
    throw new TransitRequestError('invalid_response', 'TDX 認證回應格式異常，未取得 Access Token');
  }
  // 提早 60 秒視為過期，避免邊界時間用舊 Token 打 API 被拒
  cachedToken = { value: token, expiresAtMs: Date.now() + Math.max(30, expiresInSec - 60) * 1000 };
  return token;
}

async function getAccessToken(forceRefresh = false): Promise<string> {
  if (!forceRefresh && cachedToken && cachedToken.expiresAtMs > Date.now()) {
    return cachedToken.value;
  }
  if (!tokenInflight) {
    tokenInflight = fetchAccessToken().finally(() => {
      tokenInflight = null;
    });
  }
  return tokenInflight;
}

/** 測試或金鑰更換後可呼叫，清除快取 Token */
export function clearTransitTokenCache(): void {
  cachedToken = null;
}

// ---------------------------------------------------------------------------
// 通用請求（OData 查詢參數：$format / $filter / $top / $spatialFilter）
// ---------------------------------------------------------------------------

export interface TdxQueryOptions {
  filter?: string;
  top?: number;
  orderBy?: string;
  select?: string;
  /** 空間過濾：nearby(lat, lon, meters)，TDX 上限 1000 公尺 */
  nearby?: { lat: number; lon: number; meters: number };
}

function buildQueryString(query?: TdxQueryOptions): string {
  const params: string[] = ['$format=JSON'];
  if (query?.filter) params.push(`$filter=${encodeURIComponent(query.filter)}`);
  if (query?.select) params.push(`$select=${encodeURIComponent(query.select)}`);
  if (query?.orderBy) params.push(`$orderby=${encodeURIComponent(query.orderBy)}`);
  if (typeof query?.top === 'number') params.push(`$top=${Math.max(1, Math.floor(query.top))}`);
  if (query?.nearby) {
    const meters = Math.min(1000, Math.max(10, Math.round(query.nearby.meters)));
    const spatial = `nearby(${query.nearby.lat},${query.nearby.lon},${meters})`;
    params.push(`$spatialFilter=${encodeURIComponent(spatial)}`);
  }
  return params.join('&');
}

async function tdxGet(path: string, query?: TdxQueryOptions): Promise<unknown> {
  const url = `${TDX_API_BASE}${path}?${buildQueryString(query)}`;

  const doFetch = async (token: string): Promise<Response> => {
    try {
      return await fetchWithTimeout(
        url,
        { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } },
        12000
      );
    } catch (err) {
      throw new TransitRequestError('network_error', getReadableError(err, '無法連線至 TDX 服務'));
    }
  };

  let token = await getAccessToken();
  let res = await doFetch(token);
  if (res.status === 401) {
    // Token 可能已被撤銷或提早過期：強制重取一次再試，仍失敗才報錯
    clearTransitTokenCache();
    token = await getAccessToken(true);
    res = await doFetch(token);
  }
  if (res.status === 429) {
    throw new TransitRequestError(
      'rate_limited',
      'TDX 查詢次數已達方案上限，請稍候再試（或至 TDX 會員中心確認訂閱方案）',
      429
    );
  }
  if (res.status === 401 || res.status === 403) {
    throw new TransitRequestError(
      'auth_failed',
      `TDX 拒絕存取（HTTP ${res.status}），請確認金鑰有效且方案包含此資料服務`,
      res.status
    );
  }
  if (!res.ok) {
    throw new TransitRequestError('http_error', `TDX 查詢失敗（HTTP ${res.status}）`, res.status);
  }
  const json: unknown = await res.json().catch(() => null);
  if (json === null) {
    throw new TransitRequestError('invalid_response', 'TDX 回應不是有效的 JSON');
  }
  return json;
}

/** 包裝查詢：未設定金鑰直接回降級狀態；其餘錯誤轉成 error 結果，不 throw */
async function runQuery<T>(fn: () => Promise<T>): Promise<TransitResult<T>> {
  if (!isTransitConfigured()) {
    return { status: 'not_configured', message: NOT_CONFIGURED_MESSAGE };
  }
  try {
    const data = await fn();
    return { status: 'ok', data, fetchedAt: Date.now() };
  } catch (err) {
    if (err instanceof TransitRequestError) {
      return { status: 'error', message: err.message, code: err.code };
    }
    return { status: 'error', message: getReadableError(err, '大眾運輸查詢失敗，請稍後重試'), code: 'network_error' };
  }
}

// ---------------------------------------------------------------------------
// 回應解析小工具（TDX 欄位偶有缺漏，一律防禦性解析）
// ---------------------------------------------------------------------------

type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as JsonRecord)
    : null;
}

function asArray(value: unknown): JsonRecord[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is JsonRecord => asRecord(item) !== null);
}

/** TDX 名稱欄位多為 { Zh_tw, En }，少數為純字串 */
function nameZh(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  const record = asRecord(value);
  if (!record) return '';
  const zh = record.Zh_tw ?? record.Zh_TW ?? record.En;
  return typeof zh === 'string' ? zh.trim() : '';
}

function strField(record: JsonRecord, key: string): string {
  const value = record[key];
  return typeof value === 'string' ? value.trim() : value == null ? '' : String(value);
}

function numField(record: JsonRecord, key: string): number | null {
  const value = record[key];
  const num = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  return Number.isFinite(num) ? num : null;
}

function positionOf(record: JsonRecord): TransitCoordinate | null {
  const pos = asRecord(record.StationPosition) ?? asRecord(record.StopPosition);
  if (!pos) return null;
  const lat = numField(pos, 'PositionLat');
  const lon = numField(pos, 'PositionLon');
  if (lat === null || lon === null || (lat === 0 && lon === 0)) return null;
  return { lat, lon };
}

function distanceMeters(a: TransitCoordinate, b: TransitCoordinate): number {
  return Math.round(haversineKm(a.lat, a.lon, b.lat, b.lon) * 1000);
}

export function formatTransitDistance(meters: number): string {
  if (meters < 1000) return `${meters} 公尺`;
  return `${(meters / 1000).toFixed(1)} 公里`;
}

/** 步行時間粗估（約 80 公尺/分鐘），供 UI 顯示「步行約 X 分鐘」 */
export function estimateWalkMinutes(meters: number): number {
  return Math.max(1, Math.round(meters / 80));
}

// ---------------------------------------------------------------------------
// 縣市與捷運系統對照
// ---------------------------------------------------------------------------

/** TDX 市區公車縣市代碼 */
export type TdxCityCode =
  | 'Taipei' | 'NewTaipei' | 'Taoyuan' | 'Taichung' | 'Tainan' | 'Kaohsiung'
  | 'Keelung' | 'Hsinchu' | 'HsinchuCounty' | 'MiaoliCounty' | 'ChanghuaCounty'
  | 'NantouCounty' | 'YunlinCounty' | 'Chiayi' | 'ChiayiCounty' | 'PingtungCounty'
  | 'YilanCounty' | 'HualienCounty' | 'TaitungCounty' | 'PenghuCounty'
  | 'KinmenCounty' | 'LienchiangCounty';

interface CityCenter {
  code: TdxCityCode;
  label: string;
  lat: number;
  lon: number;
}

// 縣市政府／主要市區座標，僅用於「座標屬哪個縣市」的近似判斷；
// 縣市交界處可能誤判，呼叫端可用 options.city 明確指定。
const CITY_CENTERS: CityCenter[] = [
  { code: 'Taipei', label: '臺北市', lat: 25.0375, lon: 121.5637 },
  { code: 'NewTaipei', label: '新北市', lat: 25.0120, lon: 121.4657 },
  { code: 'Taoyuan', label: '桃園市', lat: 24.9936, lon: 121.3010 },
  { code: 'Taichung', label: '臺中市', lat: 24.1477, lon: 120.6736 },
  { code: 'Tainan', label: '臺南市', lat: 22.9997, lon: 120.2270 },
  { code: 'Kaohsiung', label: '高雄市', lat: 22.6273, lon: 120.3014 },
  { code: 'Keelung', label: '基隆市', lat: 25.1276, lon: 121.7392 },
  { code: 'Hsinchu', label: '新竹市', lat: 24.8138, lon: 120.9675 },
  { code: 'HsinchuCounty', label: '新竹縣', lat: 24.8387, lon: 121.0177 },
  { code: 'MiaoliCounty', label: '苗栗縣', lat: 24.5602, lon: 120.8214 },
  { code: 'ChanghuaCounty', label: '彰化縣', lat: 24.0518, lon: 120.5161 },
  { code: 'NantouCounty', label: '南投縣', lat: 23.9609, lon: 120.9719 },
  { code: 'YunlinCounty', label: '雲林縣', lat: 23.7092, lon: 120.4313 },
  { code: 'Chiayi', label: '嘉義市', lat: 23.4801, lon: 120.4491 },
  { code: 'ChiayiCounty', label: '嘉義縣', lat: 23.4518, lon: 120.2555 },
  { code: 'PingtungCounty', label: '屏東縣', lat: 22.6690, lon: 120.4861 },
  { code: 'YilanCounty', label: '宜蘭縣', lat: 24.7570, lon: 121.7530 },
  { code: 'HualienCounty', label: '花蓮縣', lat: 23.9872, lon: 121.6015 },
  { code: 'TaitungCounty', label: '臺東縣', lat: 22.7583, lon: 121.1444 },
  { code: 'PenghuCounty', label: '澎湖縣', lat: 23.5711, lon: 119.5793 },
  { code: 'KinmenCounty', label: '金門縣', lat: 24.4493, lon: 118.3767 },
  { code: 'LienchiangCounty', label: '連江縣', lat: 26.1505, lon: 119.9499 },
];

export function resolveTdxCity(coord: TransitCoordinate): { code: TdxCityCode; label: string } {
  let best = CITY_CENTERS[0];
  let bestKm = Infinity;
  for (const city of CITY_CENTERS) {
    const km = haversineKm(coord.lat, coord.lon, city.lat, city.lon);
    if (km < bestKm) {
      bestKm = km;
      best = city;
    }
  }
  return { code: best.code, label: best.label };
}

/** TDX 軌道系統代碼（捷運／輕軌） */
export type MetroSystemCode =
  | 'TRTC' | 'NTMC' | 'NTDLRT' | 'NTALRT' | 'TYMC' | 'TMRT' | 'KRTC' | 'KLRT';

export const METRO_SYSTEM_LABELS: Record<MetroSystemCode, string> = {
  TRTC: '臺北捷運',
  NTMC: '新北捷運',
  NTDLRT: '淡海輕軌',
  NTALRT: '安坑輕軌',
  TYMC: '桃園捷運',
  TMRT: '臺中捷運',
  KRTC: '高雄捷運',
  KLRT: '高雄輕軌',
};

/** 依縣市決定要查哪些捷運系統（雙北互通，故兩市都查北捷＋新北捷運） */
const METRO_SYSTEMS_BY_CITY: Partial<Record<TdxCityCode, MetroSystemCode[]>> = {
  Taipei: ['TRTC', 'NTMC'],
  NewTaipei: ['TRTC', 'NTMC', 'NTDLRT', 'NTALRT'],
  Taoyuan: ['TYMC'],
  Taichung: ['TMRT'],
  Kaohsiung: ['KRTC', 'KLRT'],
};

/** LiveBoard 即時看板僅支援這四個系統，其餘系統 TDX 回 HTTP 400 */
const METRO_LIVEBOARD_SYSTEMS: ReadonlySet<MetroSystemCode> = new Set([
  'TRTC', 'KRTC', 'TYMC', 'KLRT',
]);

export function metroSupportsLiveBoard(system: MetroSystemCode): boolean {
  return METRO_LIVEBOARD_SYSTEMS.has(system);
}

// ---------------------------------------------------------------------------
// 附近站點（公車站位／捷運站／台鐵站）
// ---------------------------------------------------------------------------

export interface NearbyTransitStop {
  /** 全域唯一鍵（mode + TDX UID），供 React key 與選取狀態使用 */
  id: string;
  mode: TransitMode;
  name: string;
  lat: number;
  lon: number;
  distanceMeters: number;
  /** 公車：所屬縣市代碼（查即時到站需要） */
  city?: TdxCityCode;
  /** 公車：站位底下各路線站牌 UID（查即時到站用） */
  busStopUids?: string[];
  /** 公車：停靠路線名稱（已去重） */
  routeNames?: string[];
  /** 公車：站位方位（去程／返程等，TDX Bearing） */
  bearing?: string;
  /** 捷運：系統代碼與站碼 */
  metroSystem?: MetroSystemCode;
  /** 捷運／台鐵：站碼（查即時看板／時刻表需要） */
  stationId?: string;
  /** 顯示用系統名稱，如「臺北捷運」「臺鐵」 */
  systemLabel: string;
  address?: string;
}

export interface NearbyTransitOptions {
  /** 搜尋半徑（公尺）。公車受 TDX $spatialFilter 上限 1000；捷運／台鐵以此過濾，預設 1500 */
  radiusMeters?: number;
  /** 明確指定縣市（不指定則以座標近似判斷） */
  city?: TdxCityCode;
  includeBus?: boolean;
  includeMetro?: boolean;
  includeTra?: boolean;
  /** 最多回傳幾站（依距離排序後截斷），預設 12 */
  limit?: number;
}

// 站點清單屬靜態資料，記憶體快取 6 小時，避免每次開啟面板都重抓全線站點
const STATION_LIST_TTL_MS = 6 * 60 * 60 * 1000;
const stationListCache = new Map<string, { ts: number; data: JsonRecord[] }>();

async function fetchStationList(cacheKey: string, path: string, wrapperKey?: string): Promise<JsonRecord[]> {
  const cached = stationListCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < STATION_LIST_TTL_MS) return cached.data;
  const json = await tdxGet(path);
  const record = asRecord(json);
  const list = wrapperKey && record ? asArray(record[wrapperKey]) : asArray(json);
  stationListCache.set(cacheKey, { ts: Date.now(), data: list });
  return list;
}

async function fetchNearbyBusStops(
  coord: TransitCoordinate,
  city: TdxCityCode,
  radiusMeters: number
): Promise<NearbyTransitStop[]> {
  // GET /v2/Bus/Station/City/{City}?$spatialFilter=nearby(lat,lon,meters)
  const json = await tdxGet(`/v2/Bus/Station/City/${city}`, {
    nearby: { lat: coord.lat, lon: coord.lon, meters: radiusMeters },
  });
  const stops: NearbyTransitStop[] = [];
  for (const raw of asArray(json)) {
    const pos = positionOf(raw);
    const name = nameZh(raw.StationName);
    if (!pos || !name) continue;
    const routeNames: string[] = [];
    const busStopUids: string[] = [];
    for (const stop of asArray(raw.Stops)) {
      const routeName = nameZh(stop.RouteName);
      if (routeName && !routeNames.includes(routeName)) routeNames.push(routeName);
      const stopUid = strField(stop, 'StopUID');
      if (stopUid) busStopUids.push(stopUid);
    }
    stops.push({
      id: `bus:${strField(raw, 'StationUID') || `${pos.lat},${pos.lon}`}`,
      mode: 'bus',
      name,
      lat: pos.lat,
      lon: pos.lon,
      distanceMeters: distanceMeters(coord, pos),
      city,
      busStopUids,
      routeNames,
      bearing: strField(raw, 'Bearing') || undefined,
      systemLabel: '公車',
      address: strField(raw, 'StationAddress') || undefined,
    });
  }
  return stops;
}

async function fetchNearbyMetroStops(
  coord: TransitCoordinate,
  city: TdxCityCode,
  radiusMeters: number
): Promise<NearbyTransitStop[]> {
  const systems = METRO_SYSTEMS_BY_CITY[city] ?? [];
  const perSystem = await Promise.allSettled(
    systems.map(async (system) => {
      // GET /v2/Rail/Metro/Station/{RailSystem}
      const list = await fetchStationList(`metro:${system}`, `/v2/Rail/Metro/Station/${system}`);
      const stops: NearbyTransitStop[] = [];
      for (const raw of list) {
        const pos = positionOf(raw);
        const name = nameZh(raw.StationName);
        if (!pos || !name) continue;
        const dist = distanceMeters(coord, pos);
        if (dist > radiusMeters) continue;
        stops.push({
          id: `metro:${system}:${strField(raw, 'StationUID') || strField(raw, 'StationID')}`,
          mode: 'metro',
          name,
          lat: pos.lat,
          lon: pos.lon,
          distanceMeters: dist,
          metroSystem: system,
          stationId: strField(raw, 'StationID') || undefined,
          systemLabel: METRO_SYSTEM_LABELS[system],
          address: strField(raw, 'StationAddress') || undefined,
        });
      }
      return stops;
    })
  );
  // 單一系統失敗不拖垮整體（例如某輕軌資料暫時異常）
  return perSystem.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
}

async function fetchNearbyTraStops(
  coord: TransitCoordinate,
  radiusMeters: number
): Promise<NearbyTransitStop[]> {
  // GET /v3/Rail/TRA/Station → { Stations: [...] }
  const list = await fetchStationList('tra:stations', '/v3/Rail/TRA/Station', 'Stations');
  const stops: NearbyTransitStop[] = [];
  for (const raw of list) {
    const pos = positionOf(raw);
    const name = nameZh(raw.StationName);
    if (!pos || !name) continue;
    const dist = distanceMeters(coord, pos);
    if (dist > radiusMeters) continue;
    stops.push({
      id: `tra:${strField(raw, 'StationUID') || strField(raw, 'StationID')}`,
      mode: 'tra',
      name,
      lat: pos.lat,
      lon: pos.lon,
      distanceMeters: dist,
      stationId: strField(raw, 'StationID') || undefined,
      systemLabel: '臺鐵',
      address: strField(raw, 'StationAddress') || undefined,
    });
  }
  return stops;
}

/**
 * 查詢座標附近的大眾運輸站點（公車站位＋捷運站＋台鐵站），依距離排序。
 * 任一運具查詢失敗時回傳其餘運具結果；全部失敗才回 error。
 */
export async function fetchNearbyTransitStops(
  coord: TransitCoordinate,
  options: NearbyTransitOptions = {}
): Promise<TransitResult<NearbyTransitStop[]>> {
  return runQuery(async () => {
    const radius = options.radiusMeters ?? 1500;
    const city = options.city ?? resolveTdxCity(coord).code;
    const tasks: Promise<NearbyTransitStop[]>[] = [];
    if (options.includeBus !== false) tasks.push(fetchNearbyBusStops(coord, city, radius));
    if (options.includeMetro !== false) tasks.push(fetchNearbyMetroStops(coord, city, radius));
    if (options.includeTra !== false) tasks.push(fetchNearbyTraStops(coord, radius));

    const settled = await Promise.allSettled(tasks);
    const fulfilled = settled.filter(
      (r): r is PromiseFulfilledResult<NearbyTransitStop[]> => r.status === 'fulfilled'
    );
    if (fulfilled.length === 0 && settled.length > 0) {
      const firstError = settled.find(
        (r): r is PromiseRejectedResult => r.status === 'rejected'
      );
      throw firstError?.reason ?? new Error('附近站點查詢失敗');
    }
    const merged = fulfilled.flatMap((r) => r.value);
    // 同名同運具的站點（公車對向站位、捷運轉乘站多系統）保留最近一筆；
    // 公車對向站位路線不同，故公車以 id 去重、軌道以名稱＋運具去重。
    const seen = new Set<string>();
    const deduped = merged
      .sort((a, b) => a.distanceMeters - b.distanceMeters)
      .filter((stop) => {
        const key = stop.mode === 'bus' ? stop.id : `${stop.mode}:${stop.name}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    return deduped.slice(0, options.limit ?? 12);
  });
}

// ---------------------------------------------------------------------------
// 公車即時到站
// ---------------------------------------------------------------------------

export interface BusArrival {
  routeName: string;
  /** 0 去程、1 返程、2 迴圈、255 未知 */
  direction: number;
  stopName: string;
  /** 預估到站秒數；null 表示無預估（尚未發車／末班已過等） */
  estimateSeconds: number | null;
  /** 0 正常、1 尚未發車、2 交管不停靠、3 末班車已過、4 今日未營運 */
  stopStatus: number;
  statusLabel: string;
  plateNumb?: string;
  isLastBus?: boolean;
}

const BUS_STOP_STATUS_LABELS: Record<number, string> = {
  0: '正常',
  1: '尚未發車',
  2: '交管不停靠',
  3: '末班車已過',
  4: '今日未營運',
};

export function formatBusEstimate(arrival: Pick<BusArrival, 'estimateSeconds' | 'stopStatus' | 'statusLabel'>): string {
  if (arrival.stopStatus !== 0) return arrival.statusLabel;
  if (arrival.estimateSeconds === null) return '暫無預估';
  if (arrival.estimateSeconds < 60) return '即將進站';
  return `約 ${Math.floor(arrival.estimateSeconds / 60)} 分鐘`;
}

function parseBusArrivals(json: unknown): BusArrival[] {
  const arrivals: BusArrival[] = [];
  for (const raw of asArray(json)) {
    const routeName = nameZh(raw.RouteName);
    if (!routeName) continue;
    const stopStatus = numField(raw, 'StopStatus') ?? 0;
    arrivals.push({
      routeName,
      direction: numField(raw, 'Direction') ?? 255,
      stopName: nameZh(raw.StopName),
      estimateSeconds: numField(raw, 'EstimateTime'),
      stopStatus,
      statusLabel: BUS_STOP_STATUS_LABELS[stopStatus] ?? '狀態未知',
      plateNumb: strField(raw, 'PlateNumb') || undefined,
      isLastBus: raw.IsLastBus === true,
    });
  }
  // 有預估時間者優先、時間短者在前；無預估者排後面
  return arrivals.sort((a, b) => {
    const ea = a.stopStatus === 0 && a.estimateSeconds !== null ? a.estimateSeconds : Infinity;
    const eb = b.stopStatus === 0 && b.estimateSeconds !== null ? b.estimateSeconds : Infinity;
    return ea - eb;
  });
}

/**
 * 查詢某公車站位所有路線的即時到站。
 * GET /v2/Bus/EstimatedTimeOfArrival/City/{City}?$filter=StopUID eq '...' or ...
 * stopUids 來自 NearbyTransitStop.busStopUids。
 */
export async function fetchBusStationArrivals(
  city: TdxCityCode,
  stopUids: string[]
): Promise<TransitResult<BusArrival[]>> {
  return runQuery(async () => {
    const uids = stopUids.filter(Boolean).slice(0, 40);
    if (uids.length === 0) return [];
    const filter = uids.map((uid) => `StopUID eq '${uid.replace(/'/g, "''")}'`).join(' or ');
    const json = await tdxGet(`/v2/Bus/EstimatedTimeOfArrival/City/${city}`, { filter });
    return parseBusArrivals(json);
  });
}

/**
 * 查詢單一路線全線各站即時到站（可再以 stopNameKeyword 篩站名）。
 * GET /v2/Bus/EstimatedTimeOfArrival/City/{City}/{RouteName}
 * 注意 TDX 路徑的路線名為前綴比對（307 會含 307西藏三民），故加 $filter 精確比對。
 */
export async function fetchBusRouteArrivals(
  city: TdxCityCode,
  routeName: string,
  stopNameKeyword?: string
): Promise<TransitResult<BusArrival[]>> {
  return runQuery(async () => {
    const name = routeName.trim();
    if (!name) return [];
    const json = await tdxGet(
      `/v2/Bus/EstimatedTimeOfArrival/City/${city}/${encodeURIComponent(name)}`,
      { filter: `RouteName/Zh_tw eq '${name.replace(/'/g, "''")}'` }
    );
    const arrivals = parseBusArrivals(json);
    if (!stopNameKeyword?.trim()) return arrivals;
    const keyword = stopNameKeyword.trim();
    return arrivals.filter((a) => a.stopName.includes(keyword));
  });
}

// ---------------------------------------------------------------------------
// 捷運即時看板與路線
// ---------------------------------------------------------------------------

export interface MetroArrival {
  lineId: string;
  lineName: string;
  stationId: string;
  stationName: string;
  destinationName: string;
  tripHeadSign: string;
  /** 預估到站分鐘數（捷運單位為分鐘，公車為秒，勿混用） */
  estimateMinutes: number | null;
}

export function formatMetroEstimate(arrival: Pick<MetroArrival, 'estimateMinutes'>): string {
  if (arrival.estimateMinutes === null) return '暫無預估';
  if (arrival.estimateMinutes <= 0) return '即將進站';
  return `約 ${arrival.estimateMinutes} 分鐘`;
}

/**
 * 捷運站即時到站看板。
 * GET /v2/Rail/Metro/LiveBoard/{RailSystem}?$filter=StationID eq '...'
 * 僅 TRTC／KRTC／TYMC／KLRT 支援；臺北捷運只列「即將進站」列車，
 * 查無資料是正常現象（不代表沒車），UI 應提示改查班距／首末班。
 */
export async function fetchMetroLiveBoard(
  system: MetroSystemCode,
  stationId: string
): Promise<TransitResult<MetroArrival[]>> {
  return runQuery(async () => {
    if (!metroSupportsLiveBoard(system)) {
      throw new TransitRequestError(
        'invalid_response',
        `${METRO_SYSTEM_LABELS[system]}未提供即時到站看板，請參考站內班距資訊`
      );
    }
    const json = await tdxGet(`/v2/Rail/Metro/LiveBoard/${system}`, {
      filter: `StationID eq '${stationId.replace(/'/g, "''")}'`,
    });
    const arrivals: MetroArrival[] = [];
    for (const raw of asArray(json)) {
      arrivals.push({
        lineId: strField(raw, 'LineID'),
        lineName: nameZh(raw.LineName),
        stationId: strField(raw, 'StationID'),
        stationName: nameZh(raw.StationName),
        destinationName: nameZh(raw.DestinationStationName),
        tripHeadSign: strField(raw, 'TripHeadSign'),
        estimateMinutes: numField(raw, 'EstimateTime'),
      });
    }
    return arrivals.sort(
      (a, b) => (a.estimateMinutes ?? Infinity) - (b.estimateMinutes ?? Infinity)
    );
  });
}

export interface MetroLine {
  lineId: string;
  lineName: string;
  lineColor?: string;
}

/** 捷運路線清單：GET /v2/Rail/Metro/Line/{RailSystem} */
export async function fetchMetroLines(
  system: MetroSystemCode
): Promise<TransitResult<MetroLine[]>> {
  return runQuery(async () => {
    const list = await fetchStationList(`metro-lines:${system}`, `/v2/Rail/Metro/Line/${system}`);
    return list
      .map((raw) => ({
        lineId: strField(raw, 'LineID'),
        lineName: nameZh(raw.LineName),
        lineColor: strField(raw, 'LineColor') || undefined,
      }))
      .filter((line) => line.lineId || line.lineName);
  });
}

// ---------------------------------------------------------------------------
// 台鐵即時看板與時刻表
// ---------------------------------------------------------------------------

export interface TraLiveTrain {
  trainNo: string;
  trainTypeName: string;
  /** 0 順行、1 逆行 */
  direction: number | null;
  destinationName: string;
  /** 表定到站時間 HH:mm:ss */
  scheduleArrivalTime: string;
  scheduleDepartureTime: string;
  /** 誤點分鐘數（0 為準點） */
  delayMinutes: number | null;
  platform?: string;
}

/**
 * 台鐵車站即時到離站看板。
 * GET /v3/Rail/TRA/StationLiveBoard/{StationID} → { StationLiveBoards: [...] }
 */
export async function fetchTraStationLiveBoard(
  stationId: string
): Promise<TransitResult<TraLiveTrain[]>> {
  return runQuery(async () => {
    const json = await tdxGet(`/v3/Rail/TRA/StationLiveBoard/${encodeURIComponent(stationId)}`);
    const record = asRecord(json);
    const list = record ? asArray(record.StationLiveBoards) : asArray(json);
    const trains: TraLiveTrain[] = [];
    for (const raw of list) {
      const trainNo = strField(raw, 'TrainNo');
      if (!trainNo) continue;
      trains.push({
        trainNo,
        trainTypeName: nameZh(raw.TrainTypeName),
        direction: numField(raw, 'Direction'),
        destinationName: nameZh(raw.EndingStationName),
        scheduleArrivalTime: strField(raw, 'ScheduleArrivalTime'),
        scheduleDepartureTime: strField(raw, 'ScheduleDepartureTime'),
        delayMinutes: numField(raw, 'DelayTime'),
        platform: strField(raw, 'Platform') || undefined,
      });
    }
    return trains.sort((a, b) =>
      (a.scheduleDepartureTime || a.scheduleArrivalTime).localeCompare(
        b.scheduleDepartureTime || b.scheduleArrivalTime
      )
    );
  });
}

export interface TraTrain {
  trainNo: string;
  trainTypeName: string;
  startingStationName: string;
  endingStationName: string;
  /** 起站發車時間 HH:mm:ss（營運日時間，凌晨車次可能為 24:xx 以後） */
  departureTime: string;
  /** 迄站到站時間 HH:mm:ss */
  arrivalTime: string;
}

/** 台灣時區今天日期 YYYY-MM-DD（TDX 時刻表以營運日計） */
export function taipeiToday(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  return parts; // en-CA 格式即 YYYY-MM-DD
}

/**
 * 台鐵起訖站每日時刻表。
 * GET /v3/Rail/TRA/DailyTrainTimetable/OD/{OriginStationID}/to/{DestinationStationID}/{TrainDate}
 * → { TrainTimetables: [{ TrainInfo, StopTimes }] }
 * date 格式 YYYY-MM-DD，預設台北今天；TDX 約提供未來兩個月。
 */
export async function fetchTraTimetableBetween(
  originStationId: string,
  destinationStationId: string,
  date: string = taipeiToday()
): Promise<TransitResult<TraTrain[]>> {
  return runQuery(async () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      throw new TransitRequestError('invalid_response', '日期格式須為 YYYY-MM-DD');
    }
    const path =
      `/v3/Rail/TRA/DailyTrainTimetable/OD/${encodeURIComponent(originStationId)}` +
      `/to/${encodeURIComponent(destinationStationId)}/${date}`;
    const json = await tdxGet(path);
    const record = asRecord(json);
    const list = record ? asArray(record.TrainTimetables) : asArray(json);
    const trains: TraTrain[] = [];
    for (const raw of list) {
      const info = asRecord(raw.TrainInfo) ?? raw;
      const stopTimes = asArray(raw.StopTimes);
      const first = stopTimes[0];
      const last = stopTimes[stopTimes.length - 1];
      const trainNo = strField(info, 'TrainNo');
      if (!trainNo || !first || !last) continue;
      trains.push({
        trainNo,
        trainTypeName: nameZh(info.TrainTypeName),
        startingStationName: nameZh(info.StartingStationName),
        endingStationName: nameZh(info.EndingStationName),
        departureTime: strField(first, 'DepartureTime') || strField(first, 'ArrivalTime'),
        arrivalTime: strField(last, 'ArrivalTime') || strField(last, 'DepartureTime'),
      });
    }
    return trains.sort((a, b) => a.departureTime.localeCompare(b.departureTime));
  });
}

/** 全部台鐵車站（靜態清單，快取 6 小時），供站名搜尋／起訖站選擇使用 */
export async function fetchTraStations(): Promise<
  TransitResult<Array<{ stationId: string; name: string; lat: number; lon: number }>>
> {
  return runQuery(async () => {
    const list = await fetchStationList('tra:stations', '/v3/Rail/TRA/Station', 'Stations');
    const stations: Array<{ stationId: string; name: string; lat: number; lon: number }> = [];
    for (const raw of list) {
      const pos = positionOf(raw);
      const name = nameZh(raw.StationName);
      const stationId = strField(raw, 'StationID');
      if (!pos || !name || !stationId) continue;
      stations.push({ stationId, name, lat: pos.lat, lon: pos.lon });
    }
    return stations;
  });
}
