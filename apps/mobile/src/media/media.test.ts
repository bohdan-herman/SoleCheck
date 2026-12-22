import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { ApiError, NetworkError } from '../api/client';
import { isLowResolution, preparePhoto, targetSize } from './compress';
import { photoForm, withRetry } from './upload';

const mockResize = jest.fn();
const mockSave = jest.fn();
jest.mock('expo-image-manipulator', () => {
  const context = {
    resize: (size: unknown) => {
      mockResize(size);
      return context;
    },
    renderAsync: () =>
      Promise.resolve({
        saveAsync: (options: unknown) => {
          mockSave(options);
          return Promise.resolve({ uri: 'file:///out.jpg', base64: 'AQID', width: 1, height: 1 });
        },
      }),
  };
  return { ImageManipulator: { manipulate: () => context }, SaveFormat: { JPEG: 'jpeg' } };
});

const PHOTO = { uri: 'file:///in.heic', width: 4032, height: 3024 };

beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
  jest.clearAllMocks();
});

describe('preparing a photo', () => {
  it('brings the longer side down and never enlarges', () => {
    expect(targetSize(PHOTO, 1600)).toEqual({ width: 1600 });
    expect(targetSize({ ...PHOTO, width: 3024, height: 4032 }, 480)).toEqual({ height: 480 });
    expect(targetSize({ ...PHOTO, width: 1600, height: 900 }, 1600)).toBeNull();
  });

  it('makes two JPEGs of quality 0.8 and sends them as files', async () => {
    const prepared = await preparePhoto(PHOTO);
    expect(mockResize.mock.calls).toEqual([[{ width: 1600 }], [{ width: 480 }]]);
    expect(mockSave).toHaveBeenCalledTimes(2);
    expect(mockSave).toHaveBeenCalledWith({ base64: true, compress: 0.8, format: 'jpeg' });

    // Node's FormData would turn the part into a string; expo/fetch reads it as a file.
    const append = jest.spyOn(FormData.prototype, 'append').mockImplementation(() => undefined);
    photoForm(prepared);
    expect(append.mock.calls.map(([name]) => name)).toEqual(['full', 'thumb']);
    const part = append.mock.calls[0]?.[1] as unknown as { bytes: () => Promise<Uint8Array> };
    append.mockRestore();
    expect(part).toMatchObject({ name: 'full.jpg', type: 'image/jpeg' });
    expect([...(await part.bytes())]).toEqual([1, 2, 3]);
  });

  it('knows a photo too small to judge details', () => {
    expect(isLowResolution({ ...PHOTO, width: 1920, height: 1079 })).toBe(true);
    expect(isLowResolution({ ...PHOTO, width: 1080, height: 1920 })).toBe(false);
  });
});

describe('withRetry', () => {
  const failTimes = (times: number, error: Error) => {
    let calls = 0;
    const send = jest.fn(() => {
      calls += 1;
      return calls <= times ? Promise.reject(error) : Promise.resolve('sent');
    });
    return send;
  };

  it('tries a lost connection twice more', async () => {
    const send = failTimes(2, new NetworkError());
    const result = withRetry(send);
    await jest.advanceTimersByTimeAsync(4_000);
    expect(await result).toBe('sent');
    expect(send).toHaveBeenCalledTimes(3);
  });

  it('gives up after the third failure', async () => {
    const send = failTimes(9, new ApiError(503, 'internal_error', ''));
    const result = withRetry(send).catch((error: unknown) => error);
    await jest.advanceTimersByTimeAsync(4_000);
    expect(await result).toBeInstanceOf(ApiError);
    expect(send).toHaveBeenCalledTimes(3);
  });

  it('does not repeat what the server refused', async () => {
    const send = failTimes(9, new ApiError(413, 'payload_too_large', ''));
    await expect(withRetry(send)).rejects.toMatchObject({ code: 'payload_too_large' });
    expect(send).toHaveBeenCalledTimes(1);
  });
});
