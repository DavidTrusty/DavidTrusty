/** Unit tests for pure app logic (no device APIs). Screen behaviour is covered by e2e/. */
module.exports = {
  preset: 'jest-expo',
  testMatch: ['**/src/__tests__/**/*.test.ts?(x)'],
  moduleNameMapper: { '^@/(.*)$': '<rootDir>/src/$1', '^@react-native-async-storage/async-storage$': '@react-native-async-storage/async-storage/jest/async-storage-mock' },
  transformIgnorePatterns: ['node_modules/(?!((jest-)?react-native|@react-native(-community)?|expo(nent)?|@expo(nent)?/.*|@expo-google-fonts/.*|react-navigation|@react-navigation/.*|react-native-svg|@khgopay/.*|@noble/.*|i18next|react-i18next))'],
};
