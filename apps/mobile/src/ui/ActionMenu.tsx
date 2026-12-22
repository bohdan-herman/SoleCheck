import { layout, radius, spacing } from '@solecheck/design/tokens';
import { useState, type ReactNode } from 'react';
import { ActionSheetIOS, Modal, Platform, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ListRow } from './ListRow';
import { Text } from './Text';
import { useUiTheme } from './theme';

export type MenuItem = { label: string; onPress: () => void; danger?: boolean };
type Menu = { title: string; items: readonly MenuItem[] };

const CANCEL = 'Zrušit';

function showNative({ title, items }: Menu, scheme: 'light' | 'dark'): void {
  const danger = items.findIndex((item) => item.danger === true);
  ActionSheetIOS.showActionSheetWithOptions(
    {
      title,
      options: [...items.map((item) => item.label), CANCEL],
      cancelButtonIndex: items.length,
      userInterfaceStyle: scheme,
      ...(danger < 0 ? {} : { destructiveButtonIndex: danger }),
    },
    (index) => {
      items[index]?.onPress();
    },
  );
}

function BottomMenu({ menu, onClose }: { menu: Menu; onClose: () => void }) {
  const { colors } = useUiTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal transparent statusBarTranslucent animationType="fade" onRequestClose={onClose}>
      <Pressable
        accessibilityLabel={CANCEL}
        onPress={onClose}
        style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: colors.bg.scrim }}
      >
        <View
          testID="action-menu"
          style={{
            backgroundColor: colors.bg.raised,
            borderTopLeftRadius: radius.xl,
            borderTopRightRadius: radius.xl,
            paddingTop: spacing[4],
            paddingBottom: Math.max(insets.bottom, spacing[4]),
          }}
        >
          <View style={{ paddingHorizontal: layout.gutter, paddingBottom: spacing[2] }}>
            <Text variant="subhead" tone="secondary">
              {menu.title}
            </Text>
          </View>
          {menu.items.map((item) => (
            <ListRow
              key={item.label}
              label={item.label}
              danger={item.danger === true}
              onPress={() => {
                onClose();
                item.onPress();
              }}
            />
          ))}
        </View>
      </Pressable>
    </Modal>
  );
}

/**
 * A menu of actions (design.md § 10.2): the system action sheet on iOS, a
 * bottom sheet on Android. Render `menu` anywhere in the screen.
 */
export function useActionMenu(): { menu: ReactNode; openMenu: (menu: Menu) => void } {
  const { scheme } = useUiTheme();
  const [open, setOpen] = useState<Menu | null>(null);
  return {
    menu: open ? (
      <BottomMenu
        menu={open}
        onClose={() => {
          setOpen(null);
        }}
      />
    ) : null,
    openMenu: (menu) => {
      if (Platform.OS === 'ios') showNative(menu, scheme);
      else setOpen(menu);
    },
  };
}
