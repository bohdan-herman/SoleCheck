import type { ShippingMethod } from '@solecheck/contracts';
import { layout, spacing } from '@solecheck/design/tokens';
import { useEffect, useEffectEvent, useState } from 'react';
import { View } from 'react-native';
import { WebView } from 'react-native-webview';
import { SkeletonBlock, Skeleton } from '../../ui/Skeleton';
import { mayNavigate, PAGE_ORIGIN, readWidgetMessage, widgetPage } from './widget-message';
import type { PickupWidget, WidgetMessage } from './widget-message';

const TIMEOUT_MS = 15_000;
const MAP_HEIGHT = 320;
const ROW_HEIGHT = 52;

type Props = {
  method: ShippingMethod;
  widget: PickupWidget;
  onMessage: (message: Exclude<WidgetMessage, { type: 'loaded' }>) => void;
  /** It did not load, or it crashed: the point has to be typed in. */
  onFail: () => void;
};

/**
 * A carrier's widget (architecture.md § 7.2). Nothing of the app gets in: no
 * token, no contact, only the address of the widget. Out comes one checked
 * message with the point.
 */
export function PickupPointWebView({ method, widget, onMessage, onFail }: Props) {
  const [isLoaded, setLoaded] = useState(false);
  const fail = useEffectEvent(onFail);
  useEffect(() => {
    if (isLoaded) return undefined;
    const timer = setTimeout(() => {
      fail();
    }, TIMEOUT_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [isLoaded]);
  return (
    <View style={{ flex: 1 }}>
      <WebView
        testID="pickup-widget"
        source={{ html: widgetPage(widget), baseUrl: `${PAGE_ORIGIN}/` }}
        // Not a hole: what this list refuses, the library hands to the system (`Linking.openURL`), which would open a
        // browser or a phone call without a tap. With `*` everything comes to `mayNavigate`, and a no is a no.
        originWhitelist={['*']}
        onShouldStartLoadWithRequest={({ url }) => mayNavigate(widget, url)}
        // Otherwise a link to a new window would open past the check above.
        setSupportMultipleWindows={false}
        allowsLinkPreview={false}
        onMessage={({ nativeEvent }) => {
          const message = readWidgetMessage(method, nativeEvent);
          if (message?.type === 'loaded') setLoaded(true);
          else if (message) onMessage(message);
        }}
        onError={onFail}
        onRenderProcessGone={onFail}
        onContentProcessDidTerminate={onFail}
        style={{ flex: 1, backgroundColor: 'transparent' }}
      />
      {isLoaded ? null : (
        <View
          pointerEvents="none"
          style={{ position: 'absolute', left: 0, right: 0, top: 0, padding: layout.gutter }}
        >
          <Skeleton testID="pickup-loading">
            <View style={{ gap: spacing[3] }}>
              <SkeletonBlock height={ROW_HEIGHT} rounded="md" />
              <SkeletonBlock height={MAP_HEIGHT} rounded="lg" />
            </View>
          </Skeleton>
        </View>
      )}
    </View>
  );
}
