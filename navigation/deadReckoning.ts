import { useEffect, useRef, type RefObject } from 'react';

/**
 * 死算推估（dead reckoning）滑順核心：
 * GPS 約 500ms 一筆，直接 animateCamera 會頓挫；改由 rAF 每幀推估車標/相機位置，
 * GPS 到達時平滑校正、不跳變。
 *
 * 模型：內部維護 display pose（畫面上看到的位置）與 target（最後一筆 GPS）。
 * poseAt(now) 以 dt 推進 display：
 *   1. 沿目前航向以目前速度外推（dead reckoning 本體）；
 *   2. 再以指數平滑（時間常數約 350ms）趨近「外推到 now 的 target」，
 *      GPS 校正誤差因此平滑衰減、且穩態行駛零落後（推估正確時校正量為 0）。
 * 大跳變（>80m，如隧道出來重新定位）直接吸附，避免車標飛越地圖。
 *
 * 時間戳約定：sample.timestamp 與 poseAt(nowMs) 必須同一時鐘（epoch ms，
 * 如 expo-location 的 timestamp / Date.now()）。hook 內部以 Date.now() 呼叫 poseAt，
 * 不要傳 rAF 的 performance 時鐘。
 */

export interface MotionSample {
  lat: number;
  lon: number;
  /** 度，0=北、順時針；null/負值（如 expo-location 的 -1）表示未知，沿用上一航向 */
  headingDeg: number | null;
  /** m/s；null/負值表示未知，由相鄰樣本距離推估，推不出則沿用上一速度 */
  speedMps: number | null;
  /** epoch ms */
  timestamp: number;
}

export interface InterpolatedPose {
  lat: number;
  lon: number;
  /** 度，已正規化到 [0, 360) */
  headingDeg: number;
  speedMps: number;
}

/** 校正指數趨近的時間常數（ms）：誤差約 350ms 衰減到 37%、約 1s 衰減到 5% */
const CORRECTION_TAU_MS = 350;
/** 航向趨近的時間常數（ms）：比位置稍快，轉彎不拖泥帶水 */
const HEADING_TAU_MS = 250;
/** 超過此距離視為重新定位，直接吸附不平滑 */
const SNAP_DISTANCE_M = 80;
/** 樣本間隔超過此值視為重新取得定位，直接吸附 */
const REACQUIRE_GAP_MS = 10_000;
/** 低於此速度視為靜止，不外推（避免停車時 GPS 漂移讓車標爬行） */
const STATIONARY_SPEED_MPS = 0.5;
/** 最後一筆 GPS 後最多外推這麼久，之後凍結（隧道/訊號中斷不無限衝） */
const MAX_EXTRAPOLATION_MS = 2_500;
/** 速度合理上限（m/s，約 216 km/h），擋 GPS 雜訊推估出的異常速度 */
const MAX_SPEED_MPS = 60;
/** heading 未知時，用相鄰樣本位移推航向的最小距離（m） */
const HEADING_DERIVE_MIN_DISTANCE_M = 3;

const METERS_PER_DEGREE = (Math.PI / 180) * 6_371_000; // ≈111194.93
const DEG_TO_RAD = Math.PI / 180;

function normalizeDeg(deg: number): number {
  const d = deg % 360;
  return d < 0 ? d + 360 : d;
}

function normalizeLon(lon: number): number {
  const l = ((lon + 540) % 360) - 180;
  return l;
}

/**
 * 航向最短弧插值：359°→1° 走 +2° 穿過 0°，不會倒轉 358°。
 * t 夾在 [0, 1]；回傳正規化到 [0, 360)。
 */
export function shortestArcLerpDeg(from: number, to: number, t: number): number {
  const clampedT = Math.min(1, Math.max(0, t));
  const diff = ((to - from + 540) % 360) - 180; // [-180, 180)
  return normalizeDeg(from + diff * clampedT);
}

/**
 * 從 (lat, lon) 沿 headingDeg（0=北、順時針）移動 distanceM 公尺。
 * 經度以 cos(lat) 修正；小距離平面近似，導航尺度足夠精確。
 */
export function offsetLatLon(
  lat: number,
  lon: number,
  headingDeg: number,
  distanceM: number,
): { lat: number; lon: number } {
  const headingRad = headingDeg * DEG_TO_RAD;
  const dLat = (Math.cos(headingRad) * distanceM) / METERS_PER_DEGREE;
  // 極區 cos→0 會爆掉；導航不會到那裡，夾住避免除以零
  const cosLat = Math.cos(lat * DEG_TO_RAD);
  const safeCosLat = Math.abs(cosLat) < 0.01 ? (cosLat < 0 ? -0.01 : 0.01) : cosLat;
  const dLon = (Math.sin(headingRad) * distanceM) / (METERS_PER_DEGREE * safeCosLat);
  return { lat: lat + dLat, lon: normalizeLon(lon + dLon) };
}

/** 兩點距離（m），平面近似（cos(lat) 修正），小距離精確 */
function distanceMeters(
  a: { lat: number; lon: number },
  b: { lat: number; lon: number },
): number {
  const dy = (b.lat - a.lat) * METERS_PER_DEGREE;
  const dx =
    normalizeLon(b.lon - a.lon) *
    METERS_PER_DEGREE *
    Math.cos(((a.lat + b.lat) / 2) * DEG_TO_RAD);
  return Math.hypot(dx, dy);
}

/** 由 a 到 b 的方位角（度，0=北、順時針） */
function bearingDeg(
  a: { lat: number; lon: number },
  b: { lat: number; lon: number },
): number {
  const dy = (b.lat - a.lat) * METERS_PER_DEGREE;
  const dx =
    normalizeLon(b.lon - a.lon) *
    METERS_PER_DEGREE *
    Math.cos(((a.lat + b.lat) / 2) * DEG_TO_RAD);
  return normalizeDeg(Math.atan2(dx, dy) / DEG_TO_RAD);
}

interface ResolvedSample {
  lat: number;
  lon: number;
  headingDeg: number;
  speedMps: number;
  timestamp: number;
}

export class DeadReckoningEngine {
  /** 畫面上顯示的 pose（poseAt 推進它） */
  private display: InterpolatedPose | null = null;
  /** 最後一筆 GPS（heading/speed 已補齊） */
  private target: ResolvedSample | null = null;
  /** display 已推進到的時刻（ms），poseAt 以此算 dt */
  private lastAdvanceMs: number | null = null;

  reset(): void {
    this.display = null;
    this.target = null;
    this.lastAdvanceMs = null;
  }

  /**
   * 新 GPS 到達：先把 display 推估到樣本時刻（以目前推估位置為起點），
   * 再換 target；之後 poseAt 會以 τ≈350ms 指數趨近新 target，不跳變。
   * 與推估位置差 >80m（或間隔 >10s 重新定位）則直接吸附。
   * 比上一筆舊的樣本（亂序）忽略。
   */
  pushSample(sample: MotionSample): void {
    if (!Number.isFinite(sample.lat) || !Number.isFinite(sample.lon)) return;
    if (this.target && sample.timestamp < this.target.timestamp) return;

    const resolved = this.resolveSample(sample);

    if (!this.display || !this.target) {
      // 第一筆：直接吸附
      this.display = {
        lat: resolved.lat,
        lon: resolved.lon,
        headingDeg: resolved.headingDeg,
        speedMps: resolved.speedMps,
      };
      this.target = resolved;
      this.lastAdvanceMs = resolved.timestamp;
      return;
    }

    // 以目前推估位置（推進到樣本時刻）為校正起點
    this.advanceTo(resolved.timestamp);

    const gapMs = resolved.timestamp - this.target.timestamp;
    const jumpM = distanceMeters(this.display, resolved);
    this.target = resolved;

    if (jumpM > SNAP_DISTANCE_M || gapMs > REACQUIRE_GAP_MS) {
      this.display = {
        lat: resolved.lat,
        lon: resolved.lon,
        headingDeg: resolved.headingDeg,
        speedMps: resolved.speedMps,
      };
      this.lastAdvanceMs = resolved.timestamp;
    }
    // 否則 display 不動，靠 poseAt 的指數趨近平滑校正
  }

  /**
   * 取得 nowMs 的推估 pose；尚無 GPS 樣本時回傳 null。
   * 有副作用（推進內部 display），應以遞增的 nowMs 依序呼叫（rAF 每幀一次）；
   * 同一時刻重複呼叫回傳相同結果，時刻倒退則回傳目前 display 不倒帶。
   */
  poseAt(nowMs: number): InterpolatedPose | null {
    if (!this.display || !this.target) return null;
    this.advanceTo(nowMs);
    return { ...this.display };
  }

  /** 把 display 從 lastAdvanceMs 推進到 nowMs */
  private advanceTo(nowMs: number): void {
    if (!this.display || !this.target || this.lastAdvanceMs === null) return;
    const dtMs = nowMs - this.lastAdvanceMs;
    if (dtMs <= 0) return;
    this.lastAdvanceMs = nowMs;

    const target = this.target;
    const display = this.display;

    // 1) 沿航向外推：只外推「最後 GPS 後 2.5s 內」的那段 dt，之後凍結。
    //    外推用 target 的速度/航向（最新量測），靜止不外推。
    if (target.speedMps >= STATIONARY_SPEED_MPS) {
      const extrapolateUntilMs = target.timestamp + MAX_EXTRAPOLATION_MS;
      const fromMs = Math.min(nowMs - dtMs, extrapolateUntilMs);
      const toMs = Math.min(nowMs, extrapolateUntilMs);
      const extrapolateMs = Math.max(0, toMs - fromMs);
      if (extrapolateMs > 0) {
        const moved = offsetLatLon(
          display.lat,
          display.lon,
          target.headingDeg,
          (target.speedMps * extrapolateMs) / 1000,
        );
        display.lat = moved.lat;
        display.lon = moved.lon;
      }
    }

    // 2) 指數趨近「外推到 now 的 target」：校正 GPS 誤差。
    //    推估完全正確時兩者重合、校正量為 0，穩態零落後。
    const targetNow = this.targetAt(nowMs);
    const alpha = 1 - Math.exp(-dtMs / CORRECTION_TAU_MS);
    const dyM = (targetNow.lat - display.lat) * METERS_PER_DEGREE;
    const dxM =
      normalizeLon(targetNow.lon - display.lon) *
      METERS_PER_DEGREE *
      Math.cos(display.lat * DEG_TO_RAD);
    display.lat += (dyM * alpha) / METERS_PER_DEGREE;
    const cosLat = Math.cos(display.lat * DEG_TO_RAD);
    const safeCosLat = Math.abs(cosLat) < 0.01 ? (cosLat < 0 ? -0.01 : 0.01) : cosLat;
    display.lon = normalizeLon(
      display.lon + (dxM * alpha) / (METERS_PER_DEGREE * safeCosLat),
    );

    // 3) 航向最短弧趨近、速度趨近
    const headingAlpha = 1 - Math.exp(-dtMs / HEADING_TAU_MS);
    display.headingDeg = shortestArcLerpDeg(
      display.headingDeg,
      target.headingDeg,
      headingAlpha,
    );
    display.speedMps += (target.speedMps - display.speedMps) * alpha;
  }

  /** target 外推到 nowMs 的位置（靜止不外推、外推上限 2.5s 後凍結） */
  private targetAt(nowMs: number): { lat: number; lon: number } {
    const target = this.target!;
    if (target.speedMps < STATIONARY_SPEED_MPS) {
      return { lat: target.lat, lon: target.lon };
    }
    const elapsedMs = Math.min(
      MAX_EXTRAPOLATION_MS,
      Math.max(0, nowMs - target.timestamp),
    );
    if (elapsedMs === 0) return { lat: target.lat, lon: target.lon };
    return offsetLatLon(
      target.lat,
      target.lon,
      target.headingDeg,
      (target.speedMps * elapsedMs) / 1000,
    );
  }

  /** 補齊 heading/speed 的未知值（null/負值/非有限） */
  private resolveSample(sample: MotionSample): ResolvedSample {
    const prev = this.target;

    let speedMps: number;
    if (
      sample.speedMps !== null &&
      Number.isFinite(sample.speedMps) &&
      sample.speedMps >= 0
    ) {
      speedMps = Math.min(sample.speedMps, MAX_SPEED_MPS);
    } else if (prev && sample.timestamp > prev.timestamp) {
      const derived =
        distanceMeters(prev, sample) / ((sample.timestamp - prev.timestamp) / 1000);
      speedMps = Number.isFinite(derived)
        ? Math.min(derived, MAX_SPEED_MPS)
        : prev.speedMps;
    } else {
      speedMps = prev ? prev.speedMps : 0;
    }

    let headingDeg: number;
    if (
      sample.headingDeg !== null &&
      Number.isFinite(sample.headingDeg) &&
      sample.headingDeg >= 0
    ) {
      headingDeg = normalizeDeg(sample.headingDeg);
    } else if (prev && distanceMeters(prev, sample) >= HEADING_DERIVE_MIN_DISTANCE_M) {
      headingDeg = bearingDeg(prev, sample);
    } else {
      headingDeg = prev ? prev.headingDeg : 0;
    }

    return {
      lat: sample.lat,
      lon: normalizeLon(sample.lon),
      headingDeg,
      speedMps,
      timestamp: sample.timestamp,
    };
  }
}

/**
 * rAF 死算推估 hook：
 * - sample 變化時 pushSample（同 timestamp+座標的重複物件會去重，
 *   但 sample 仍應只在新 GPS 到達時換新物件）；
 * - enabled 時以 rAF 迴圈呼叫 onFrame(pose)，預設每幀，
 *   frameIntervalMs 可節流（如 33 ≈ 30fps）；
 * - onFrame 以 ref 保存，換 callback 不重訂閱迴圈；
 * - 不 setState：onFrame 由整合者直接操作地圖/marker ref，避免每幀 re-render；
 * - enabled=false 或 unmount 停迴圈（不 reset 引擎，重新啟用接續推估；
 *   需要清掉時用回傳的 engineRef.current.reset()）。
 */
export function useDeadReckoning(opts: {
  enabled: boolean;
  sample: MotionSample | null;
  onFrame: (pose: InterpolatedPose) => void;
  frameIntervalMs?: number;
}): { engineRef: RefObject<DeadReckoningEngine> } {
  const { enabled, sample, onFrame, frameIntervalMs } = opts;

  const engineRef = useRef<DeadReckoningEngine | null>(null);
  if (engineRef.current === null) {
    engineRef.current = new DeadReckoningEngine();
  }

  const onFrameRef = useRef(onFrame);
  useEffect(() => {
    onFrameRef.current = onFrame;
  }, [onFrame]);

  const lastPushedRef = useRef<MotionSample | null>(null);
  useEffect(() => {
    if (!sample) return;
    const last = lastPushedRef.current;
    if (
      last &&
      last.timestamp === sample.timestamp &&
      last.lat === sample.lat &&
      last.lon === sample.lon
    ) {
      return;
    }
    lastPushedRef.current = sample;
    engineRef.current!.pushSample(sample);
  }, [sample]);

  useEffect(() => {
    if (!enabled) return;
    const engine = engineRef.current!;
    let rafId = 0;
    let lastFrameMs = 0;
    const tick = () => {
      // 先排下一幀：onFrame 拋錯也不會讓迴圈死掉
      rafId = requestAnimationFrame(tick);
      const nowMs = Date.now();
      if (frameIntervalMs && nowMs - lastFrameMs < frameIntervalMs) return;
      lastFrameMs = nowMs;
      const pose = engine.poseAt(nowMs);
      if (pose) onFrameRef.current(pose);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [enabled, frameIntervalMs]);

  return { engineRef: engineRef as RefObject<DeadReckoningEngine> };
}
