/**
 * 鍋巴 GOBA design tokens
 *
 * 單一視覺來源：新元件一律從這裡取色 / 間距 / 圓角 / 字級 / 陰影 / 動效，
 * 不要再在元件裡散落硬編碼 hex 與 magic number。
 * 焦糖墨設計系統：深墨文字、暖紙底、焦糖橘品牌色（鍋巴的焦香色），實色平面、不用玻璃擬態。
 */
import { StyleSheet, type TextStyle, type ViewStyle } from 'react-native';

// ---------------------------------------------------------------------------
// Colors
// ---------------------------------------------------------------------------

export interface ThemeColors {
  /** 焦糖橘：主按鈕、選取態、路線核心 */
  brand: string;
  /** 品牌深色：路線 casing、強調文字 / icon */
  brandDeep: string;
  /** 品牌淺底：chip / icon 底、選取列背景 */
  brandSoft: string;
  /** 品牌色之上的文字 / icon */
  onBrand: string;
  /** 主文字（深墨） */
  ink: string;
  /** 次要文字 */
  inkSecondary: string;
  /** App 背景 */
  background: string;
  /** 卡片 / sheet 表面 */
  surface: string;
  /** 浮起表面（浮動按鈕、HUD、彈窗） */
  surfaceElevated: string;
  /** 次級表面（輸入框底、未選取 chip 底） */
  surfaceMuted: string;
  /** 分隔線 / 卡片描邊 */
  border: string;
  /** BottomSheet 拖曳把手 */
  handle: string;
  success: string;
  warning: string;
  danger: string;
  /** 導航路線核心線 */
  routeCore: string;
  /** 導航路線外框（casing） */
  routeCasing: string;
  /** 車輛定位 puck */
  puck: string;
}

export const lightColors: ThemeColors = {
  brand: '#E86A17',
  brandDeep: '#9A3F0A',
  brandSoft: '#FDEBD9',
  onBrand: '#FFFFFF',
  ink: '#151A20',
  inkSecondary: '#68707A',
  background: '#F4F1EA',
  surface: '#FFFFFF',
  surfaceElevated: '#FFFFFF',
  surfaceMuted: '#EFE9DC',
  border: '#E4DCCB',
  handle: '#CFC6B4',
  success: '#15803D',
  warning: '#D97706',
  danger: '#DC2626',
  routeCore: '#F07300',
  routeCasing: '#5C2A10',
  puck: '#151A20',
};

export const darkColors: ThemeColors = {
  // 夜間焦糖橘提亮一階，維持深色表面對比
  brand: '#FF8A3D',
  brandDeep: '#FBC9A3',
  brandSoft: '#3A2415',
  onBrand: '#1A1208',
  ink: '#F5F1E8',
  inkSecondary: '#A8B0BA',
  background: '#0E1116',
  surface: '#171C23',
  surfaceElevated: '#1F262F',
  surfaceMuted: '#1F262F',
  border: 'rgba(255, 255, 255, 0.14)',
  handle: 'rgba(255, 255, 255, 0.32)',
  success: '#4ADE80',
  warning: '#FBBF24',
  danger: '#F87171',
  routeCore: '#FF8A3D',
  routeCasing: '#5C2A10',
  puck: '#F5F1E8',
};

/** 預設（淺色）色票；需要夜間時改用 darkColors 或 getColors(dark) */
export const colors: ThemeColors = lightColors;

export function getColors(dark: boolean): ThemeColors {
  return dark ? darkColors : lightColors;
}

// ---------------------------------------------------------------------------
// Spacing / radius
// ---------------------------------------------------------------------------

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

export const radius = {
  sm: 10,
  md: 14,
  lg: 20,
  xl: 26,
  pill: 999,
} as const;

// ---------------------------------------------------------------------------
// Typography（字重收斂至 bold，不用 900）
// ---------------------------------------------------------------------------

export const fontSize = {
  caption: 11,
  body: 14,
  title: 17,
  display: 28,
} as const;

export const fontWeight = {
  regular: '400',
  medium: '500',
  semibold: '600',
  bold: '700',
} as const satisfies Record<string, TextStyle['fontWeight']>;

/** 等寬數字：距離 / ETA / 速度 / 價格等會跳動的數字必加，避免版面抖動 */
export const tabularNums: TextStyle = { fontVariant: ['tabular-nums'] };

/**
 * 文字預設（不含 color，依主題自行疊 colors.ink / inkSecondary）：
 *   <Text style={[textStyles.title, { color: colors.ink }]} />
 *   <Text style={[textStyles.bodyTabular, { color: colors.ink }]}>12.4 km</Text>
 */
export const textStyles = StyleSheet.create({
  display: {
    fontSize: fontSize.display,
    lineHeight: 34,
    fontWeight: fontWeight.bold,
    letterSpacing: -0.5,
  },
  displayTabular: {
    fontSize: fontSize.display,
    lineHeight: 34,
    fontWeight: fontWeight.bold,
    letterSpacing: -0.5,
    ...tabularNums,
  },
  title: {
    fontSize: fontSize.title,
    lineHeight: 22,
    fontWeight: fontWeight.semibold,
    letterSpacing: -0.2,
  },
  titleTabular: {
    fontSize: fontSize.title,
    lineHeight: 22,
    fontWeight: fontWeight.semibold,
    letterSpacing: -0.2,
    ...tabularNums,
  },
  body: {
    fontSize: fontSize.body,
    lineHeight: 20,
    fontWeight: fontWeight.regular,
  },
  bodyTabular: {
    fontSize: fontSize.body,
    lineHeight: 20,
    fontWeight: fontWeight.regular,
    ...tabularNums,
  },
  caption: {
    fontSize: fontSize.caption,
    lineHeight: 15,
    fontWeight: fontWeight.medium,
  },
  captionTabular: {
    fontSize: fontSize.caption,
    lineHeight: 15,
    fontWeight: fontWeight.medium,
    ...tabularNums,
  },
});

// ---------------------------------------------------------------------------
// Shadow（深墨、柔和；三級：card < floating < sheet）
// ---------------------------------------------------------------------------

export const shadow: Record<'card' | 'floating' | 'sheet', ViewStyle> = {
  card: {
    shadowColor: '#151A20',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 2,
  },
  floating: {
    shadowColor: '#151A20',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.16,
    shadowRadius: 16,
    elevation: 6,
  },
  sheet: {
    shadowColor: '#151A20',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.18,
    shadowRadius: 24,
    elevation: 12,
  },
};

// ---------------------------------------------------------------------------
// Motion
// ---------------------------------------------------------------------------

export const motion = {
  /** 按壓回饋、微狀態切換 */
  fast: 160,
  /** 一般進出場、展開收合 */
  base: 260,
  /** 大面積轉場 */
  slow: 420,
  /** BottomSheet snap / 進場：近臨界阻尼，幾乎不 overshoot */
  spring: { stiffness: 260, damping: 30, mass: 1 },
  /** 按壓放開回彈：略帶彈性 */
  pressSpring: { stiffness: 300, damping: 24, mass: 1 },
} as const;

// ---------------------------------------------------------------------------
// Aggregate（方便一次 import）
// ---------------------------------------------------------------------------

export const tokens = {
  colors,
  lightColors,
  darkColors,
  spacing,
  radius,
  fontSize,
  fontWeight,
  shadow,
  motion,
} as const;

export default tokens;
