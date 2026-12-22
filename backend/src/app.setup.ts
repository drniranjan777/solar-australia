import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { config } from './config/env';

/**
 * HTTP-level configuration shared by main.ts and the e2e test harness, so the
 * tests exercise the same prefix, CORS, cookies and security headers.
 */
export function configureApp(app: NestExpressApplication): void {
  const cfg = config();
  // req.ip feeds every per-IP limit, so X-Forwarded-For is trusted only as configured (TRUST_PROXY).
  app.set('trust proxy', trustProxySetting(cfg.TRUST_PROXY));
  app.disable('x-powered-by');
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'https:'],
          connectSrc: ["'self'"],
          frameAncestors: ["'none'"],
        },
      },
      crossOriginResourcePolicy: { policy: 'same-site' },
    }),
  );
  app.use(cookieParser());
  app.enableCors({
    origin: (origin, callback) => callback(null, !origin || cfg.CORS_ORIGINS.includes(origin)),
    credentials: true,
    exposedHeaders: ['x-request-id', 'content-disposition', 'etag'],
    maxAge: 600,
  });
  app.setGlobalPrefix(cfg.API_PREFIX);
  app.enableShutdownHooks();
}

/**
 * Parses TRUST_PROXY for Express: `false`/empty → do not trust X-Forwarded-For; a whole number → that
 * many proxy hops (1 behind a single AWS ALB); otherwise a comma-separated list of proxy addresses/CIDRs.
 * `true` (trust every hop) is refused because any client could then choose its own IP.
 */
export function trustProxySetting(value: string): boolean | number | string[] {
  const v = value.trim().toLowerCase();
  if (v === '' || v === 'false' || v === '0') return false;
  if (v === 'true') throw new Error('TRUST_PROXY=true lets any client choose its IP; set the hop count or proxy CIDRs instead');
  if (/^\d+$/.test(v)) return Number(v);
  return value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}
