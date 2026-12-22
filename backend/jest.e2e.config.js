/**
 * End-to-end tests: boot the full Nest application against an in-memory PGlite
 * database (real PostgreSQL semantics, no server required), apply every
 * migration, seed reference data and exercise the HTTP API with supertest.
 */
module.exports = {
  rootDir: '.',
  testEnvironment: 'node',
  moduleFileExtensions: ['ts', 'js', 'json'],
  testMatch: ['<rootDir>/test/**/*.e2e-spec.ts'],
  transform: { '^.+\\.ts$': ['ts-jest', { tsconfig: 'tsconfig.spec.json' }] },
  testTimeout: 120000,
};
