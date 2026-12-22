/** Helpers shared by the seed CLIs (run with ts-node from backend/). */
import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { config } from '../config/env';
import type { EnvLike } from '../database/seed/demo/guard';

/** Loads backend/.env (through config()) and returns the effective environment for the guards. */
export function loadEnv(): EnvLike {
  const cfg = config();
  return { ...process.env, NODE_ENV: cfg.NODE_ENV, APP_ENV: cfg.APP_ENV };
}

/** Keeps CLI output readable: Nest logs only warnings and errors. */
export function quietNestLogs(): void {
  Logger.overrideLogger(['error', 'warn']);
}

export const print = (message: string): void => {
  // eslint-disable-next-line no-console
  console.log(message);
};

export const printError = (message: string): void => {
  // eslint-disable-next-line no-console
  console.error(message);
};

/** Runs a CLI entry point and exits non-zero on failure. */
export function runCli(main: () => Promise<void>): void {
  main().then(
    () => process.exit(0),
    (err: unknown) => {
      const e = err as Error & { cause?: { message?: string } };
      printError(e?.name === 'DevToolRefusedError' ? `Refused: ${e.message}` : `Failed: ${e?.cause?.message ?? e?.message ?? String(err)}`);
      if (e?.name !== 'DevToolRefusedError' && e?.stack && process.env.SEED_DEBUG === 'true') printError(e.stack);
      process.exit(1);
    },
  );
}

export function hasFlag(args: string[], flag: string): boolean {
  return args.includes(flag);
}
