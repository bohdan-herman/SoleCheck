import { elevation, layout, motion, radius, spacing } from '@solecheck/design/tokens';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Platform, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FullWindowOverlay } from 'react-native-screens';
import { Text } from './Text';
import { useUiTheme } from './theme';

export type ToastAction = { label: string; onPress: () => void };
type ShowToast = (text: string, action?: ToastAction) => void;

const ToastContext = createContext<ShowToast>(() => undefined);

/** Toast time (design.md § 8.10): 4 s plus 60 ms per character, at most 6 s. */
export function toastDuration(text: string): number {
  return Math.min(motion.duration.toast + 60 * text.length, 6_000);
}

/**
 * iOS presents modals and sheets in views above the app's root, which would
 * cover a toast rendered there: the overlay is a window layer above them all.
 * It must not claim to be a modal itself, or VoiceOver could not leave it.
 */
function AboveEverything({ children }: { children: ReactNode }) {
  if (Platform.OS !== 'ios') return children;
  return <FullWindowOverlay unstable_accessibilityContainerViewIsModal={false}>{children}</FullWindowOverlay>;
}

type ToastState = { text: string; action: ToastAction | null };

function ToastView({ toast, onAction }: { toast: ToastState; onAction: () => void }) {
  const { colors, scheme } = useUiTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      testID="toast"
      // Only the action takes touches; everything else reaches the screen below.
      pointerEvents="box-none"
      style={{
        position: 'absolute',
        left: spacing[4],
        right: spacing[4],
        bottom: insets.bottom + spacing[16],
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing[3],
        backgroundColor: colors.bg.inverse,
        borderRadius: radius.md,
        paddingHorizontal: spacing[4],
        paddingVertical: spacing[3],
        ...elevation[scheme].level2,
      }}
    >
      <View pointerEvents="none" style={{ flex: 1 }}>
        <Text variant="callout" color={colors.text.inverse}>
          {toast.text}
        </Text>
      </View>
      {toast.action ? (
        <Pressable
          testID="toast-action"
          onPress={onAction}
          accessibilityRole="button"
          accessibilityLabel={toast.action.label}
          hitSlop={spacing[3]}
          style={{ minWidth: layout.minTarget.ios, alignItems: 'flex-end' }}
        >
          <Text variant="buttonSmall" color={colors.text.toastAction}>
            {toast.action.label}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** One toast at a time above the bottom edge and above modals, announced to screen readers. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastState | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const hide = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    setToast(null);
  }, []);

  const show = useCallback<ShowToast>(
    (text, action) => {
      hide();
      setToast({ text, action: action ?? null });
      AccessibilityInfo.announceForAccessibility(text);
      timer.current = setTimeout(hide, toastDuration(text));
    },
    [hide],
  );

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  return (
    <ToastContext.Provider value={show}>
      {children}
      {toast ? (
        <AboveEverything>
          <ToastView
            toast={toast}
            onAction={() => {
              hide();
              toast.action?.onPress();
            }}
          />
        </AboveEverything>
      ) : null}
    </ToastContext.Provider>
  );
}

export function useToast(): ShowToast {
  return useContext(ToastContext);
}
