/**
 * 導航偏好持久化（AsyncStorage）
 *
 * 把原本散落在 useNavigationState / NavigationScreen 的 useState 初始值
 * （車種、底圖主題、語音、游標皮膚、避開收費／高速）集中成一份偏好，
 * App 重啟後可還原使用者上次的選擇。
 *
 * 使用方式：
 *   const saved = await loadNavPreferences();
 *   const prefs = { ...DEFAULT_NAV_PREFERENCES, ...saved };
 *   saveNavPreferences({ vehicleType: 'scooter' }); // debounce 合併寫入
 *
 * 注意：
 * - loadNavPreferences 只回傳「通過驗證」的欄位（Partial），不信任儲存內容：
 *   型別不符、列舉外的值、壞掉的 JSON 一律丟棄該欄位或回傳 {}。
 * - saveNavPreferences 為 fire-and-forget：400ms debounce 合併多次 patch，
 *   寫入時先讀出既有儲存再 merge（不會洗掉先前存的其他欄位），失敗靜默。
 *   因此 App 在 debounce 窗口內被殺掉時，最後一次 patch 可能來不及寫入。
 * - themePref 使用專案既有的 MapThemePreference（'auto' | 'day' | 'night' | 'pink'，
 *   見 navigation/mapStyle.ts），不是 'light' / 'dark'；但讀取時會把舊寫法
 *   'light' → 'day'、'dark' → 'night' 一併接受，避免舊資料遺失。
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import type { MapThemePreference } from './mapStyle';
import type { VehicleClassId, VoiceGuidanceMode } from './types';

export interface NavPreferences {
  vehicleType: VehicleClassId;
  themePref: MapThemePreference;
  voiceEnabled: boolean;
  voiceMode: VoiceGuidanceMode;
  /** 語速倍率（現有 UI 為 0.88 / 1.0 / 1.15，驗證接受 0.5–2.0） */
  voiceRate: number;
  /** 導航游標皮膚 id（對應 navigation/extras.ts 的 NavCursorSkin） */
  cursorSkin: string;
  avoidTolls: boolean;
  avoidHighways: boolean;
}

/** 預設值與現有 useState 初始值一致。請勿直接修改，請以 spread 複製後使用。 */
export const DEFAULT_NAV_PREFERENCES: NavPreferences = {
  vehicleType: 'car',
  themePref: 'auto',
  voiceEnabled: true,
  voiceMode: 'detailed',
  voiceRate: 1.0,
  cursorSkin: 'arrow',
  avoidTolls: false,
  avoidHighways: false,
};

export const NAV_PREFERENCES_STORAGE_KEY = 'goba_nav_preferences_v1';

const SAVE_DEBOUNCE_MS = 400;

const VEHICLE_TYPES: readonly VehicleClassId[] = [
  'car',
  'heavy_moto',
  'heavy_moto_red',
  'heavy_moto_yellow',
  'scooter',
  'bicycle',
  'pedestrian',
  'transit',
];

const VOICE_MODES: readonly VoiceGuidanceMode[] = ['detailed', 'concise', 'mute'];

// 與 navigation/extras.ts 的 NavCursorSkin 保持同步；
// 用本地清單而非 import，避免把 extras 的 API 依賴拉進偏好模組。
const CURSOR_SKINS: readonly string[] = ['arrow', 'goba_pink', 'moto', 'car'];

/**
 * 逐欄驗證未知輸入，只保留型別／列舉合法的欄位。
 * load（不信任儲存內容）與 save（防禦 cast 進來的 patch）共用。
 */
function sanitizePreferences(input: unknown): Partial<NavPreferences> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  const raw = input as Record<string, unknown>;
  const out: Partial<NavPreferences> = {};

  if (
    typeof raw.vehicleType === 'string' &&
    (VEHICLE_TYPES as readonly string[]).includes(raw.vehicleType)
  ) {
    out.vehicleType = raw.vehicleType as VehicleClassId;
  }

  if (raw.themePref === 'auto' || raw.themePref === 'day' || raw.themePref === 'night' || raw.themePref === 'pink') {
    out.themePref = raw.themePref;
  } else if (raw.themePref === 'light') {
    out.themePref = 'day';
  } else if (raw.themePref === 'dark') {
    out.themePref = 'night';
  }

  if (typeof raw.voiceEnabled === 'boolean') {
    out.voiceEnabled = raw.voiceEnabled;
  }

  if (
    typeof raw.voiceMode === 'string' &&
    (VOICE_MODES as readonly string[]).includes(raw.voiceMode)
  ) {
    out.voiceMode = raw.voiceMode as VoiceGuidanceMode;
  }

  if (
    typeof raw.voiceRate === 'number' &&
    Number.isFinite(raw.voiceRate) &&
    raw.voiceRate >= 0.5 &&
    raw.voiceRate <= 2.0
  ) {
    out.voiceRate = raw.voiceRate;
  }

  if (typeof raw.cursorSkin === 'string' && CURSOR_SKINS.includes(raw.cursorSkin)) {
    out.cursorSkin = raw.cursorSkin;
  }

  if (typeof raw.avoidTolls === 'boolean') {
    out.avoidTolls = raw.avoidTolls;
  }

  if (typeof raw.avoidHighways === 'boolean') {
    out.avoidHighways = raw.avoidHighways;
  }

  return out;
}

/** 直接讀儲存並驗證；任何失敗（無資料、壞 JSON、AsyncStorage 錯誤）回傳 {}。 */
async function readStoredPreferences(): Promise<Partial<NavPreferences>> {
  try {
    const raw = await AsyncStorage.getItem(NAV_PREFERENCES_STORAGE_KEY);
    if (!raw) return {};
    return sanitizePreferences(JSON.parse(raw));
  } catch {
    return {};
  }
}

// ---- debounce 合併寫入的模組狀態 ----
let pendingPatch: Partial<NavPreferences> = {};
let saveTimer: ReturnType<typeof setTimeout> | null = null;
// 串行化實際寫入，避免兩次 flush 的 read-modify-write 互相覆蓋。
let writeChain: Promise<void> = Promise.resolve();

function flushPendingPatch(): void {
  saveTimer = null;
  const patch = pendingPatch;
  pendingPatch = {};
  if (Object.keys(patch).length === 0) return;

  writeChain = writeChain.then(async () => {
    try {
      const existing = await readStoredPreferences();
      await AsyncStorage.setItem(
        NAV_PREFERENCES_STORAGE_KEY,
        JSON.stringify({ ...existing, ...patch }),
      );
    } catch {
      // 偏好寫入失敗靜默：下次變更會再嘗試，不打擾使用者。
    }
  });
}

/**
 * 載入已儲存的偏好（僅通過驗證的欄位）。
 * 尚在 debounce 窗口、還沒寫入的 patch 會一併疊上，確保同 session 內
 * save 後立刻 load 也讀得到最新值。解析失敗回傳 {}。
 */
export async function loadNavPreferences(): Promise<Partial<NavPreferences>> {
  // 等進行中的寫入完成，避免讀到寫入前的舊值（writeChain 永不 reject）。
  await writeChain;
  const stored = await readStoredPreferences();
  return { ...stored, ...pendingPatch };
}

/**
 * 儲存偏好 patch（debounce 400ms 合併寫入，失敗靜默）。
 * 不合法的欄位會被丟棄；patch 全不合法或為空時不寫入。
 */
export function saveNavPreferences(patch: Partial<NavPreferences>): void {
  const clean = sanitizePreferences(patch);
  if (Object.keys(clean).length === 0) return;
  pendingPatch = { ...pendingPatch, ...clean };
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(flushPendingPatch, SAVE_DEBOUNCE_MS);
}
