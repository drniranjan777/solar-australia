import { Throttle } from '@nestjs/throttler';
import { config } from '../../config/env';

/**
 * In-memory burst guard (per client IP and minute) on public credential endpoints. The configurable,
 * instance-shared limit (security.signInAttemptsPerMinute, auth_throttles) is applied by the services.
 */
export const CredentialThrottle = () => Throttle({ default: { limit: () => config().AUTH_THROTTLE_LIMIT, ttl: 60_000 } });
