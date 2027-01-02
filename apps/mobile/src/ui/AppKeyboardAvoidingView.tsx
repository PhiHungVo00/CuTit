import {
  createContext,
  forwardRef,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ComponentRef,
  type ForwardedRef,
  type ReactNode,
} from 'react';
import {
  Dimensions,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  type KeyboardEvent,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewProps,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';

export interface AndroidKeyboardOverlapInput {
  containerBottom: number;
  keyboardScreenY: number;
  keyboardHeight: number;
}

export interface FocusedInputScrollInput {
  scrollY: number;
  viewportTop: number;
  viewportHeight: number;
  keyboardScreenY: number;
  inputTop: number;
  inputHeight: number;
  margin?: number;
}

type MeasureInWindowFn = (
  callback: (x: number, y: number, width: number, height: number) => void,
) => void;
type MeasurableNode = {
  measureInWindow?: MeasureInWindowFn;
  measureLayout?: (
    relativeToNativeNode: unknown,
    onSuccess: (left: number, top: number, width: number, height: number) => void,
    onFail?: () => void,
  ) => void;
};
type KeyboardFrame = { screenY: number; height: number };

const noop = () => undefined;
const innerScrollStyle: ViewStyle = { flex: 1 };
const isAndroid = () => Platform?.OS === 'android';
const isIos = () => Platform?.OS === 'ios';
const isPos = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;
const isFin = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

const AndroidKeyboardScrollContext = createContext<() => void>(noop);

export function useRevealFocusedInput(): () => void {
  return useContext(AndroidKeyboardScrollContext);
}

export const KeyboardAwareTextInput = forwardRef<ComponentRef<typeof TextInput>, TextInputProps>(
  function KeyboardAwareTextInput({ onFocus, ...props }, ref) {
    const revealFocusedInput = useRevealFocusedInput();
    return (
      <TextInput
        ref={ref}
        {...props}
        onFocus={event => {
          onFocus?.(event);
          revealFocusedInput();
        }}
      />
    );
  },
);

export function computeScrollOffsetForFocusedInput({
  scrollY,
  viewportTop,
  viewportHeight,
  keyboardScreenY,
  inputTop,
  inputHeight,
  margin = 20,
}: FocusedInputScrollInput): number | null {
  if (
    !isFin(scrollY) ||
    !isFin(viewportTop) ||
    !isPos(viewportHeight) ||
    !isFin(keyboardScreenY) ||
    !isFin(inputTop) ||
    !isPos(inputHeight)
  ) {
    return null;
  }
  const safeMargin = isFin(margin) && margin >= 0 ? margin : 0;
  const visibleBottom = Math.min(viewportTop + viewportHeight, keyboardScreenY);
  const visibleHeight = visibleBottom - viewportTop;
  if (visibleHeight <= 0) return null;

  const topLimit = viewportTop + safeMargin;
  const bottomLimit = visibleBottom - safeMargin;
  if (inputHeight + safeMargin * 2 >= visibleHeight) {
    return inputTop < viewportTop || inputTop > bottomLimit
      ? Math.max(0, scrollY + (inputTop - topLimit))
      : null;
  }
  const inputBottom = inputTop + inputHeight;
  if (inputBottom > bottomLimit) return Math.max(0, scrollY + (inputBottom - bottomLimit));
  if (inputTop < topLimit) return Math.max(0, scrollY + (inputTop - topLimit));
  return null;
}

export function computeAndroidKeyboardOverlap({
  containerBottom,
  keyboardScreenY,
  keyboardHeight,
}: AndroidKeyboardOverlapInput): number {
  if (!isFin(containerBottom) || !isFin(keyboardScreenY) || !isPos(keyboardHeight)) return 0;
  return Math.max(0, Math.min(keyboardHeight, containerBottom - keyboardScreenY));
}

function resolveKeyboardFrame(event: KeyboardEvent | undefined): KeyboardFrame | null {
  const end = event?.endCoordinates;
  const height = end?.height;
  if (!isPos(height)) return null;
  const screenY = end?.screenY;
  if (isPos(screenY)) return { screenY, height };
  const screenHeight = typeof Dimensions?.get === 'function' ? Dimensions.get('screen')?.height : undefined;
  return isFin(screenHeight) && screenHeight > height
    ? { screenY: screenHeight - height, height }
    : null;
}

function subscribeAndroidKeyboard(
  onShow: (frame: KeyboardFrame | null) => void,
  onHide: () => void,
): () => void {
  if (!isAndroid() || typeof Keyboard?.addListener !== 'function') return noop;
  const showSub = Keyboard.addListener('keyboardDidShow', event =>
    onShow(resolveKeyboardFrame(event)),
  );
  const hideSub = Keyboard.addListener('keyboardDidHide', onHide);
  return () => {
    showSub?.remove?.();
    hideSub?.remove?.();
  };
}

function readPaddingBottom(style: StyleProp<ViewStyle>): number {
  if (!style || typeof StyleSheet?.flatten !== 'function') return 0;
  const value = StyleSheet.flatten(style)?.paddingBottom;
  return isFin(value) ? value : 0;
}

function getCurrentlyFocusedInput(): MeasurableNode | null {
  const fn = (
    TextInput as { State?: { currentlyFocusedInput?: () => MeasurableNode | null } } | undefined
  )?.State?.currentlyFocusedInput;
  return typeof fn === 'function' ? fn() ?? null : null;
}

function assignRef<T>(ref: ForwardedRef<T>, value: T | null): void {
  if (typeof ref === 'function') ref(value);
  else if (ref) ref.current = value;
}

export interface AppKeyboardAvoidingViewProps {
  testID?: string;
  style?: StyleProp<ViewStyle>;
  iosPadding?: boolean;
  onLayout?: (event: LayoutChangeEvent) => void;
  children: ReactNode;
}

export function AppKeyboardAvoidingView({
  testID,
  style,
  iosPadding = true,
  onLayout,
  children,
}: AppKeyboardAvoidingViewProps) {
  const viewRef = useRef<ComponentRef<typeof View>>(null);
  const mountedRef = useRef(true);
  const keyboardRef = useRef<KeyboardFrame | null>(null);
  const [overlap, setOverlap] = useState(0);

  const measureOverlap = useCallback(() => {
    const node = viewRef.current;
    if (!isAndroid() || typeof node?.measureInWindow !== 'function') return;
    node.measureInWindow((_x, y, _width, height) => {
      if (!mountedRef.current || !keyboardRef.current || !isFin(y) || !isPos(height)) return;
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
    const off = subscribeAndroidKeyboard(
      frame => {
        keyboardRef.current = frame;
        if (frame) measureOverlap();
        else setOverlap(0);
      },
      () => {
        keyboardRef.current = null;
        setOverlap(0);
      },
    );
    return () => {
      mountedRef.current = false;
      off();
    };
  }, [measureOverlap]);

  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => {
      onLayout?.(event);
      if (isAndroid() && keyboardRef.current) measureOverlap();
    },
    [measureOverlap, onLayout],
  );

  if (isIos() && iosPadding && KeyboardAvoidingView) {
    return (
      <KeyboardAvoidingView testID={testID} style={style} behavior="padding" onLayout={onLayout}>
        {children}
      </KeyboardAvoidingView>
    );
  }

  if (!isAndroid()) {
    return (
      <View testID={testID} style={style} onLayout={onLayout}>
        {children}
      </View>
    );
  }

  const paddedStyle = overlap > 0 ? { paddingBottom: readPaddingBottom(style) + overlap } : null;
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

export interface AppKeyboardAvoidingScrollViewProps extends ScrollViewProps {
  iosPadding?: boolean;
  avoidKeyboard?: boolean;
  containerTestID?: string;
}

export const AppKeyboardAvoidingScrollView = forwardRef<
  ComponentRef<typeof ScrollView>,
  AppKeyboardAvoidingScrollViewProps
>(function AppKeyboardAvoidingScrollView(
  {
    iosPadding = true,
    avoidKeyboard = true,
    containerTestID,
    style,
    onScroll,
    onLayout,
    scrollEventThrottle,
    children,
    ...scrollProps
  },
  forwardedRef,
) {
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const mountedRef = useRef(true);
  const keyboardRef = useRef<KeyboardFrame | null>(null);
  const scrollYRef = useRef(0);
  const rafRef = useRef<number | null>(null);

  const setScrollRef = useCallback(
    (node: ComponentRef<typeof ScrollView> | null) => {
      scrollRef.current = node;
      assignRef(forwardedRef, node);
    },
    [forwardedRef],
  );

  const cancelReveal = useCallback(() => {
    if (rafRef.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafRef.current);
    }
    rafRef.current = null;
  }, []);

  const revealNow = useCallback(() => {
    const scrollNode = scrollRef.current;
    const measurable = scrollNode as unknown as MeasurableNode | null;
    const focused = getCurrentlyFocusedInput();
    if (
      !isAndroid() ||
      !mountedRef.current ||
      !keyboardRef.current ||
      typeof measurable?.measureInWindow !== 'function' ||
      typeof focused?.measureInWindow !== 'function'
    ) {
      return;
    }

    const measureAndScroll = () => {
      if (!mountedRef.current || !keyboardRef.current) return;
      measurable.measureInWindow?.((_sx, viewportTop, _sw, viewportHeight) => {
        if (!mountedRef.current || !keyboardRef.current) return;
        focused.measureInWindow?.((_ix, inputTop, _iw, inputHeight) => {
          if (!mountedRef.current || !keyboardRef.current) return;
          const nextY = computeScrollOffsetForFocusedInput({
            scrollY: scrollYRef.current,
            viewportTop,
            viewportHeight,
            keyboardScreenY: keyboardRef.current.screenY,
            inputTop,
            inputHeight,
          });
          if (nextY !== null) scrollRef.current?.scrollTo({ y: nextY, animated: true });
        });
      });
    };

    if (typeof focused.measureLayout === 'function') {
      focused.measureLayout(scrollNode, measureAndScroll, noop);
    } else {
      measureAndScroll();
    }
  }, []);

  const revealFocusedInput = useCallback(() => {
    if (!isAndroid() || !mountedRef.current || !keyboardRef.current) return;
    cancelReveal();
    if (typeof requestAnimationFrame === 'function') {
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        revealNow();
      });
    } else {
      revealNow();
    }
  }, [cancelReveal, revealNow]);

  useEffect(() => {
    mountedRef.current = true;
    const off = subscribeAndroidKeyboard(
      frame => {
        keyboardRef.current = frame;
        if (frame) revealFocusedInput();
      },
      () => {
        keyboardRef.current = null;
        cancelReveal();
      },
    );
    return () => {
      mountedRef.current = false;
      cancelReveal();
      off();
    };
  }, [cancelReveal, revealFocusedInput]);

  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const y = event?.nativeEvent?.contentOffset?.y;
      if (isFin(y)) scrollYRef.current = y;
      onScroll?.(event);
    },
    [onScroll],
  );

  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => {
      onLayout?.(event);
      if (isAndroid() && keyboardRef.current) revealFocusedInput();
    },
    [onLayout, revealFocusedInput],
  );

  if (!isAndroid() && (!iosPadding || !avoidKeyboard)) {
    return (
      <ScrollView
        ref={setScrollRef}
        style={style}
        onScroll={onScroll}
        onLayout={onLayout}
        scrollEventThrottle={scrollEventThrottle}
        {...scrollProps}
      >
        {children}
      </ScrollView>
    );
  }

  const scrollElement = (
    <AndroidKeyboardScrollContext.Provider value={revealFocusedInput}>
      <ScrollView
        ref={setScrollRef}
        style={avoidKeyboard ? innerScrollStyle : style}
        onScroll={handleScroll}
        onLayout={handleLayout}
        scrollEventThrottle={scrollEventThrottle ?? 16}
        {...scrollProps}
      >
        {children}
      </ScrollView>
    </AndroidKeyboardScrollContext.Provider>
  );

  return avoidKeyboard ? (
    <AppKeyboardAvoidingView testID={containerTestID} iosPadding={iosPadding} style={style}>
      {scrollElement}
    </AppKeyboardAvoidingView>
  ) : (
    scrollElement
  );
});
