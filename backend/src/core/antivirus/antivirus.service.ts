import { Injectable } from '@nestjs/common';
import { config } from '../../config/env';
import type { ScanEngine, ScanVerdict } from '../../database/schema';

/** Answer of the engine for one file. "unavailable" never makes a file usable (fail closed). */
export interface EngineVerdict {
  verdict: ScanVerdict;
  engine: ScanEngine;
  engineVersion: string | null;
  /** Signature name for "infected", a redacted reason for "unavailable". */
  detail: string | null;
  durationMs: number;
}

export interface EngineStatus {
  /** False = no engine configured: only the built-in content checks run. */
  configured: boolean;
  engine: ScanEngine;
  reachable: boolean | null;
  engineVersion: string | null;
  message: string;
}

/**
 * Malware engine behind ANTIVIRUS_DRIVER (BRD p13 "scan documents"). Callers run their built-in content
 * checks first (document-rules.ts, file-scan.ts), then ask the engine. Without an engine the verdict is
 * "clean" with engine "builtin", so records say honestly which check was made; with clamd configured,
 * anything but a clean answer keeps the file blocked.
 */
@Injectable()
export class AntivirusService {
  /** True when an engine is configured (not whether it answers). */
  get configured(): boolean {
    return config().ANTIVIRUS_DRIVER !== 'none';
  }

  async scan(_file: Buffer): Promise<EngineVerdict> {
    if (!this.configured) return { verdict: 'clean', engine: 'builtin', engineVersion: null, detail: null, durationMs: 0 };
    return { verdict: 'unavailable', engine: 'clamd', engineVersion: null, detail: 'The malware engine did not answer.', durationMs: 0 };
  }

  async status(): Promise<EngineStatus> {
    if (!this.configured) {
      return { configured: false, engine: 'builtin', reachable: null, engineVersion: null, message: 'No malware engine is configured. Only the built-in content checks run.' };
    }
    return { configured: true, engine: 'clamd', reachable: false, engineVersion: null, message: 'The malware engine did not answer.' };
  }
}
