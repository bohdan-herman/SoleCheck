import { describe, expect, it } from '@jest/globals';
import { listingDetail } from '../../test/listings';
import {
  detailsPatch,
  draftHint,
  formOf,
  groupedPrice,
  missingFields,
  nextStep,
  priceDigits,
  priceOf,
  sizeOf,
  type DetailsForm,
} from './draft';

const FILLED: DetailsForm = {
  sizeEu: 43,
  otherSize: null,
  condition: 'used',
  price: '5890',
  description: '',
};
const EMPTY = { sizeEu: null, condition: null, priceCzk: null };
const DETAILS = { sizeEu: 43, condition: 'used', priceCzk: 5890 } as const;

describe('where a draft goes on', () => {
  it.each([
    [EMPTY, 0, 'details', 'Chybí 6 fotek'],
    [EMPTY, 6, 'details', 'Chybí velikost, stav nebo cena'],
    [DETAILS, 4, 'photos', 'Chybí 2 fotky'],
    [DETAILS, 5, 'photos', 'Chybí 1 fotka'],
    [DETAILS, 6, 'summary', 'Připraveno k odeslání'],
  ])('%j with %d photos → %s, «%s»', (details, photos, step, hint) => {
    expect(nextStep(details, photos)).toBe(step);
    expect(draftHint(details, photos)).toBe(hint);
  });
});

describe('the form of P2', () => {
  it('names what is missing in the order of the screen', () => {
    expect(missingFields({ ...FILLED, sizeEu: null, condition: null, price: '' })).toEqual([
      'size',
      'condition',
      'price',
    ]);
    expect(missingFields(FILLED)).toEqual([]);
  });

  it.each([
    ['42,5', 42.5],
    ['52', 52],
    ['16', 16],
    ['15,5', null],
    ['52,5', null],
    ['42,3', null],
    ['', null],
    ['abc', null],
  ])('reads «Jiná velikost» %j as %s', (otherSize, size) => {
    expect(sizeOf({ ...FILLED, otherSize })).toBe(size);
  });

  it.each([
    ['99', null],
    ['100', 100],
    ['500000', 500_000],
    ['500001', null],
    ['', null],
  ])('takes the price %j as %s', (price, czk) => {
    expect(priceOf({ ...FILLED, price })).toBe(czk);
  });

  it('groups the price while typing and drops everything but digits', () => {
    expect(groupedPrice(priceDigits('005 890 Kč'))).toBe('5\u00a0890');
    expect(priceDigits('12345678')).toBe('123456');
    expect(groupedPrice('')).toBe('');
  });

  it('puts a size outside the grid into «Jiná velikost»', () => {
    expect(formOf(listingDetail({ sizeEu: 33.5 }))).toMatchObject({ sizeEu: null, otherSize: '33,5' });
    expect(formOf(listingDetail({ sizeEu: null }))).toMatchObject({ sizeEu: null, otherSize: null });
  });

  it('sends only what changed and is valid', () => {
    const listing = listingDetail({ description: 'Popis' });
    expect(detailsPatch(listing, formOf(listing))).toBeNull();
    expect(detailsPatch(listing, { ...formOf(listing), price: '6000', description: '  ' })).toEqual({
      priceCzk: 6000,
      description: null,
    });
    expect(detailsPatch(listing, { ...formOf(listing), price: '5' })).toBeNull();
  });
});
