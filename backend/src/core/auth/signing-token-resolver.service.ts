import { Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { SigningPrincipal } from '../../common/context/request-context';
import { SigningTokenResolver } from '../../common/auth/tokens';
import { UnauthenticatedError } from '../../common/errors/app-errors';
import { sha256Hex } from '../../common/utils/crypto';
import { DbService } from '../../database/db.service';
import { signatureRequests, signingTokens } from '../../database/schema';

/**
 * Validates customer signing links (BRD p10, p13: a separate restricted session
 * that exposes only the declaration being signed). Only the SHA-256 hash of a
 * token is stored. Messages never reveal job or customer details, so an
 * expired or replaced link cannot be used to probe for data (BRD p11).
 */
@Injectable()
export class SigningTokenResolverService implements SigningTokenResolver {
  constructor(private readonly db: DbService) {}

  async resolve(rawToken: string): Promise<SigningPrincipal> {
    if (!/^[A-Za-z0-9_-]{32,128}$/.test(rawToken)) throw invalid();
    return this.db.systemTx(async (tx) => {
      const [token] = await tx.select().from(signingTokens).where(eq(signingTokens.tokenHash, sha256Hex(rawToken))).limit(1);
      if (!token) throw invalid();
      if (token.revokedAt) {
        throw new UnauthenticatedError('This signing link has been replaced or cancelled. Ask your installer to send a new link.', 'SIGNING_LINK_REVOKED');
      }
      const [request] = await tx.select().from(signatureRequests).where(eq(signatureRequests.id, token.signatureRequestId)).limit(1);
      if (!request) throw invalid();
      if (request.status === 'invalidated' || request.status === 'cancelled') {
        throw new UnauthenticatedError('This signing link has been replaced or cancelled. Ask your installer to send a new link.', 'SIGNING_LINK_REVOKED');
      }
      // A signed request stays readable through its link so the signer can see the confirmation.
      if (token.expiresAt <= new Date() && request.status !== 'signed') {
        throw new UnauthenticatedError('This signing link has expired. Ask your installer to send a new link.', 'SIGNING_LINK_EXPIRED');
      }
      return { signatureRequestId: request.id, tokenId: token.id, companyId: request.companyId, jobId: request.jobId };
    });
  }
}

function invalid(): UnauthenticatedError {
  return new UnauthenticatedError('This signing link is not valid. Check the link or ask your installer to send a new one.', 'SIGNING_TOKEN_INVALID');
}
