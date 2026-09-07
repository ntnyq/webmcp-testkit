const config = {
  injectGlobals: false,
  testEnvironment: 'node',
  testMatch: [
    '<rootDir>/tests/jest/**/*.test.mjs',
    '<rootDir>/examples/jest/**/*.test.mjs',
  ],
  transform: {},
}

export default config
