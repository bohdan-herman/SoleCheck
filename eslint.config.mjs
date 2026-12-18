import { defineConfig } from 'eslint/config';
import { ignores, typescript } from './eslint.shared.mjs';

export default defineConfig([ignores, ...typescript(import.meta.dirname)]);
