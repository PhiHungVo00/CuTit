import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
} from 'react';
import {
  Dimensions,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  View,
  type KeyboardEvent,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

export interface AndroidKeyboardOverlapInput {
  containerBottom: number;
  keyboardScreenY: number;
  keyboardHeight: number;
}

/**
 * Tính phần đệm đáy cần thêm trên Android khi bàn phím che vùng nội dung
 * (ví dụ Android 15+ bật edgeToEdgeEnabled=true nên adjustResize không co cửa sổ).
 *
 * - Android cũ đã co cửa sổ: containerBottom <= keyboardScreenY => trả về 0 (không đệm hai lần).
 * - Có thanh TabBar hoặc safeAreaInsets.bottom ở dưới: containerBottom dừng trên phần đó
 *   => tự động trừ phần không chồng lấn.
 * - Kẹp trong [0, keyboardHeight] để tránh lệch tọa độ (vd Modal) làm đệm quá tay.
 */
export function computeAndroidKeyboardOverlap({
  containerBottom,
  keyboardScreenY,
  keyboardHeight,
}: AndroidKeyboardOverlapInput): number {
  if (
    !Number.isFinite(containerBottom) ||
    !Number.isFinite(keyboardScreenY) ||
    !Number.isFinite(keyboardHeight) ||
    keyboardHeight <= 0
  ) {
    return 0;
  }
  return Math.max(0, Math.min(keyboardHeight, containerBottom - keyboardScreenY));
}

function resolveKeyboardFrame(
  event: KeyboardEvent | undefined,
): { screenY: number; height: number } | null {
  const end = event?.endCoordinates;
  if (!end) return null;
  const height =
    typeof end.height === 'number' && Number.isFinite(end.height) ? end.height : 0;
  if (height <= 0) return null;
  if (
    typeof end.screenY === 'number' &&
    Number.isFinite(end.screenY) &&
    end.screenY > 0
  ) {
    return { screenY: end.screenY, height };
  }
  const screenHeight =
    typeof Dimensions?.get === 'function' ? Dimensions.get('screen')?.height : undefined;
  if (
    typeof screenHeight === 'number' &&
    Number.isFinite(screenHeight) &&
    screenHeight > height
  ) {
    return { screenY: screenHeight - height, height };
  }
  return null;
}

function readPaddingBottom(style: StyleProp<ViewStyle>): number {
  if (!style || typeof StyleSheet?.flatten !== 'function') return 0;
  const flat = StyleSheet.flatten(style);
  return typeof flat?.paddingBottom === 'number' && Number.isFinite(flat.paddingBottom)
    ? flat.paddingBottom
    : 0;
}

export interface AppKeyboardAvoidingViewProps {
  testID?: string;
  style?: StyleProp<ViewStyle>;
  /**
   * Giữ KeyboardAvoidingView behavior="padding" trên iOS (mặc định true).
   * Đặt false cho các màn chỉ cần bổ sung né bàn phím trên Android
   * (hoặc màn iOS đã có automaticallyAdjustKeyboardInsets).
   */
  iosPadding?: boolean;
  onLayout?: (event: LayoutChangeEvent) => void;
  children: ReactNode;
}

/**
 * Khung né bàn phím dùng chung:
 * - iOS: giữ nguyên KeyboardAvoidingView behavior="padding" (khi iosPadding=true).
 * - Android: đo phần chồng lấn thật giữa đáy khung và đỉnh bàn phím để hỗ trợ
 *   edgeToEdgeEnabled=true mà không đệm hai lần trên Android cũ hay cộng thừa TabBar.
 */
export function AppKeyboardAvoidingView({
  testID,
  style,
  iosPadding = true,
  onLayout,
  children,
}: AppKeyboardAvoidingViewProps) {
  const viewRef = useRef<ComponentRef<typeof View>>(null);
  const mountedRef = useRef(true);
  const keyboardRef = useRef<{ screenY: number; height: number } | null>(null);
  const [overlap, setOverlap] = useState(0);

  const measureOverlap = useCallback(() => {
    if (Platform.OS !== 'android') return;
    const node = viewRef.current;
    if (!node || typeof node.measureInWindow !== 'function') return;
    node.measureInWindow((_x, y, _width, height) => {
      if (!mountedRef.current || !keyboardRef.current) return;
      if (!Number.isFinite(y) || !Number.isFinite(height) || height <= 0) return;
      const next = computeAndroidKeyboardOverlap({
        containerBottom: y + height,
        keyboardScreenY: keyboardRef.current.screenY,
        keyboardHeight: keyboardRef.current.height,
      });
      setOverlap(current => (current === next ? current : next));
    });
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    if (Platform.OS !== 'android' || typeof Keyboard?.addListener !== 'function') {
      return () => {
        mountedRef.current = false;
      };
    }
    const showSub = Keyboard.addListener('keyboardDidShow', event => {
      const frame = resolveKeyboardFrame(event);
      keyboardRef.current = frame;
      if (!frame) {
        setOverlap(0);
        return;
      }
      measureOverlap();
    });
    const hideSub = Keyboard.addListener('keyboardDidHide', () => {
      keyboardRef.current = null;
      setOverlap(0);
    });
    return () => {
      mountedRef.current = false;
      showSub?.remove?.();
      hideSub?.remove?.();
    };
  }, [measureOverlap]);

  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => {
      onLayout?.(event);
      if (Platform.OS === 'android' && keyboardRef.current) {
        measureOverlap();
      }
    },
    [measureOverlap, onLayout],
  );

  if (Platform.OS === 'ios' && iosPadding) {
    return (
      <KeyboardAvoidingView
        testID={testID}
        style={style}
        behavior="padding"
        onLayout={onLayout}
      >
        {children}
      </KeyboardAvoidingView>
    );
  }

  if (Platform.OS !== 'android') {
    return (
      <View testID={testID} style={style} onLayout={onLayout}>
        {children}
      </View>
    );
  }

  const paddedStyle =
    overlap > 0 ? { paddingBottom: readPaddingBottom(style) + overlap } : null;

  return (
    <View
      ref={viewRef}
      testID={testID}
      style={paddedStyle ? [style, paddedStyle] : style}
      onLayout={handleLayout}
    >
      {children}
    </View>
  );
}
