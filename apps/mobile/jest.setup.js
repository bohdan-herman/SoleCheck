/* global jest */
// Native parts of the libraries, replaced by the test doubles each of them ships.
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
require('react-native-gesture-handler/jestSetup');
require('@shopify/flash-list/jestSetup');
require('react-native-reanimated').setUpTests();
