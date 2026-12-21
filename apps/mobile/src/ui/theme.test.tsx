import { describe, expect, it, jest } from '@jest/globals';
import { themes } from '@solecheck/design/tokens';
import { render, screen } from '@testing-library/react-native';
import * as ReactNative from 'react-native';
import { Text } from './Text';
import { UiThemeProvider } from './theme';

function renderIn(scheme: 'light' | 'dark') {
  jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue(scheme);
  return render(
    <UiThemeProvider fontsLoaded={false}>
      <Text testID="label">Katalog</Text>
    </UiThemeProvider>,
  );
}

describe('theme from design tokens', () => {
  it('uses the light colour roles in light mode', async () => {
    await renderIn('light');
    expect(screen.getByTestId('label')).toHaveStyle({ color: themes.light.text.primary });
  });

  it('switches to the dark colour roles in dark mode', async () => {
    await renderIn('dark');
    expect(screen.getByTestId('label')).toHaveStyle({ color: themes.dark.text.primary });
  });
});
