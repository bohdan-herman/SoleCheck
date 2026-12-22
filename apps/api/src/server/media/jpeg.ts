/**
 * Reads the structure of an uploaded JPEG and rebuilds it without metadata
 * (architecture.md § 12): the server does not trust the app to have removed
 * EXIF, which can hold the GPS position of the seller's home. Only markers
 * are walked, nothing is decoded.
 *
 * The rule is an allow list: segments a decoder needs are copied, every other
 * APPn and comment is dropped (EXIF and XMP in APP1, IPTC in APP13, extra
 * images with their own EXIF in APP2/MPF), and so is anything after the end
 * of the image.
 */
export type CleanJpeg = { bytes: Uint8Array<ArrayBuffer>; width: number; height: number };

const SOI = 0xd8;
const EOI = 0xd9;
const SOS = 0xda;
const COMMENT = 0xfe;
/** Baseline, extended sequential and progressive: the kinds phones write and every viewer reads. */
const FRAMES: ReadonlySet<number> = new Set([0xc0, 0xc1, 0xc2]);
/** Huffman tables, quantisation tables, restart interval. */
const TABLES: ReadonlySet<number> = new Set([0xc4, 0xdb, 0xdd]);

const JFIF = [0x4a, 0x46, 0x49, 0x46, 0x00];
const ICC_PROFILE = [0x49, 0x43, 0x43, 0x5f, 0x50, 0x52, 0x4f, 0x46, 0x49, 0x4c, 0x45, 0x00];
const ADOBE = [0x41, 0x64, 0x6f, 0x62, 0x65];
/** Length of a JFIF header without its optional embedded thumbnail. */
const JFIF_LENGTH = 16;

const isRestart = (marker: number) => marker >= 0xd0 && marker <= 0xd7;
const isApplication = (marker: number) => marker >= 0xe0 && marker <= 0xef;

function startsWith(bytes: Uint8Array, offset: number, prefix: readonly number[]): boolean {
  return prefix.every((byte, index) => bytes[offset + index] === byte);
}

/** Colour information stays, or the photo would change its look; `payload` follows the length field. */
function isNeededApplication(bytes: Uint8Array, marker: number, payload: number, length: number): boolean {
  if (marker === 0xe0) return length === JFIF_LENGTH && startsWith(bytes, payload, JFIF);
  if (marker === 0xe2) return startsWith(bytes, payload, ICC_PROFILE);
  return marker === 0xee && startsWith(bytes, payload, ADOBE);
}

/** The first real marker at or after `from` in entropy-coded data, or null when the file ends before it. */
function endOfScan(bytes: Uint8Array, from: number): number | null {
  let at = bytes.indexOf(0xff, from);
  while (at !== -1 && at + 1 < bytes.length) {
    const next = bytes[at + 1] ?? 0;
    if (next !== 0 && next !== 0xff && !isRestart(next)) return at;
    // A stuffed zero or a restart marker belongs to the data; a run of FF is padding.
    at = bytes.indexOf(0xff, next === 0xff ? at + 1 : at + 2);
  }
  return null;
}

function concat(parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const result = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}

/** Null for anything that is not one complete, well-formed JPEG, however it was cut or damaged. */
export function cleanJpeg(input: Uint8Array): CleanJpeg | null {
  if (input[0] !== 0xff || input[1] !== SOI) return null;
  const kept: Uint8Array[] = [input.subarray(0, 2)];
  let size: { width: number; height: number } | null = null;
  let hasScan = false;
  let at = 2;

  while (at < input.length) {
    if (input[at] !== 0xff) return null;
    while (input[at + 1] === 0xff) at += 1;
    const marker = input[at + 1];
    if (marker === EOI) {
      if (!size || !hasScan) return null;
      kept.push(Uint8Array.of(0xff, EOI));
      return { bytes: concat(kept), ...size };
    }

    const [high, low] = [input[at + 2], input[at + 3]];
    if (marker === undefined || high === undefined || low === undefined) return null;
    const length = (high << 8) | low;
    const payload = at + 4;
    let end = at + 2 + length;
    if (length < 2 || end > input.length) return null;

    if (FRAMES.has(marker)) {
      const [h1, h2, w1, w2] = input.subarray(payload + 1, Math.min(payload + 5, end));
      if (size || h1 === undefined || h2 === undefined || w1 === undefined || w2 === undefined) return null;
      size = { width: (w1 << 8) | w2, height: (h1 << 8) | h2 };
      if (size.width === 0 || size.height === 0) return null;
    } else if (marker === SOS) {
      const scanEnd = size ? endOfScan(input, end) : null;
      if (scanEnd === null) return null;
      hasScan = true;
      end = scanEnd;
    } else if (!TABLES.has(marker)) {
      if (!isApplication(marker) && marker !== COMMENT) return null;
      if (!isNeededApplication(input, marker, payload, length)) {
        at = end;
        continue;
      }
    }
    kept.push(input.subarray(at, end));
    at = end;
  }
  return null;
}
