#!/usr/bin/env node
/*
 * Runs Jest with Node's VM modules enabled. PGlite (the in-process PostgreSQL
 * used by the test suites) loads its WebAssembly runtime through a dynamic
 * import(), which Jest only allows when Node runs with --experimental-vm-modules.
 */
const { spawnSync } = require('node:child_process');

const result = spawnSync(
  process.execPath,
  ['--experimental-vm-modules', '--disable-warning=ExperimentalWarning', require.resolve('jest/bin/jest'), ...process.argv.slice(2)],
  { stdio: 'inherit' },
);
process.exit(result.status ?? 1);
