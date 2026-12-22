/**
 * JPEG files built from bytes, for tests: the structure is real, the picture
 * is not (nothing in the server decodes it). No photo from anywhere.
 */
const text = (value: string) => [...new TextEncoder().encode(value)];

export function segment(marker: number, payload: readonly number[]): number[] {
  const length = payload.length + 2;
  return [0xff, marker, length >> 8, length & 0xff, ...payload];
}

/** Text an EXIF block of a phone would carry; must never survive an upload. */
export const EXIF_SECRETS = ['GPSLatitude 50.0875N', 'iPhone 17 Pro'] as const;

export const SEGMENTS = {
  jfif: segment(0xe0, [...text('JFIF\0'), 1, 1, 0, 0, 1, 0, 1, 0, 0]),
  exif: segment(0xe1, [...text('Exif\0\0MM\0*'), ...text(EXIF_SECRETS.join('\0'))]),
  xmp: segment(0xe1, text(`http://ns.adobe.com/xap/1.0/\0<x>${EXIF_SECRETS[0]}</x>`)),
  icc: segment(0xe2, [...text('ICC_PROFILE\0'), 1, 1, 9, 9]),
  multiPicture: segment(0xe2, text(`MPF\0${EXIF_SECRETS[1]}`)),
  iptc: segment(0xed, text(`Photoshop 3.0\0${EXIF_SECRETS[0]}`)),
  comment: segment(0xfe, text(EXIF_SECRETS[1])),
  quantisation: segment(0xdb, [0, ...Array<number>(64).fill(1)]),
  huffman: segment(0xc4, [0, 1, ...Array<number>(15).fill(0), 0]),
} as const;

export const frame = (width: number, height: number, marker = 0xc0) =>
  segment(marker, [8, height >> 8, height & 0xff, width >> 8, width & 0xff, 1, 1, 0x11, 0]);

/** Entropy-coded data with a stuffed FF 00 and a restart marker inside, as real files have. */
export const SCAN = [...segment(0xda, [1, 1, 0, 0, 63, 0]), 0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56];

export const file = (...parts: readonly (readonly number[])[]) =>
  Uint8Array.from([0xff, 0xd8, ...parts.flat(), 0xff, 0xd9]);

type JpegOptions = {
  width?: number;
  height?: number;
  /** With EXIF (GPS), as straight from a phone. */
  exif?: boolean;
  /** Pads the scan to about this many bytes. */
  minBytes?: number;
};

export function testJpeg({ width = 1600, height = 1200, exif = false, minBytes = 0 }: JpegOptions = {}) {
  const head = Uint8Array.from([
    0xff,
    0xd8,
    ...SEGMENTS.jfif,
    ...(exif ? SEGMENTS.exif : []),
    ...SEGMENTS.quantisation,
    ...frame(width, height),
    ...SEGMENTS.huffman,
    ...SCAN,
  ]);
  const bytes = new Uint8Array(Math.max(head.length + 2, minBytes)).fill(0x5a);
  bytes.set(head);
  bytes.set([0xff, 0xd9], bytes.length - 2);
  return bytes;
}
