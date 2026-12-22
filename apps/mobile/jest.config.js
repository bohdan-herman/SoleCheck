/** jest-expo with pnpm's nested node_modules (docs.expo.dev/develop/unit-testing). */
module.exports = {
  preset: 'jest-expo',
  // Picks the JS build of Reanimated and Worklets, which have no native side under Jest.
  resolver: 'react-native-reanimated/jest/resolver',
  setupFilesAfterEnv: ['<rootDir>/jest.setup.js'],
  testMatch: ['<rootDir>/src/**/*.test.ts?(x)'],
  moduleNameMapper: {
    // The package's `import` condition is an .mjs build Jest cannot run as CommonJS; use its CJS build.
    '^lucide-react-native$': '<rootDir>/node_modules/lucide-react-native/dist/cjs/lucide-react-native.js',
    '^lucide-react-native/icons/(.*)$': '<rootDir>/node_modules/lucide-react-native/dist/cjs/icons/$1.js',
    // Gesture Handler binds to the UI runtime, which the JS build of Worklets does not have.
    '^\\./installUIRuntimeBindings$':
      '<rootDir>/node_modules/react-native-gesture-handler/src/handlers/gestures/installUIRuntimeBindings.web.ts',
  },
  transformIgnorePatterns: [
    'node_modules/(?!(?:.pnpm/)?((jest-)?react-native|@react-native(-community)?|expo(nent)?|@expo(nent)?/.*|@expo-google-fonts/.*|@shopify|react-navigation|@react-navigation/.*|standard-navigation))',
  ],
};
