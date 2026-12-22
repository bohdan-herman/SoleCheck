import { spacing, typography } from '@solecheck/design/tokens';
import { useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { Text } from '../../ui/Text';
import { TextButton } from '../../ui/TextButton';

const COLLAPSED_LINES = 4;

/** The seller's text, four lines of it until «Zobrazit více». */
export function Description({ text }: { text: string }) {
  const { fontScale } = useWindowDimensions();
  const [fullHeight, setFullHeight] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const collapsedHeight = typography.body.lineHeight * COLLAPSED_LINES * fontScale;
  const longer = fullHeight > collapsedHeight + 1;
  return (
    <View style={{ gap: spacing[1] }}>
      <Text variant="title3" accessibilityRole="header">
        Popis
      </Text>
      <Text testID="description" {...(expanded ? {} : { numberOfLines: COLLAPSED_LINES })}>
        {text}
      </Text>
      {/* iOS reports only the visible lines of a cut text, so an unseen copy measures all of it. */}
      <View
        testID="description-measure"
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        onLayout={({ nativeEvent }) => {
          setFullHeight(nativeEvent.layout.height);
        }}
        style={{ position: 'absolute', left: 0, right: 0, opacity: 0 }}
      >
        <Text>{text}</Text>
      </View>
      {longer && !expanded ? (
        <TextButton
          testID="description-more"
          label="Zobrazit více"
          onPress={() => {
            setExpanded(true);
          }}
        />
      ) : null}
    </View>
  );
}
