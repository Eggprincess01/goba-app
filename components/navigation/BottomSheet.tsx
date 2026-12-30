/**
 * BottomSheet — 跟手拖曳、多段 snap 的底部面板。
 *
 * 純 RN Animated + PanResponder（native driver），無 Reanimated / gesture-handler。
 * 拖曳只綁 header / 把手區，內容區（children）不攔截手勢，內部 ScrollView 可正常捲動。
 *
 * 用法：
 *   const [snap, setSnap] = useState(0);
 *   <BottomSheet
 *     snapPoints={[180, 420, 640]}        // 由下往上的可見高度 px，升冪
 *     snapIndex={snap}
 *     onSnapChange={setSnap}
 *     bottomInset={insets.bottom}
 *     header={<RouteSummaryHeader />}
 *   >
 *     <ScrollView>...</ScrollView>
 *   </BottomSheet>
 *
 * 需放在 position:relative 的滿版容器內（sheet 以 absolute 貼齊容器底部）。
 * snapPoints 為「可見高度」，含 bottomInset 區（背景延伸至容器底緣，內容以
 * paddingBottom 避開安全區）。peek 段時內容下半部在可見範圍外被裁切，
 * 建議依 snapIndex 在低段只呈現摘要、展開後再呈現完整內容。
 */
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
} from 'react';
import {
  Animated,
  PanResponder,
  StyleSheet,
  View,
  type GestureResponderEvent,
  type PanResponderGestureState,
  type ViewStyle,
} from 'react-native';

import { getColors, motion, radius, shadow, spacing } from '../../styles/tokens';

export interface BottomSheetProps {
  /** 各段可見高度（px），升冪；例如 [180, 420, 640] */
  snapPoints: number[];
  /** 非受控時的初始段（預設 0）。mount 時由底部 spring 進此段 */
  initialSnapIndex?: number;
  /** 受控段；提供時以此為準，外部改變會 spring 過去 */
  snapIndex?: number;
  /** 拖曳放開後落點段改變時通知（受控時請在此更新 snapIndex） */
  onSnapChange?: (index: number) => void;
  /** 永遠可見的頭部（把手下方）；整個 header 區可拖曳 */
  header?: ReactNode;
  children: ReactNode;
  /** sheet 容器額外樣式（height / transform 由元件控制，勿覆寫） */
  style?: ViewStyle;
  /** 底部安全區 inset（px），內容以 paddingBottom 避開，背景仍延伸至底緣 */
  bottomInset?: number;
  /** 拖曳區最小高度（px）；無 header 時即把手區高度（預設 28） */
  dragAreaHeight?: number;
  /** 夜間色票 */
  dark?: boolean;
}

const FALLBACK_SNAP_POINTS = [280];
/** 放開時以速度投影的時距（ms）：投影高度決定落點段 */
const VELOCITY_PROJECTION_MS = 180;
/** 超出最上 / 最下段時的橡皮筋阻力係數 */
const RUBBER_BAND_FACTOR = 0.35;

function normalizeSnapPoints(points: number[]): number[] {
  const valid = points.filter((p) => Number.isFinite(p) && p > 0);
  const sorted = [...new Set(valid)].sort((a, b) => a - b);
  return sorted.length > 0 ? sorted : FALLBACK_SNAP_POINTS;
}

function clampIndex(index: number, count: number): number {
  return Math.min(Math.max(Math.round(index), 0), count - 1);
}

export function BottomSheet({
  snapPoints,
  initialSnapIndex = 0,
  snapIndex,
  onSnapChange,
  header,
  children,
  style,
  bottomInset = 0,
  dragAreaHeight,
  dark = false,
}: BottomSheetProps) {
  const theme = getColors(dark);

  // 以內容為 key，避免父層每次 render 傳新陣列就重算 / 重 snap
  const snapKey = snapPoints.join(',');
  const points = useMemo(
    () => normalizeSnapPoints(snapPoints),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [snapKey],
  );
  const maxHeight = points[points.length - 1];

  const startIndex = clampIndex(snapIndex ?? initialSnapIndex, points.length);

  // translateY：0 = 展開至最高段；maxHeight = 完全藏在容器底緣下（進場起點）
  const translateY = useRef(new Animated.Value(maxHeight)).current;
  const currentTranslateRef = useRef(maxHeight);
  /** 目前目標段（動畫落點 / 拖曳前所在段） */
  const indexRef = useRef(startIndex);
  const dragStartTranslateRef = useRef(maxHeight);
  const mountedRef = useRef(false);
  const prevControlledRef = useRef(snapIndex);

  // PanResponder 只建一次，handler 內一律讀 ref，避免 stale closure
  const pointsRef = useRef(points);
  pointsRef.current = points;
  const onSnapChangeRef = useRef(onSnapChange);
  onSnapChangeRef.current = onSnapChange;

  const translateForIndex = useCallback(
    (index: number, pts: number[]) =>
      pts[pts.length - 1] - pts[clampIndex(index, pts.length)],
    [],
  );

  const snapTo = useCallback(
    (index: number, velocityPxPerMs = 0, notify = false) => {
      const pts = pointsRef.current;
      const target = clampIndex(index, pts.length);
      const changed = target !== indexRef.current;
      indexRef.current = target;
      Animated.spring(translateY, {
        toValue: translateForIndex(target, pts),
        // Animated.spring velocity 單位為 px/s；手勢 vy 為 px/ms
        velocity: Math.max(-2000, Math.min(2000, velocityPxPerMs * 1000)),
        ...motion.spring,
        useNativeDriver: true,
      }).start();
      if (notify && changed) onSnapChangeRef.current?.(target);
    },
    [translateForIndex, translateY],
  );
  const snapToRef = useRef(snapTo);
  snapToRef.current = snapTo;

  // 追蹤目前 translateY（grant 時取起點用），並在 unmount 時清理
  useEffect(() => {
    const id = translateY.addListener(({ value }) => {
      currentTranslateRef.current = value;
    });
    return () => {
      translateY.removeListener(id);
      translateY.stopAnimation();
    };
  }, [translateY]);

  // 進場：mount 後由底部 spring 進初始段
  useEffect(() => {
    mountedRef.current = true;
    snapToRef.current(indexRef.current);
    // 只在 mount 執行一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 受控 snapIndex 外部改變時 spring 過去
  // （拖曳落點經 onSnapChange 回寫的相同值不會重跑動畫）
  useEffect(() => {
    if (!mountedRef.current) return;
    if (snapIndex === undefined || snapIndex === prevControlledRef.current) {
      prevControlledRef.current = snapIndex;
      return;
    }
    prevControlledRef.current = snapIndex;
    snapTo(snapIndex);
  }, [snapIndex, snapTo]);

  // snapPoints 改變（例如容器高度變化重算）：保持段位、對齊新高度
  const prevPointsRef = useRef(points);
  useEffect(() => {
    if (prevPointsRef.current === points) return;
    prevPointsRef.current = points;
    if (mountedRef.current) snapTo(indexRef.current);
  }, [points, snapTo]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        // 不在 touch down 搶手勢，header 內的按鈕仍可點；
        // 明顯垂直拖曳才接管
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (
          _evt: GestureResponderEvent,
          gesture: PanResponderGestureState,
        ) => Math.abs(gesture.dy) > 6 && Math.abs(gesture.dy) > Math.abs(gesture.dx) * 1.2,
        onPanResponderGrant: (
          _evt: GestureResponderEvent,
          gesture: PanResponderGestureState,
        ) => {
          translateY.stopAnimation();
          // gesture.dy 自 touch down 累計，扣掉接管前已移動的量避免跳動
          dragStartTranslateRef.current = currentTranslateRef.current - gesture.dy;
        },
        onPanResponderMove: (
          _evt: GestureResponderEvent,
          gesture: PanResponderGestureState,
        ) => {
          const pts = pointsRef.current;
          const max = pts[pts.length - 1];
          const minTranslate = 0;
          const maxTranslate = max - pts[0];
          const raw = dragStartTranslateRef.current + gesture.dy;
          // 超出上下限時橡皮筋阻力
          const next =
            raw < minTranslate
              ? minTranslate + (raw - minTranslate) * RUBBER_BAND_FACTOR
              : raw > maxTranslate
                ? maxTranslate + (raw - maxTranslate) * RUBBER_BAND_FACTOR
                : raw;
          translateY.setValue(next);
        },
        onPanResponderRelease: (
          _evt: GestureResponderEvent,
          gesture: PanResponderGestureState,
        ) => {
          const pts = pointsRef.current;
          const max = pts[pts.length - 1];
          const currentHeight = Math.min(
            Math.max(max - currentTranslateRef.current, pts[0]),
            max,
          );
          // 位置 + 速度投影 → 最近段（vy > 0 向下拖，高度變小）
          const projectedHeight = currentHeight - gesture.vy * VELOCITY_PROJECTION_MS;
          let nearest = 0;
          let nearestDistance = Infinity;
          pts.forEach((point, i) => {
            const distance = Math.abs(point - projectedHeight);
            if (distance < nearestDistance) {
              nearestDistance = distance;
              nearest = i;
            }
          });
          snapToRef.current(nearest, gesture.vy, true);
        },
        onPanResponderTerminate: () => {
          // 手勢被系統 / 其他 responder 中斷：回到原段
          snapToRef.current(indexRef.current);
        },
        onPanResponderTerminationRequest: () => false,
      }),
    [translateY],
  );

  const handleAccessibilityAction = useCallback(
    (event: { nativeEvent: { actionName: string } }) => {
      const delta = event.nativeEvent.actionName === 'increment' ? 1 : -1;
      snapTo(indexRef.current + delta, 0, true);
    },
    [snapTo],
  );

  return (
    <Animated.View
      style={[
        styles.sheet,
        {
          height: maxHeight,
          paddingBottom: bottomInset,
          backgroundColor: theme.surface,
          borderColor: theme.border,
        },
        style,
        { transform: [{ translateY }] },
      ]}
    >
      <View style={styles.clip}>
      <View
        {...panResponder.panHandlers}
        style={[
          styles.dragArea,
          dragAreaHeight !== undefined && { minHeight: dragAreaHeight },
        ]}
      >
        <View
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel="面板高度"
          accessibilityActions={[
            { name: 'increment', label: '展開面板' },
            { name: 'decrement', label: '收合面板' },
          ]}
          onAccessibilityAction={handleAccessibilityAction}
          style={styles.handleWrap}
        >
          <View style={[styles.handle, { backgroundColor: theme.handle }]} />
        </View>
        {header}
      </View>
      <View style={styles.content}>{children}</View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderTopWidth: StyleSheet.hairlineWidth,
    ...shadow.sheet,
  },
  // 圓角裁切放內層，外層 overflow 保持 visible 讓 shadow.sheet 顯示
  clip: {
    flex: 1,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    overflow: 'hidden',
  },
  dragArea: {
    // 無 header 時把手區本身即拖曳區，給足觸控高度
    minHeight: 28,
  },
  handleWrap: {
    alignItems: 'center',
    paddingTop: spacing.sm,
    paddingBottom: spacing.xs,
  },
  handle: {
    width: 40,
    height: 5,
    borderRadius: radius.pill,
  },
  content: {
    flex: 1,
  },
});

export default BottomSheet;
