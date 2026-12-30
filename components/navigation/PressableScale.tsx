/**
 * PressableScale — 統一按壓回饋的 Pressable。
 *
 * 按下：160ms 縮放 + 變淡；放開：spring 回彈。純 RN Animated（native driver），
 * 無新依賴。未加 haptics（專案未安裝 expo-haptics）；日後若加入，
 * 在 onPressIn 內觸發 selectionAsync 即可，勿在每個呼叫端各自加。
 *
 * 用法（其餘 props 與 Pressable 相同，style / children 的 function 形式皆支援）：
 *   <PressableScale style={styles.primaryBtn} onPress={onStart}>
 *     <Text style={styles.primaryBtnText}>開始導航</Text>
 *   </PressableScale>
 *   <PressableScale scaleTo={0.94} dimTo={1} hitSlop={12} ...>  // 圖示小按鈕
 *
 * 注意：style 內的 transform / opacity 會被按壓動畫覆寫；
 * 需要旋轉等 transform 時請套在內層 View 上。
 */
import React, { forwardRef, useEffect, useRef, useState, type Ref } from 'react';
import {
  Animated,
  Easing,
  Pressable,
  type GestureResponderEvent,
  type PressableProps,
  type View,
} from 'react-native';

import { motion } from '../../styles/tokens';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export interface PressableScaleProps extends PressableProps {
  /** 按下時縮放至（預設 0.97） */
  scaleTo?: number;
  /** 按下時透明度至（預設 0.92；設 1 表示不變淡） */
  dimTo?: number;
}

export const PressableScale = forwardRef<View, PressableScaleProps>(
  function PressableScale(
    {
      scaleTo = 0.97,
      dimTo = 0.92,
      hitSlop = 8,
      disabled,
      style,
      onPressIn,
      onPressOut,
      children,
      ...rest
    },
    ref: Ref<View>,
  ) {
    // 單一 progress 值驅動 scale + opacity，保證兩者同步
    const progress = useRef(new Animated.Value(0)).current;
    // style 為 function 時需要 pressed 狀態來解析
    const [pressed, setPressed] = useState(false);

    useEffect(() => () => progress.stopAnimation(), [progress]);

    // disabled 切換時回到靜止狀態，避免卡在按下樣式
    useEffect(() => {
      if (disabled) {
        setPressed(false);
        Animated.spring(progress, {
          toValue: 0,
          ...motion.pressSpring,
          useNativeDriver: true,
        }).start();
      }
    }, [disabled, progress]);

    const handlePressIn = (event: GestureResponderEvent) => {
      setPressed(true);
      Animated.timing(progress, {
        toValue: 1,
        duration: motion.fast,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }).start();
      onPressIn?.(event);
    };

    const handlePressOut = (event: GestureResponderEvent) => {
      setPressed(false);
      Animated.spring(progress, {
        toValue: 0,
        ...motion.pressSpring,
        useNativeDriver: true,
      }).start();
      onPressOut?.(event);
    };

    const resolvedStyle =
      typeof style === 'function' ? style({ pressed }) : style;

    return (
      <AnimatedPressable
        // RN 0.88 createAnimatedComponent 的 ref 型別與 Pressable 不一致，執行期為同一 View
        ref={ref as React.Ref<never>}
        {...rest}
        disabled={disabled}
        hitSlop={hitSlop}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        style={[
          resolvedStyle,
          {
            opacity: progress.interpolate({
              inputRange: [0, 1],
              outputRange: [1, dimTo],
            }),
            transform: [
              {
                scale: progress.interpolate({
                  inputRange: [0, 1],
                  outputRange: [1, scaleTo],
                }),
              },
            ],
          },
        ]}
      >
        {children}
      </AnimatedPressable>
    );
  },
);

export default PressableScale;
