import type pg from 'pg';
import { inSystemTransaction } from './db.ts';
import { SEED_PRODUCTS } from './products.data.ts';

/**
 * Upserts the catalogue by SKU: a second run changes nothing, and an image an
 * admin uploaded later (image_url) is kept. Returns the number of models.
 */
export async function seedProducts(client: pg.ClientBase): Promise<number> {
  await inSystemTransaction(client, async () => {
    for (const p of SEED_PRODUCTS) {
      await client.query(
        `insert into public.products
           (brand, model, colorway, primary_color, category, gender, sku, release_date)
         values ($1, $2, $3, $4, $5::public.product_category, $6::public.product_gender, $7, $8::date)
         on conflict (sku) do update set
           brand = excluded.brand, model = excluded.model, colorway = excluded.colorway,
           primary_color = excluded.primary_color, category = excluded.category,
           gender = excluded.gender, release_date = excluded.release_date, updated_at = now()
         where (products.brand, products.model, products.colorway, products.primary_color,
                products.category, products.gender, products.release_date)
           is distinct from (excluded.brand, excluded.model, excluded.colorway, excluded.primary_color,
                             excluded.category, excluded.gender, excluded.release_date)`,
        [p.brand, p.model, p.colorway, p.primaryColor, p.category, p.gender, p.sku, p.releaseDate],
      );
    }
  });
  return SEED_PRODUCTS.length;
}
