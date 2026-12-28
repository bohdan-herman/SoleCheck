import { jest } from '@jest/globals';

/** A recording stand-in for expo-router's imperative router in screen tests. */
export function createMockRouter() {
  return {
    push: jest.fn(),
    navigate: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    dismissAll: jest.fn(),
    dismissTo: jest.fn(),
    canGoBack: jest.fn(() => true),
    canDismiss: jest.fn(() => true),
  };
}

export type MockRouter = ReturnType<typeof createMockRouter>;
