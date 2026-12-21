/**
 * CI check (plan.md M0.7): every native dependency of apps/mobile is a module
 * included in Expo Go. A package counts as native when it ships an Expo module
 * config, Android or iOS sources, a podspec or a react-native.config.js.
 *
 *   node scripts/check-expo-go.ts
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { findPackageJSON } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expoGoViolations, type Dependency } from './expo-go.ts';

const mobileDir = join(import.meta.dirname, '..', 'apps', 'mobile');
const base = pathToFileURL(join(mobileDir, 'package.json')).href;

function readJson(path: string): Record<string, unknown> {
  return JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
}

function isNative(packageDir: string): boolean {
  const markers = ['expo-module.config.json', 'android', 'ios', 'react-native.config.js'];
  return (
    markers.some((marker) => existsSync(join(packageDir, marker))) ||
    readdirSync(packageDir).some((file) => file.endsWith('.podspec'))
  );
}

const manifest = readJson(join(mobileDir, 'package.json'));
const names = Object.keys(manifest.dependencies ?? {});
const expoPackageJson = findPackageJSON('expo', base);
if (!expoPackageJson) throw new Error('expo is not installed');
const sdkModules = readJson(join(dirname(expoPackageJson), 'bundledNativeModules.json'));

const dependencies: Dependency[] = names.map((name) => {
  const packageJson = findPackageJSON(name, base);
  if (!packageJson) throw new Error(`${name} is not installed`);
  return {
    name,
    native: isNative(dirname(packageJson)),
    versionedBySdk: name === 'expo' || name in sdkModules,
  };
});

const violations = expoGoViolations(dependencies);
const native = dependencies.filter((d) => d.native).map((d) => d.name);
console.log(`${native.length} native dependencies, all checked against Expo Go: ${native.join(', ')}`);
if (violations.length > 0) {
  for (const violation of violations) console.error(`NOT IN EXPO GO ${violation}`);
  process.exitCode = 1;
}
