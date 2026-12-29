import type { SearchPlace } from './types';

/**
 * POI 營業狀態判斷（詳情底部卡用）。
 *
 * 資料現實：後端 SearchPlace 只有 openingHours 自由文字與 businessStatus，
 * 沒有結構化的每週營業時間。因此只在「能可靠解析」時給出營業中／休息中：
 * - businessStatus === 'closed_permanently' → 已結束營業（後端核實資料）
 * - openingHours 含「24小時／24 小時營業」→ 24 小時營業
 * - openingHours 是單純的「HH:MM–HH:MM」區間（可含跨夜，如 17:00–02:00）→ 依目前時間判斷
 * - 其他格式（多時段、每週不同、公休日文字等）→ 回傳 unknown，UI 只顯示原文，不猜。
 * 評分／照片目前無資料源，刻意不在此造假（見 docs/高德對照與升級報告.md）。
 */

export type PlaceOpenState = 'open' | 'closed' | 'closed_permanently' | 'unknown';

export interface PlaceOpenStatus {
  state: PlaceOpenState;
  /** 顯示用短標籤，如「營業中」「休息中」「24 小時營業」「已結束營業」；unknown 時為 null */
  label: string | null;
}

const TIME_RANGE_RE = /(\d{1,2}):(\d{2})\s*[-–—~～至]\s*(\d{1,2}):(\d{2})/g;

export function getPlaceOpenStatus(
  place: Pick<SearchPlace, 'openingHours' | 'businessStatus'>,
  now: Date = new Date()
): PlaceOpenStatus {
  if (place.businessStatus === 'closed_permanently') {
    return { state: 'closed_permanently', label: '已結束營業' };
  }
  const hours = (place.openingHours || '').trim();
  if (!hours) return { state: 'unknown', label: null };
  if (/24\s*小時/.test(hours)) {
    return { state: 'open', label: '24 小時營業' };
  }
  if (/公休|休息日|今日休息/.test(hours) && !/\d{1,2}:\d{2}/.test(hours)) {
    return { state: 'unknown', label: null };
  }

  const ranges = Array.from(hours.matchAll(TIME_RANGE_RE));
  // 多個時段或含星期資訊時不猜（可能是每週不同時間，單看今天會誤判）
  if (ranges.length !== 1 || /週|星期|禮拜/.test(hours)) {
    return { state: 'unknown', label: null };
  }
  const [, sh, sm, eh, em] = ranges[0];
  const startMin = Number(sh) * 60 + Number(sm);
  let endMin = Number(eh) * 60 + Number(em);
  if (startMin >= 24 * 60 || endMin > 24 * 60) return { state: 'unknown', label: null };
  const nowMin = now.getHours() * 60 + now.getMinutes();
  // 跨夜營業（如 17:00–02:00）：結束時間視為隔日
  if (endMin <= startMin) endMin += 24 * 60;
  const isOpen =
    endMin > 24 * 60
      ? nowMin >= startMin || nowMin < endMin - 24 * 60
      : nowMin >= startMin && nowMin < endMin;
  return isOpen
    ? { state: 'open', label: '營業中' }
    : { state: 'closed', label: '休息中' };
}
