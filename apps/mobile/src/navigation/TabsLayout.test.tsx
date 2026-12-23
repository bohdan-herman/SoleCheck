import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { renderRouter } from 'expo-router/testing-library';
import { QueryProvider } from '../api/query';
import { SessionProvider } from '../auth/session';
import { createTestQueryClient } from '../test/render';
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
  fetchMock.mockImplementation(() =>
    Promise.resolve(new Response(JSON.stringify({ items: [], nextCursor: null, total: 0 }), { status: 200 })),
  );
});
afterEach(() => {
  fetchMock.mockReset();
});

function Providers({ children }: { children: ReactNode }) {
  return (
    <QueryProvider client={createTestQueryClient()}>
      <SessionProvider>{children}</SessionProvider>
    </QueryProvider>
  );
}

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
    { initialUrl: '/', wrapper: Providers },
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

  it('switches tabs', async () => {
    await renderTabs();
    await fireEvent.press(screen.getByTestId('tab-cart'));
    await waitFor(() => {
      expect(screen.getByTestId('tab-cart')).toBeSelected();
    });
    expect(screen.getByTestId('cart-screen')).toBeOnTheScreen();
  });
});
