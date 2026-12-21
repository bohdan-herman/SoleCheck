// Expo configures Metro for the pnpm monorepo itself (workspace packages,
// package exports such as @solecheck/design/tokens).
const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// zod's locale index, imported by its core and classic entry points, is
// replaced by the English locale alone (src/zod-locales.ts explains why).
const ZOD_LOCALES = path.join(__dirname, 'src/zod-locales.ts');
const ZOD_ENTRY = /[\\/]zod[\\/]v4[\\/](core|classic)[\\/][^\\/]+\.js$/;
const upstream = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === '../locales/index.js' && ZOD_ENTRY.test(context.originModulePath)) {
    return { type: 'sourceFile', filePath: ZOD_LOCALES };
  }
  return upstream
    ? upstream(context, moduleName, platform)
    : context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
