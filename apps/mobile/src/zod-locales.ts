// Metro bundles every module it reaches (no tree shaking), and zod's root
// re-exports all its locales as `z.locales` (≈ 270 KiB of JS). The app never
// shows zod's messages to users (Czech texts come from the screens), so
// metro.config.js resolves zod's locale index to the English locale alone.
export { default as en } from 'zod/v4/locales/en.js';
