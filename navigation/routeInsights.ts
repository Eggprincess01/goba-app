import type { RouteManeuver } from './types';

/**
 * 路線方案的衍生資訊（高德式多方案比較用）：
 * - 紅綠燈數：直接用後端已回傳的 trafficSignalCount（方案卡顯示，見 NavigationScreen）。
 * - 過路費估計：由路線 maneuver 的路名辨識「收費國道」里程，再套台灣 ETC 小型車費率估算。
 *
 * 誠實原則：
 * - 台灣 ETC 只收國道 1、3、3 甲、5 號；橫向國道（2、4、6、8、10 號等）與省道快速公路不收費，
 *   因此只計入上述四條收費國道的里程，絕不把整條路線里程拿來乘費率。
 * - 路名辨識不到（例如 Apple 路線指示未寫路名、或整條路線沒有可辨識的國道段）時回傳 null，
 *   UI 就不顯示金額，不編造數字。
 * - 費率（小型車，交通部高速公路局「國道高速公路通行費徵收計畫」）：
 *   每日行駛 20 公里以內 0 元，超過 20 公里每公里 1.2 元，超過 200 公里每公里 0.9 元。
 *   連續假期單一費率、eTag 足額扣款折扣、當日已行駛里程都不在本估計內，UI 必須標示「估計」。
 *   查證來源：https://www.freeway.gov.tw/etc/publish.aspx?NID=1941&P=9102（2026-12-30 查證）
 */

export interface TollEstimate {
  /** 辨識到的收費國道里程（公里） */
  tolledFreewayKm: number;
  /** 估計通行費（新台幣，四捨五入至元；已扣每日 20 公里優惠里程） */
  estimatedTwd: number;
  /** 辨識到的收費國道編號標籤，如 ['國道1號'] */
  freewayLabels: string[];
}

const CHINESE_DIGITS: Record<string, string> = {
  一: '1',
  二: '2',
  三: '3',
  四: '4',
  五: '5',
  六: '6',
  七: '7',
  八: '8',
  九: '9',
  十: '10',
};

/** 收費國道編號（ETC 收費範圍：國道 1、3、3 甲、5） */
const TOLLED_FREEWAY_NUMBERS = new Set(['1', '3', '5']);

/** 無編號路名 → 收費國道對照（中山高=國1、福高=國3、蔣渭水=國5、台北聯絡道=國3甲） */
const NAMED_TOLLED_FREEWAYS: { pattern: RegExp; label: string }[] = [
  { pattern: /中山高速公路|汐止楊梅高架|汐五高架|五楊高架/, label: '國道1號' },
  { pattern: /福爾摩沙高速公路/, label: '國道3號' },
  { pattern: /蔣渭水高速公路|北宜高速公路/, label: '國道5號' },
  { pattern: /台北聯絡道|臺北聯絡道/, label: '國道3號甲線' },
];

const FREEWAY_NUMBER_RE =
  /國道\s*(\d{1,2}|[一二三四五六七八九十])\s*號?\s*(甲)?|國\s*(\d{1,2})\s*(甲)?\s*線/;

/**
 * 判斷一段路名／指示文字是否屬於收費國道，回傳標籤；不屬於或辨識不到回傳 null。
 * 注意：指示文字可能同時提到要離開的國道（例如「下國道1號交流道後右轉」），
 * 因此呼叫端應優先用 streetNames（該段實際行駛道路），指示文字只作備援。
 */
export function tolledFreewayLabelOf(text: string): string | null {
  const t = text.replace(/\s+/g, '');
  if (!t) return null;
  // 快速道路／快速公路不是收費國道（國道3號甲線屬快速公路範圍但有收費，另行處理）
  const match = t.match(FREEWAY_NUMBER_RE);
  if (match) {
    const rawNum = match[1] || match[3] || '';
    const num = CHINESE_DIGITS[rawNum] || rawNum;
    const isA = Boolean(match[2] || match[4]);
    if (num === '3' && isA) return '國道3號甲線';
    if (!isA && TOLLED_FREEWAY_NUMBERS.has(num)) return `國道${num}號`;
    // 橫向國道（2、4、6、8、10…）目前不收費
    return null;
  }
  for (const named of NAMED_TOLLED_FREEWAYS) {
    if (named.pattern.test(t)) return named.label;
  }
  return null;
}

/**
 * 由 maneuvers 估計過路費。只適用汽車（小型車費率）；機車／步行等不應呼叫。
 * 回傳 null 代表「辨識不到收費國道段」——可能是真的沒走國道，也可能是路名資料不足，
 * 兩者都不能假裝知道金額，UI 應不顯示。
 */
export function estimateTollFromManeuvers(
  maneuvers: RouteManeuver[] | null | undefined
): TollEstimate | null {
  if (!Array.isArray(maneuvers) || maneuvers.length === 0) return null;
  let tolledKm = 0;
  const labels = new Set<string>();

  for (const m of maneuvers) {
    const distKm = typeof m.distanceKm === 'number' ? m.distanceKm : 0;
    if (distKm <= 0) continue;
    // 優先以該段實際路名判斷；路名缺失時才看指示文字，且指示必須是「沿／走／上」國道
    // 這類行駛語意，避免把「下國道交流道」那段平面道路也算進收費里程。
    let label: string | null = null;
    for (const name of m.streetNames || []) {
      label = tolledFreewayLabelOf(name);
      if (label) break;
    }
    if (!label && m.instruction && /(沿|走|上|進入|行駛).{0,6}(國道|高速公路)/.test(m.instruction)) {
      label = tolledFreewayLabelOf(m.instruction);
    }
    if (label) {
      tolledKm += distKm;
      labels.add(label);
    }
  }

  if (tolledKm <= 0.05 || labels.size === 0) return null;

  // 小型車 ETC 費率：每日 20 公里優惠、20–200 公里 1.2 元/公里、超過 200 公里 0.9 元/公里
  const billableKm = Math.max(0, tolledKm - 20);
  const standardKm = Math.min(billableKm, 180);
  const longHaulKm = Math.max(0, billableKm - 180);
  const estimatedTwd = Math.round(standardKm * 1.2 + longHaulKm * 0.9);

  return {
    tolledFreewayKm: Math.round(tolledKm * 10) / 10,
    estimatedTwd,
    freewayLabels: Array.from(labels),
  };
}
