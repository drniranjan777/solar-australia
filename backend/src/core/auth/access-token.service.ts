import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AccessTokenClaims } from '../../common/auth/tokens';
import { config } from '../../config/env';

export interface IssuedAccessToken {
  accessToken: string;
  /** Seconds until the access token expires. */
  expiresIn: number;
}

/**
 * Issues the short-lived access JWT. It carries identifiers only; permissions
 * are re-read from the database on every request by the ActorResolver.
 */
@Injectable()
export class AccessTokenService {
  constructor(private readonly jwt: JwtService) {}

  async issue(claims: Omit<AccessTokenClaims, 'typ'>): Promise<IssuedAccessToken> {
    const expiresIn = config().JWT_ACCESS_TTL_SECONDS;
    const accessToken = await this.jwt.signAsync({ ...claims, typ: 'access' } satisfies AccessTokenClaims, { expiresIn });
    return { accessToken, expiresIn };
  }
}
