import {
  LaneDirection,
  LaneGuidanceSource,
  ManeuverLane,
  RouteManeuver,
} from './types';
import { computeSpeedAdaptiveThresholds } from './navEngine';

/**
 * 車道引導資料層（誠實原則）：
 * - 後端若透傳 Valhalla maneuver.lanes 或 OSM turn:lanes，解析成真實車道方向；
 * - 只有 lane_count 時，車道數是真的、但每條車道方向未知，建議位置依 maneuver 推導並標示；
 * - 完全沒有車道資料時，只給「靠左/靠右」文字提示（依 maneuver 類型推導），
 *   絕不虛構車道數或車道方向。這不是高德的真車道級圖資。
 */

const KNOWN_DIRECTIONS: ReadonlySet<string> = new Set([
  'uturn',
  'sharp_left',
  'left',
  'slight_left',
  'through',
  'slight_right',
  'right',
  'sharp_right',
  'merge_to_left',
  'merge_to_right',
  'none',
]);

function normalizeDirectionToken(token: string): LaneDirection | null {
  const t = token.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (!t) return null;
  if (KNOWN_DIRECTIONS.has(t)) return t as LaneDirection;
  // OSM / Valhalla 別名
  if (t === 'straight' || t === 'forward') return 'through';
  if (t === 'reverse') return 'uturn';
  return null;
}

function parseDirectionList(raw: unknown): LaneDirection[] {
  const tokens: string[] = [];
  if (typeof raw === 'string') {
    // Valhalla: "left" / "through|right"；OSM 單車道: "left;through"
    tokens.push(...raw.split(/[|;,]/));
  } else if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string') tokens.push(...item.split(/[|;,]/));
    }
  }
  const dirs: LaneDirection[] = [];
  for (const token of tokens) {
    const d = normalizeDirectionToken(token);
    if (d && !dirs.includes(d)) dirs.push(d);
  }
  return dirs;
}

/** 解析 OSM turn:lanes 字串，例如 "left|through;right|right"（| 分車道、; 分同車道多方向） */
export function parseTurnLanesString(raw: unknown): ManeuverLane[] | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const lanes = raw
    .split('|')
    .map((part) => ({ directions: parseDirectionList(part) }))
    .filter((lane) => lane.directions.length > 0);
  return lanes.length >= 2 ? lanes : null;
}

/**
 * 從後端 maneuver 原始物件解析車道資料（防禦性支援多種格式）：
 * 1. m.lanes: Valhalla 格式 [{ directions: "left"|["left"], active, valid }]
 * 2. m.turn_lanes / m.turnLanes / m['turn:lanes']: OSM turn:lanes 字串
 * 回傳 null 代表後端沒有給車道資料（目前 mmlovenn.com 後端僅確認有 lane_count）。
 */
export function parseRawManeuverLanes(raw: any): {
  lanes: ManeuverLane[];
  source: LaneGuidanceSource;
} | null {
  if (!raw || typeof raw !== 'object') return null;

  if (Array.isArray(raw.lanes) && raw.lanes.length >= 2) {
    const lanes: ManeuverLane[] = [];
    for (const item of raw.lanes) {
      if (!item || typeof item !== 'object') continue;
      const directions = parseDirectionList(item.directions ?? item.direction ?? item.turn);
      if (directions.length === 0) continue;
      lanes.push({
        directions,
        active: typeof item.active === 'boolean' ? item.active : undefined,
        valid: typeof item.valid === 'boolean' ? item.valid : undefined,
      });
    }
    if (lanes.length >= 2) return { lanes: lanes.slice(0, 8), source: 'valhalla_lanes' };
  }

  const turnLanes =
    parseTurnLanesString(raw.turn_lanes) ??
    parseTurnLanesString(raw.turnLanes) ??
    parseTurnLanesString(raw['turn:lanes']);
  if (turnLanes) return { lanes: turnLanes.slice(0, 8), source: 'turn_lanes' };

  return null;
}

export type KeepSide = 'left' | 'right' | 'through' | null;

/** 依 Valhalla maneuver.type 推導行駛側（與 valhalla.ts getManeuverArrowKind 對齊，避免循環 import 故在此重列） */
export function maneuverKeepSide(type: number): KeepSide {
  switch (type) {
    case 9: // slight right
    case 10: // right
    case 11: // sharp right
    case 18: // ramp right
    case 20: // exit right
    case 23: // stay right
      return 'right';
    case 14: // sharp left
    case 15: // left
    case 16: // slight left
    case 19: // ramp left
    case 21: // exit left
    case 24: // stay left
      return 'left';
    case 8: // continue
    case 17: // ramp straight
    case 22: // stay straight
    case 25: // merge
      return 'through';
    default:
      return null;
  }
}

function isForkOrRampType(type: number): boolean {
  return [9, 16, 17, 18, 19, 20, 21, 23, 24].includes(type);
}

function isTurnType(type: number): boolean {
  return [10, 11, 12, 13, 14, 15].includes(type);
}

/** 此 maneuver 需要的車道方向（用來從 turn:lanes 判斷建議車道） */
function requiredDirections(type: number): LaneDirection[] {
  switch (type) {
    case 12:
    case 13:
      return ['uturn', 'left'];
    case 14:
      return ['sharp_left', 'left'];
    case 15:
      return ['left', 'sharp_left', 'slight_left'];
    case 16:
    case 19:
    case 21:
    case 24:
      return ['slight_left', 'left', 'through'];
    case 11:
      return ['sharp_right', 'right'];
    case 10:
      return ['right', 'sharp_right', 'slight_right'];
    case 9:
    case 18:
    case 20:
    case 23:
      return ['slight_right', 'right', 'through'];
    default:
      return ['through'];
  }
}

export interface LaneGuidanceModel {
  source: LaneGuidanceSource;
  /** 車道列（derived_hint 時為空陣列，只顯示文字提示） */
  lanes: ManeuverLane[];
  /** 建議車道索引（高亮）；可能為空（資料不足以判斷時不亂猜） */
  recommendedIndexes: number[];
  /** 靠左/靠右/直行提示文字 */
  hintText: string;
  /** 是否為複雜路口（顯示路口車道示意圖而非單純車道列） */
  isComplex: boolean;
}

function hintTextFor(maneuver: RouteManeuver, side: KeepSide): string {
  const type = maneuver.type;
  if (type === 20 || type === 18) return '靠右駛出匝道';
  if (type === 21 || type === 19) return '靠左駛入匝道';
  if (type === 12 || type === 13) return '靠左迴轉';
  if (side === 'left') return isTurnType(type) ? '靠左行駛準備左轉' : '靠左行駛';
  if (side === 'right') return isTurnType(type) ? '靠右行駛準備右轉' : '靠右行駛';
  return '保持直行';
}

/**
 * 由 maneuver 組出車道引導模型。沒有任何可用資料且不需靠邊提示時回傳 null（不顯示）。
 */
export function buildLaneGuidance(
  maneuver: RouteManeuver | null | undefined
): LaneGuidanceModel | null {
  if (!maneuver) return null;
  const side = maneuverKeepSide(maneuver.type);
  const hintText = hintTextFor(maneuver, side);
  const hasInterchangeSign = Boolean(maneuver.exitNumber || maneuver.signToward);

  // 1) 真實車道方向資料（Valhalla lanes / turn:lanes）
  if (Array.isArray(maneuver.lanes) && maneuver.lanes.length >= 2) {
    const lanes = maneuver.lanes.slice(0, 8);
    let recommended = lanes
      .map((lane, idx) => (lane.active === true && lane.valid !== false ? idx : -1))
      .filter((idx) => idx >= 0);
    if (recommended.length === 0) {
      const required = requiredDirections(maneuver.type);
      recommended = lanes
        .map((lane, idx) =>
          lane.valid !== false && lane.directions.some((d) => required.includes(d)) ? idx : -1
        )
        .filter((idx) => idx >= 0);
      // 直行時若全部車道都可直行，高亮全部沒有意義，改為不高亮
      if (recommended.length === lanes.length && side === 'through') recommended = [];
    }
    return {
      source: maneuver.laneGuidanceSource ?? 'valhalla_lanes',
      lanes,
      recommendedIndexes: recommended,
      hintText,
      isComplex:
        lanes.length >= 3 || hasInterchangeSign || isForkOrRampType(maneuver.type),
    };
  }

  // 2) 只有真實車道數：方向未知，建議位置依 maneuver 方向推導（UI 須標示推導）
  const laneCount =
    typeof maneuver.laneCount === 'number' && maneuver.laneCount >= 2
      ? Math.min(6, Math.floor(maneuver.laneCount))
      : null;
  if (laneCount) {
    const lanes: ManeuverLane[] = Array.from({ length: laneCount }, () => ({
      directions: [],
    }));
    let recommended: number[] = [];
    if (side === 'left' || maneuver.type === 12 || maneuver.type === 13) recommended = [0];
    else if (side === 'right') recommended = [laneCount - 1];
    return {
      source: 'lane_count',
      lanes,
      recommendedIndexes: recommended,
      hintText,
      isComplex:
        laneCount >= 3 || hasInterchangeSign || isForkOrRampType(maneuver.type),
    };
  }

  // 3) 完全沒有車道資料：只在需要靠邊/分岔時給文字提示，不畫假車道
  if (side === 'left' || side === 'right' || hasInterchangeSign) {
    return {
      source: 'derived_hint',
      lanes: [],
      recommendedIndexes: [],
      hintText,
      isComplex: hasInterchangeSign || isForkOrRampType(maneuver.type),
    };
  }
  return null;
}

/**
 * 車道引導顯示距離：沿用 navEngine 速度感知門檻。
 * 車道列在 approach 階段開始顯示；複雜路口示意圖提早到 advance 階段的一半，
 * 讓駕駛有時間換車道。太近（<15m，正在執行 maneuver）就收起避免干擾。
 */
export function shouldShowLaneGuidance(
  maneuver: RouteManeuver | null | undefined,
  distanceMeters: number,
  speedKmh: number
): { show: boolean; showDiagram: boolean } {
  if (!maneuver || !Number.isFinite(distanceMeters) || distanceMeters < 15) {
    return { show: false, showDiagram: false };
  }
  const model = buildLaneGuidance(maneuver);
  if (!model) return { show: false, showDiagram: false };

  const thresholds = computeSpeedAdaptiveThresholds(
    Math.max(0, speedKmh) / 3.6,
    maneuver.type
  );
  const barLead = Math.max(220, thresholds.approachLeadMeters);
  const diagramLead = Math.max(barLead, Math.round(thresholds.advanceLeadMeters * 0.6));

  const showDiagram = model.isComplex && distanceMeters <= diagramLead;
  const show = showDiagram || distanceMeters <= barLead;
  return { show, showDiagram };
}

export function laneSourceLabelZh(source: LaneGuidanceSource): string {
  switch (source) {
    case 'valhalla_lanes':
      return '車道資料：路線引擎';
    case 'turn_lanes':
      return '車道資料：OSM 標記';
    case 'lane_count':
      return '車道數為實際資料，建議位置為推導';
    case 'derived_hint':
      return '依路線方向推導，請依現場標誌行駛';
  }
}
