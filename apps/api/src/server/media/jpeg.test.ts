import { describe, expect, it } from 'vitest';
import { EXIF_SECRETS, file, frame, SCAN, segment, SEGMENTS, testJpeg } from '../../test/jpeg.ts';
import { cleanJpeg } from './jpeg.ts';

const { jfif, exif, xmp, icc, multiPicture, iptc, comment, quantisation, huffman } = SEGMENTS;

function textOf(bytes: Uint8Array): string {
  return new TextDecoder('latin1').decode(bytes);
}

describe('cleanJpeg', () => {
  it('reads the size and leaves a clean file byte for byte', () => {
    const input = file(jfif, icc, quantisation, frame(1600, 1200), huffman, SCAN);
    expect(cleanJpeg(input)).toEqual({ bytes: input, width: 1600, height: 1200 });
  });

  it('removes EXIF with GPS, XMP, IPTC, comments and embedded pictures, and nothing else', () => {
    const dirty = file(
      jfif,
      exif,
      xmp,
      icc,
      multiPicture,
      iptc,
      comment,
      quantisation,
      frame(3, 4),
      huffman,
      SCAN,
    );
    const clean = cleanJpeg(dirty);
    expect(clean?.bytes).toEqual(file(jfif, icc, quantisation, frame(3, 4), huffman, SCAN));
    for (const secret of EXIF_SECRETS) {
      expect(textOf(dirty)).toContain(secret);
      expect(textOf(clean?.bytes ?? new Uint8Array())).not.toContain(secret);
    }
  });

  it('removes metadata hidden between scans and after the end of the image', () => {
    const progressive = [quantisation, frame(8, 8, 0xc2), huffman, SCAN];
    const input = new Uint8Array([...file(...progressive, exif, huffman, SCAN), ...file(exif)]);
    expect(cleanJpeg(input)?.bytes).toEqual(file(...progressive, huffman, SCAN));
  });

  it('drops a JFIF header that carries a thumbnail', () => {
    const withThumbnail = segment(0xe0, [...jfif.slice(4, -2), 1, 1, 7, 7, 7]);
    expect(cleanJpeg(file(withThumbnail, frame(8, 8), SCAN))?.bytes).toEqual(file(frame(8, 8), SCAN));
  });

  it('skips padding before a marker', () => {
    const input = file(jfif, [0xff, 0xff], frame(8, 8), SCAN);
    expect(cleanJpeg(input)?.bytes).toEqual(file(jfif, frame(8, 8), SCAN));
  });

  it.each([
    ['nothing', []],
    ['a PNG', [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]],
    ['a WebP', [...new TextEncoder().encode('RIFF\0\0\0\0WEBP')]],
    ['HTML after the magic bytes', [0xff, 0xd8, 0xff, ...new TextEncoder().encode('<script>')]],
    ['only the start marker', [0xff, 0xd8]],
    ['no frame', [...file(jfif, SCAN)]],
    ['no scan', [...file(jfif, frame(8, 8))]],
    ['two frames', [...file(frame(8, 8), frame(9, 9), SCAN)]],
    ['a frame of zero size', [...file(frame(0, 8), SCAN)]],
    ['a frame too short for its size', [...file(segment(0xc0, [8, 0]), SCAN)]],
    ['a lossless frame', [...file(frame(8, 8, 0xc3), SCAN)]],
    ['a segment longer than the file', [0xff, 0xd8, 0xff, 0xdb, 0xff, 0xff, 1]],
    ['a segment shorter than its length field', [0xff, 0xd8, 0xff, 0xdb, 0, 1, 0xff, 0xd9]],
    ['bytes between segments', [...file(jfif, [1, 2, 3], frame(8, 8), SCAN)]],
  ])('refuses %s', (_name, bytes) => {
    expect(cleanJpeg(Uint8Array.from(bytes))).toBeNull();
  });

  it('refuses a file cut at any byte', () => {
    const whole = testJpeg({ exif: true });
    for (let length = 0; length < whole.length; length += 1) {
      expect(cleanJpeg(whole.subarray(0, length)), `cut at ${length}`).toBeNull();
    }
  });

  it('never throws and never keeps EXIF, whichever byte is damaged', () => {
    const whole = testJpeg({ exif: true });
    for (let index = 0; index < whole.length; index += 1) {
      for (const value of [0x00, 0xff, 0xd9, 0xe1]) {
        const damaged = whole.slice();
        damaged[index] = value;
        const clean = cleanJpeg(damaged);
        // Only inside the entropy-coded data may the damage go unnoticed.
        if (clean) expect(textOf(clean.bytes)).not.toContain('Exif\0\0MM');
      }
    }
  });
});
