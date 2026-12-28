import { layout, spacing } from '@solecheck/design/tokens';
import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { IconButton } from './IconButton';
import { ChevronLeftIcon } from './icons';
import { OfflineBanner } from './OfflineBanner';
import { Text } from './Text';
import { useColors } from './theme';

type Props = { title: string; testID: string; hasFooter?: boolean; action?: ReactNode; children: ReactNode };

/** The frame of a pushed screen: «‹», the title and the content under it. */
export function TitledScreen({ title, testID, hasFooter = false, action, children }: Props) {
  const colors = useColors();
  const router = useRouter();
  return (
    <SafeAreaView
      testID={testID}
      edges={hasFooter ? ['top'] : ['top', 'bottom']}
      style={{ flex: 1, backgroundColor: colors.bg.canvas }}
    >
      <OfflineBanner />
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing[2],
          paddingHorizontal: layout.gutter,
        }}
      >
        <IconButton
          testID={`${testID}-back`}
          icon={ChevronLeftIcon}
          label="Zpět"
          onPress={() => {
            if (router.canGoBack()) router.back();
            else router.dismissTo('/account');
          }}
        />
        <View style={{ flex: 1 }}>
          <Text variant="title2" accessibilityRole="header">
            {title}
          </Text>
        </View>
        {action}
      </View>
      {children}
    </SafeAreaView>
  );
}
