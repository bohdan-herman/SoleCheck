import { elevation, motion, radius, spacing } from '@solecheck/design/tokens';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AccessibilityInfo, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from './Text';
import { useUiTheme } from './theme';

type ShowToast = (text: string) => void;

const ToastContext = createContext<ShowToast>(() => undefined);

/** Toast time (design.md § 8.10): 4 s plus 60 ms per character, at most 6 s. */
export function toastDuration(text: string): number {
  return Math.min(motion.duration.toast + 60 * text.length, 6_000);
}

/** One toast at a time above the bottom edge, announced to screen readers. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const { colors, scheme } = useUiTheme();
  const insets = useSafeAreaInsets();
  const [text, setText] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const show = useCallback<ShowToast>((message) => {
    if (timer.current) clearTimeout(timer.current);
    setText(message);
    AccessibilityInfo.announceForAccessibility(message);
    timer.current = setTimeout(() => {
      setText(null);
    }, toastDuration(message));
  }, []);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const value = useMemo(() => show, [show]);
  return (
    <ToastContext.Provider value={value}>
      {children}
      {text === null ? null : (
        <View
          testID="toast"
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: spacing[4],
            right: spacing[4],
            bottom: insets.bottom + spacing[16],
            backgroundColor: colors.bg.inverse,
            borderRadius: radius.md,
            paddingHorizontal: spacing[4],
            paddingVertical: spacing[3],
            ...elevation[scheme].level2,
          }}
        >
          <Text variant="callout" color={colors.text.inverse}>
            {text}
          </Text>
        </View>
      )}
    </ToastContext.Provider>
  );
}

export function useToast(): ShowToast {
  return useContext(ToastContext);
}
