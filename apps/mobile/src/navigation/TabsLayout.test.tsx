import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import AccountTab from '../../app/(tabs)/account';
import CartTab from '../../app/(tabs)/cart';
import CatalogTab from '../../app/(tabs)/index';
import TabsLayout from '../../app/(tabs)/_layout';
import MessagesTab from '../../app/(tabs)/messages';
import SellTab from '../../app/(tabs)/sell';

const fetchMock = jest.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>();

beforeEach(() => {
  process.env.EXPO_PUBLIC_API_BASE_URL = 'https://api.example.test';
  globalThis.fetch = fetchMock;
  fetchMock.mockResolvedValue(
    new Response(JSON.stringify({ status: 'ok', env: 'development', version: '0.1.0' }), { status: 200 }),
  );
});
afterEach(() => {
  fetchMock.mockReset();
});

function renderTabs() {
  return renderRouter(
    {
      '(tabs)/_layout': TabsLayout,
      '(tabs)/index': CatalogTab,
      '(tabs)/sell': SellTab,
      '(tabs)/messages': MessagesTab,
      '(tabs)/cart': CartTab,
      '(tabs)/account': AccountTab,
    },
    { initialUrl: '/' },
  );
}

describe('tab navigation (plan.md M0.7)', () => {
  it('renders the five tabs in order with Katalog selected, and no Domů', async () => {
    await renderTabs();
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((tab) => tab.props.accessibilityLabel as string)).toEqual([
      'Katalog',
      'Prodat',
      'Zprávy',
      'Košík',
      'Účet',
    ]);
    expect(screen.getByTestId('tab-index')).toBeSelected();
    expect(screen.queryByText('Domů')).toBeNull();
  });

  it('shows the /health answer on the Katalog tab', async () => {
    await renderTabs();
    await waitFor(() => {
      expect(screen.getByTestId('health-ok')).toHaveTextContent(
        'Server je v pořádku (development, verze 0.1.0).',
      );
    });
  });

  it('shows a Czech error and a retry when the server is unreachable', async () => {
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    await renderTabs();
    await waitFor(() => {
      expect(screen.getByTestId('health-error')).toHaveTextContent(
        'Nepodařilo se spojit se serverem. Zkontrolujte připojení.',
      );
    });
    expect(screen.getByRole('button', { name: 'Zkusit znovu' })).toBeOnTheScreen();
  });

  it('switches tabs', async () => {
    await renderTabs();
    await fireEvent.press(screen.getByTestId('tab-cart'));
    await waitFor(() => {
      expect(screen.getByTestId('tab-cart')).toBeSelected();
    });
    expect(screen.getByTestId('cart-screen')).toBeOnTheScreen();
  });
});
