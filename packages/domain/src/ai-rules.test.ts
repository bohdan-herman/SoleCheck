import { describe, expect, it } from 'vitest';
import {
  decideAiCheck,
  DEFECT_CODES,
  DEFECT_LABELS_CS,
  isNeutralCzech,
  normalizeLabelSku,
  publicAiText,
  storedAuthenticityPct,
  type AiAnswer,
} from './ai-rules.ts';
import { PHOTO_ANGLES } from './state-machines.ts';

const RULES = { sku: 'DD1391-100', thresholdPct: 90 };
const angles: AiAnswer['angles'] = PHOTO_ANGLES.map((angle) => ({ angle, status: 'ok' }));
const GOOD: AiAnswer = { authenticityPct: 96, verdict: 'ok', labelSkuRead: 'DD1391-100', angles };

const reason = (change: Partial<AiAnswer>, rules = RULES) =>
  decideAiCheck({ ...GOOD, ...change }, rules).reviewReason;

describe('decideAiCheck', () => {
  it('publishes only a clean answer', () => {
    expect(decideAiCheck(GOOD, RULES)).toEqual({ verdict: 'ok', reviewReason: null });
  });

  it.each([
    [89.99, 'low_authenticity'],
    [89.999999, 'low_authenticity'],
    [90, null],
    [90.01, null],
    [0, 'low_authenticity'],
    [Number.NaN, 'low_authenticity'],
  ])('%d %% with a threshold of 90 → %s', (authenticityPct, expected) => {
    expect(reason({ authenticityPct })).toBe(expected);
  });

  it('follows the configured threshold', () => {
    expect(reason({ authenticityPct: 96 }, { ...RULES, thresholdPct: 97 })).toBe('low_authenticity');
    expect(reason({ authenticityPct: 80 }, { ...RULES, thresholdPct: 80 })).toBeNull();
  });

  it.each([
    ['', null],
    ['  ', null],
    [' - / ', null],
    [null, null],
    ['dd1391 100', null],
    ['DD1391/100', null],
    ['DD1391–100', null],
    ['DD1391-101', 'sku_mismatch'],
    ['DD1391', 'sku_mismatch'],
  ])('SKU read as %j → %s', (labelSkuRead, expected) => {
    expect(reason({ labelSkuRead })).toBe(expected);
  });

  it('makes a verdict suspicious when the label shows another SKU', () => {
    expect(decideAiCheck({ ...GOOD, labelSkuRead: 'XX' }, RULES)).toEqual({
      verdict: 'suspicious',
      reviewReason: 'sku_mismatch',
    });
  });

  it('never publishes a doubtful verdict, however sure the percentage', () => {
    expect(reason({ verdict: 'suspicious', authenticityPct: 100 })).toBe('suspicious');
    expect(reason({ verdict: 'fake', authenticityPct: 100 })).toBe('fake');
  });

  it('sends an unusable, a missing or a doubled photo to review, a merely weak one not', () => {
    const first = (status: 'warn' | 'unusable') => angles.map((a, i) => (i === 0 ? { ...a, status } : a));
    expect(reason({ angles: first('unusable') })).toBe('unusable_photo');
    expect(reason({ angles: first('warn') })).toBeNull();
    expect(reason({ angles: angles.slice(1) })).toBe('unusable_photo');
    expect(reason({ angles: [...angles.slice(1), { angle: 'toe', status: 'ok' }] })).toBe('unusable_photo');
  });

  it('names the most serious of several reasons', () => {
    const bad = { authenticityPct: 1, labelSkuRead: 'XX', angles: [] };
    expect(reason({ ...bad, verdict: 'fake' })).toBe('fake');
    expect(reason({ ...bad, verdict: 'suspicious' })).toBe('sku_mismatch');
    expect(reason({ ...bad, labelSkuRead: null })).toBe('unusable_photo');
  });
});

describe('isNeutralCzech', () => {
  it.each([
    'Je to podvod.',
    'PODVODNÝ kus',
    'Padělek',
    'Vypadá jako padelek',
    'Falešné logo',
    'FAKE',
    'Jde o repliku',
    'napodobenina',
    'counterfeit',
    'pad\u00ADělek',
    'pad\u200Bělek',
    'p\u043Edvod',
    'Sole separation on the heel',
    'Stitching is clean',
    'Плохое состояние',
  ])('hides %j', (text) => {
    expect(isNeutralCzech(text)).toBe(false);
    expect(publicAiText(text)).toBeNull();
  });

  it.each([
    'Pár je v dobrém stavu, na patě je lehké opotřebení.',
    'Štítek je čitelný, prošití rovnoměrné.',
    'Fotka je rozmazaná. Kód DD1391-100, velikost 43.',
  ])('shows %j', (text) => {
    expect(publicAiText(` ${text} `)).toBe(text);
  });

  it('has nothing to show for an empty text', () => {
    expect([publicAiText(''), publicAiText('  '), publicAiText(null), publicAiText(undefined)]).toEqual([
      null,
      null,
      null,
      null,
    ]);
  });
});

describe('the rest of the normalisation', () => {
  it('has a neutral Czech label for every defect code', () => {
    expect(Object.keys(DEFECT_LABELS_CS).sort()).toEqual([...DEFECT_CODES].sort());
    for (const label of Object.values(DEFECT_LABELS_CS)) expect(publicAiText(label)).toBe(label);
  });

  it('keeps what was read on the label, or null', () => {
    expect(normalizeLabelSku(' DD1391 100 ')).toBe('DD1391 100');
    expect(normalizeLabelSku('')).toBeNull();
  });

  it.each([
    [89.996, 89.99],
    [89.99, 89.99],
    [90, 90],
    [57.29, 57.29],
    [0, 0],
    [100, 100],
  ])('stores %d as %d', (pct, stored) => {
    expect(storedAuthenticityPct(pct)).toBe(stored);
  });
});
