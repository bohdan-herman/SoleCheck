import { PrimaryColor, ProductCategory, ProductGender, ProductInput } from '@solecheck/contracts';
import { describe, expect, it } from 'vitest';
import { SEED_PRODUCTS } from './products.data.ts';

describe('catalogue seed data (plan.md M0.6)', () => {
  it('has about 50 models', () => {
    expect(SEED_PRODUCTS.length).toBeGreaterThanOrEqual(45);
    expect(SEED_PRODUCTS.length).toBeLessThanOrEqual(60);
  });

  it('has unique SKUs (case-insensitive)', () => {
    const skus = SEED_PRODUCTS.map((p) => p.sku.toUpperCase());
    expect(new Set(skus).size).toBe(skus.length);
  });

  it('uses only the enum values of api.yaml for colour, category and gender', () => {
    for (const p of SEED_PRODUCTS) {
      expect(PrimaryColor.options, p.sku).toContain(p.primaryColor);
      expect(ProductCategory.options, p.sku).toContain(p.category);
      expect(ProductGender.options, p.sku).toContain(p.gender);
    }
  });

  it('passes the admin product input rules (lengths, SKU pattern, ISO date)', () => {
    for (const p of SEED_PRODUCTS) expect(ProductInput.safeParse(p).error, p.sku).toBeUndefined();
  });

  it('covers the brands of plan.md M0.6', () => {
    const brands = new Set(SEED_PRODUCTS.map((p) => p.brand));
    for (const brand of [
      'Nike',
      'Jordan',
      'Adidas',
      'New Balance',
      'Asics',
      'Puma',
      'Converse',
      'Vans',
      'Salomon',
    ]) {
      expect(brands, brand).toContain(brand);
    }
  });
});
