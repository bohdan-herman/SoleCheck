import { z } from 'zod';
import { PrimaryColor, ProductCategory, ProductGender } from './common.ts';

const IsoDate = z.iso.date();

/** api.yaml `ProductInput`: a catalogue model as an admin creates it (AD8) and the seed writes it. */
export const ProductInput = z.strictObject({
  brand: z.string().min(1).max(50),
  model: z.string().min(1).max(100),
  colorway: z.string().min(1).max(100),
  primaryColor: PrimaryColor,
  category: ProductCategory,
  gender: ProductGender,
  sku: z
    .string()
    .min(3)
    .max(30)
    .regex(/^[A-Za-z0-9 -]+$/),
  releaseDate: IsoDate.nullable().optional(),
});
export type ProductInput = z.infer<typeof ProductInput>;
