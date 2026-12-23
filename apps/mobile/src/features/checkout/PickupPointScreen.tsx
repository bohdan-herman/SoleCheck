import { ShippingSelection } from '@solecheck/contracts';
import { layout, spacing } from '@solecheck/design/tokens';
import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useCheckout, type PickupPoint } from '../../state/checkout';
import { Banner } from '../../ui/Banner';
import { Button } from '../../ui/Button';
import { IconButton } from '../../ui/IconButton';
import { XIcon } from '../../ui/icons';
import { Input } from '../../ui/Input';
import { Text } from '../../ui/Text';
import { TextButton } from '../../ui/TextButton';
import { useColors } from '../../ui/theme';
import { CARRIERS } from './carriers';
import { PickupPointWebView } from './PickupPointWebView';
import { widgetOf } from './widget-message';

const Label = ShippingSelection.shape.pointLabel;
const MAX_LENGTH = 300;

/** The way around a widget that does not work (D2-5). */
function ManualPoint({ initial, onPick }: { initial: string; onPick: (point: PickupPoint) => void }) {
  const [text, setText] = useState(initial);
  const [isChecked, setChecked] = useState(false);
  // Written on several lines, printed on one.
  const label = Label.safeParse(text.replaceAll(/\s+/g, ' '));
  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        testID="pickup-manual"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: layout.gutter, gap: spacing[4] }}
      >
        <Banner tone="info" text="Mapu se nepodařilo načíst. Zadejte adresu výdejního místa ručně." />
        <Input
          testID="pickup-label"
          label="Název a adresa výdejního místa"
          value={text}
          onChangeText={setText}
          placeholder="Z-BOX Praha 6, Evropská 120"
          multiline
          maxLength={MAX_LENGTH}
          error={isChecked && !label.success ? 'Zadejte název a adresu výdejního místa.' : null}
        />
        <Button
          testID="pickup-use"
          label="Použít toto místo"
          onPress={() => {
            setChecked(true);
            if (label.success) onPick({ pointId: null, pointLabel: label.data });
          }}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/** K3 Výdejní místo (design.md § 6.5): the carrier's map, or an address typed in. */
export function PickupPointScreen() {
  const colors = useColors();
  const router = useRouter();
  const { method, point, set } = useCheckout();
  const widget = method === null ? null : widgetOf(method);
  const [isManual, setManual] = useState(false);
  if (method === null) return <Redirect href="/cart" />;
  const pick = (chosen: PickupPoint) => {
    set({ point: chosen });
    router.back();
  };
  return (
    <SafeAreaView
      testID="pickup-screen"
      edges={['top', 'bottom']}
      style={{ flex: 1, backgroundColor: colors.bg.canvas }}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing[2],
          paddingHorizontal: layout.gutter,
        }}
      >
        <IconButton
          testID="pickup-close"
          icon={XIcon}
          label="Zavřít"
          onPress={() => {
            router.back();
          }}
        />
        <View style={{ flex: 1 }}>
          <Text variant="subhead" accessibilityRole="header">
            {`Výdejní místo · ${CARRIERS[method].name}`}
          </Text>
        </View>
      </View>
      {widget === null || isManual ? (
        <ManualPoint
          initial={point !== null && point.pointId === null ? point.pointLabel : ''}
          onPick={pick}
        />
      ) : (
        <>
          <PickupPointWebView
            method={method}
            widget={widget}
            onMessage={(message) => {
              if (message.type === 'picked') pick(message.point);
              else router.back();
            }}
            onFail={() => {
              setManual(true);
            }}
          />
          <View style={{ alignItems: 'center' }}>
            <TextButton
              testID="pickup-by-hand"
              label="Zadat adresu ručně"
              onPress={() => {
                setManual(true);
              }}
            />
          </View>
        </>
      )}
    </SafeAreaView>
  );
}
