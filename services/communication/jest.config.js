/** @type {import('ts-jest/dist/types').InitialOptionsTsJest} */
module.exports = {
  preset: 'ts-jest',
  transform: {
    '^.+\\.js$': [
      'ts-jest',
      {
        tsconfig: {
          allowJs: true,
          module: 'commonjs',
          moduleResolution: 'node10',
        },
      },
    ],
  },
  // htmlparser2 and its dependencies ship only as ES modules
  transformIgnorePatterns: [
    '/node_modules/(?!(\\.pnpm/)?(htmlparser2|domhandler|domutils|domelementtype|dom-serializer|entities)[@/])',
  ],
  testEnvironment: 'node',
  modulePathIgnorePatterns: ['<rootDir>/build/'],
  extensionsToTreatAsEsm: ['.d.ts, .ts'],
  setupFiles: ['<rootDir>/.jest/env.ts'],
  setupFilesAfterEnv: ['<rootDir>/.jest/teardown-in-worker.ts'],
  maxWorkers: 1, // Run tests serially for database isolation
  globalSetup: '<rootDir>/.jest/migrate.ts',
  globalTeardown: '<rootDir>/.jest/teardown.ts',
}
