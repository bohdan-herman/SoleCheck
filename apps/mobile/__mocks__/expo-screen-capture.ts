import { jest } from '@jest/globals';

/** The screenshot protection is native. */
const done = () => jest.fn(() => Promise.resolve());
export const preventScreenCaptureAsync = done();
export const allowScreenCaptureAsync = done();
export const enableAppSwitcherProtectionAsync = done();
export const disableAppSwitcherProtectionAsync = done();
