import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Pressable, Text } from 'react-native';
import { memory, resetMock } from '../../__mocks__/expo-secure-store';
import { installFetch, json, ME, type FetchMock } from '../test/api';
import { renderWithProviders } from '../test/render';
import { createMockRouter, type MockRouter } from '../test/router';
import { continueAfterAuth, useAuthGate } from './gate';
import { peekPendingIntent, setPendingIntent, takePendingIntent } from './pending-intent';
import { useSession } from './session';

let mockRouter: MockRouter;
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));

let fetchMock: FetchMock;

function NewListingButton() {
  const gate = useAuthGate();
  const { state } = useSession();
  return (
    <Pressable
      testID="new-listing"
      onPress={() => gate('sell', '/sell/model') && mockRouter.push('/sell/model')}
    >
      <Text>{state.status}</Text>
    </Pressable>
  );
}

beforeEach(() => {
  resetMock();
  takePendingIntent();
  mockRouter = createMockRouter();
  fetchMock = installFetch();
});
afterEach(() => {
  fetchMock.mockReset();
});

describe('gates (design.md § 3.3)', () => {
  it('opens A0 for a guest and keeps the action for after sign-in', async () => {
    await renderWithProviders(<NewListingButton />);
    await waitFor(() => {
      expect(screen.getByText('signedOut')).toBeOnTheScreen();
    });
    await fireEvent.press(screen.getByTestId('new-listing'));
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/login-required', params: { reason: 'sell' } });
    expect(peekPendingIntent()).toEqual({ reason: 'sell', href: '/sell/model' });
  });

  it('opens A6 for an unverified e-mail', async () => {
    memory.set('solecheck.session-token', 'stored.token');
    fetchMock.mockResolvedValue(json(200, { ...ME, emailVerified: false }));
    await renderWithProviders(<NewListingButton />);
    await waitFor(() => {
      expect(screen.getByText('signedIn')).toBeOnTheScreen();
    });
    await fireEvent.press(screen.getByTestId('new-listing'));
    expect(mockRouter.push).toHaveBeenCalledWith('/verify-required');
  });

  it('lets a verified user through', async () => {
    memory.set('solecheck.session-token', 'stored.token');
    fetchMock.mockResolvedValue(json(200, ME));
    await renderWithProviders(<NewListingButton />);
    await waitFor(() => {
      expect(screen.getByText('signedIn')).toBeOnTheScreen();
    });
    await fireEvent.press(screen.getByTestId('new-listing'));
    expect(mockRouter.push).toHaveBeenCalledWith('/sell/model');
    expect(peekPendingIntent()).toBeNull();
  });
});

describe('continueAfterAuth', () => {
  it('closes the auth modals and runs the pending action once', () => {
    setPendingIntent({ reason: 'buy', href: '/checkout/delivery' });
    continueAfterAuth(mockRouter as never, ME);
    expect(mockRouter.dismissAll).toHaveBeenCalled();
    expect(mockRouter.push).toHaveBeenCalledWith('/checkout/delivery');
    expect(peekPendingIntent()).toBeNull();
  });

  it('does nothing more without a pending action', () => {
    continueAfterAuth(mockRouter as never, ME);
    expect(mockRouter.push).not.toHaveBeenCalled();
  });
});
