import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { themes } from '@solecheck/design/tokens';
import { act, render, screen } from '@testing-library/react-native';
import * as ReactNative from 'react-native';
import { usePreferences } from '../state/preferences';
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

beforeEach(() => {
  usePreferences.setState(usePreferences.getInitialState(), true);
});

describe('theme from design tokens', () => {
  it('uses the light colour roles in light mode', async () => {
    await renderIn('light');
    expect(screen.getByTestId('label')).toHaveStyle({ color: themes.light.text.primary });
  });

  it('switches to the dark colour roles in dark mode', async () => {
    await renderIn('dark');
    expect(screen.getByTestId('label')).toHaveStyle({ color: themes.dark.text.primary });
  });

  it('follows the choice of U10 at once, whatever the system says', async () => {
    await renderIn('light');
    await act(() => {
      usePreferences.getState().change({ theme: 'dark' });
    });
    expect(screen.getByTestId('label')).toHaveStyle({ color: themes.dark.text.primary });
    await act(() => {
      usePreferences.getState().change({ theme: 'system' });
    });
    expect(screen.getByTestId('label')).toHaveStyle({ color: themes.light.text.primary });
  });
});
