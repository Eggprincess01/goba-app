/**
 * 導航狀態機（純邏輯，無 React / 無副作用）
 *
 * 取代散落在 useNavigationState 的 setPhase 直接跳轉：呼叫端改送「事件」，
 * 由 transition() 依合法轉換表決定下一個狀態；非法轉換回傳原狀態（不 throw），
 * 避免競態（例如過期路線結果、重複點擊）把畫面打進不存在的狀態組合。
 *
 * 狀態圖（事件 → 目標狀態）：
 *
 *   idle ──OPEN_SEARCH──▶ searching ──CLOSE_SEARCH──▶ idle
 *    │                       │
 *    │ ROUTE_REQUESTED       │ ROUTE_REQUESTED
 *    ▼                       ▼
 *   routing ──ROUTE_READY──▶ preview ──START_NAVIGATION──▶ navigating
 *    │  │                      │  │                            │  │  │
 *    │  │ ROUTE_FAILED         │  ├─OPEN_SEARCH─▶ searching    │  │  └─ARRIVED─▶ arrived
 *    │  ▼                      │  └─ROUTE_REQUESTED─▶ routing  │  ├─PAUSE─▶ paused ─RESUME─▶ navigating
 *    │  idle                   └─END_NAVIGATION─▶ idle         │  └─OFF_ROUTE─▶ rerouting
 *    │                                                         │                  │  │
 *    └─START_NAVIGATION / REROUTE_READY─▶ navigating           │     REROUTE_READY┘  │ ROUTE_FAILED
 *         （keepNavigating 重算完成，直接續航）                  │     （回到 navigating）▼
 *                                                              │              navigating（保留舊路線）
 *   arrived ──OPEN_SEARCH──▶ searching
 *   arrived ──END_NAVIGATION / RESET──▶ idle
 *
 *   END_NAVIGATION / RESET：任何狀態 → idle（結束導航／重置）
 *   FORCE：任意跳轉，僅供相容舊 setPhase 呼叫點（例如 stopNavigation 回到
 *          preview 保留路線預覽），新程式碼應優先使用語意事件。
 *
 * 與舊 NavigationPhase 的對應（phaseToMachineState / machineStateToPhase）：
 *   preview   ↔ route_preview
 *   rerouting ↔ off_route_recalculating
 *   其餘同名：idle / searching / routing / navigating / paused / arrived
 */

import type { NavigationPhase } from './types';

export type NavMachineState =
  | 'idle'
  | 'searching'
  | 'routing'
  | 'preview'
  | 'navigating'
  | 'rerouting'
  | 'paused'
  | 'arrived';

export type NavMachineEvent =
  | { type: 'OPEN_SEARCH' }
  | { type: 'CLOSE_SEARCH' }
  | { type: 'ROUTE_REQUESTED' }
  | { type: 'ROUTE_READY' }
  | { type: 'ROUTE_FAILED' }
  | { type: 'START_NAVIGATION' }
  | { type: 'OFF_ROUTE' }
  | { type: 'REROUTE_READY' }
  | { type: 'PAUSE' }
  | { type: 'RESUME' }
  | { type: 'ARRIVED' }
  | { type: 'END_NAVIGATION' }
  | { type: 'RESET' }
  | { type: 'FORCE'; state: NavMachineState };

type NavMachineEventType = NavMachineEvent['type'];

/**
 * 合法轉換表：TRANSITIONS[目前狀態][事件] = 目標狀態。
 * 未列出的組合即非法轉換，transition() 回傳原狀態。
 * FORCE 不在此表（任意跳轉，於 transition() 內先行處理）。
 */
const TRANSITIONS: Record<
  NavMachineState,
  Partial<Record<Exclude<NavMachineEventType, 'FORCE'>, NavMachineState>>
> = {
  idle: {
    OPEN_SEARCH: 'searching',
    ROUTE_REQUESTED: 'routing',
    END_NAVIGATION: 'idle',
    RESET: 'idle',
  },
  searching: {
    CLOSE_SEARCH: 'idle',
    ROUTE_REQUESTED: 'routing',
    END_NAVIGATION: 'idle',
    RESET: 'idle',
  },
  routing: {
    ROUTE_READY: 'preview',
    // keepNavigating 重算：路線一好直接續航，不經 preview。
    // 呼叫端送 START_NAVIGATION 或 REROUTE_READY 皆可。
    START_NAVIGATION: 'navigating',
    REROUTE_READY: 'navigating',
    ROUTE_FAILED: 'idle',
    END_NAVIGATION: 'idle',
    RESET: 'idle',
  },
  preview: {
    START_NAVIGATION: 'navigating',
    OPEN_SEARCH: 'searching',
    // 換車種／避開收費等選項變更，重新規劃路線
    ROUTE_REQUESTED: 'routing',
    END_NAVIGATION: 'idle',
    RESET: 'idle',
  },
  navigating: {
    OFF_ROUTE: 'rerouting',
    PAUSE: 'paused',
    ARRIVED: 'arrived',
    END_NAVIGATION: 'idle',
    RESET: 'idle',
  },
  rerouting: {
    REROUTE_READY: 'navigating',
    ROUTE_READY: 'navigating',
    // 偏航重算失敗（例如離線）：保留原路線回到 navigating，
    // 與 useNavigationState keepNavigating 失敗時 setPhase('navigating') 一致；
    // 真要放棄導航請送 END_NAVIGATION。
    ROUTE_FAILED: 'navigating',
    END_NAVIGATION: 'idle',
    RESET: 'idle',
  },
  paused: {
    RESUME: 'navigating',
    START_NAVIGATION: 'navigating',
    END_NAVIGATION: 'idle',
    RESET: 'idle',
  },
  arrived: {
    OPEN_SEARCH: 'searching',
    END_NAVIGATION: 'idle',
    RESET: 'idle',
  },
};

const ALL_STATES: readonly NavMachineState[] = [
  'idle',
  'searching',
  'routing',
  'preview',
  'navigating',
  'rerouting',
  'paused',
  'arrived',
];

/**
 * 依事件推進狀態。非法轉換（含未知狀態／未知事件的防禦性檢查）回傳原狀態，不 throw。
 * FORCE 任意跳轉至 event.state（相容舊 setPhase 呼叫點）。
 */
export function transition(
  state: NavMachineState,
  event: NavMachineEvent,
): NavMachineState {
  if (!event || typeof event.type !== 'string') return state;
  if (event.type === 'FORCE') {
    // 型別上 state 必為合法值；runtime 仍防禦 cast 進來的未知字串。
    return ALL_STATES.includes(event.state) ? event.state : state;
  }
  const table = TRANSITIONS[state];
  if (!table) return state;
  return table[event.type] ?? state;
}

/** 舊 NavigationPhase → 狀態機狀態。 */
export function phaseToMachineState(phase: NavigationPhase): NavMachineState {
  switch (phase) {
    case 'route_preview':
      return 'preview';
    case 'off_route_recalculating':
      return 'rerouting';
    case 'idle':
    case 'searching':
    case 'routing':
    case 'navigating':
    case 'paused':
    case 'arrived':
      return phase;
    default:
      // 型別上不會發生；防禦未知字串 cast。
      return 'idle';
  }
}

/** 狀態機狀態 → 舊 NavigationPhase。 */
export function machineStateToPhase(state: NavMachineState): NavigationPhase {
  switch (state) {
    case 'preview':
      return 'route_preview';
    case 'rerouting':
      return 'off_route_recalculating';
    case 'idle':
    case 'searching':
    case 'routing':
    case 'navigating':
    case 'paused':
    case 'arrived':
      return state;
    default:
      return 'idle';
  }
}

/** 正在導航中（含偏航重算）：HUD、語音、背景定位等應保持運作的狀態。 */
export function isActiveNavigation(state: NavMachineState): boolean {
  return state === 'navigating' || state === 'rerouting';
}

/**
 * 路線預覽相關狀態：preview 本身，以及 routing（路線規劃中、即將進入預覽，
 * 與 NavigationScreen 把 routing 歸入 route_preview UI 的既有判斷一致）。
 */
export function isPreviewLike(state: NavMachineState): boolean {
  return state === 'preview' || state === 'routing';
}

/** 是否可按下「開始導航」：路線已就緒的 preview 才可以。 */
export function canStartNavigation(state: NavMachineState): boolean {
  return state === 'preview';
}

/** 手邊已有路線脈絡（預覽／導航／暫停／抵達），結束時可選擇保留路線回到 preview。 */
export function hasRouteContext(state: NavMachineState): boolean {
  return (
    state === 'preview' ||
    state === 'navigating' ||
    state === 'rerouting' ||
    state === 'paused' ||
    state === 'arrived'
  );
}
