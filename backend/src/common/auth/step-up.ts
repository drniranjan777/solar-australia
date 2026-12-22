import { applyDecorators, CanActivate, ExecutionContext, Injectable, SetMetadata, UseGuards } from '@nestjs/common';
import { ApiForbiddenResponse } from '@nestjs/swagger';
import { eq } from 'drizzle-orm';
import { DbService } from '../../database/db.service';
import type { Tx } from '../../database/db.types';
import { platformSettings, sessions } from '../../database/schema';
import { settingDefault } from '../../database/seed/reference/platform-settings';
import { Actor, RequestContext } from '../context/request-context';
import { ForbiddenError, UnauthenticatedError } from '../errors/app-errors';

/**
 * Step-up authentication (docs/contracts/auth.md): sensitive platform and company actions need an OTP
 * confirmed with POST /auth/step-up within the last `security.stepUpMinutes` (default 10). Otherwise the
 * API answers 403 STEP_UP_REQUIRED and the web client opens "Confirm it's you", steps up and retries.
 *
 *   @RequirePermissions('platform.settings.manage')
 *   @RequireStepUp()
 *   @Patch('settings') update(...) {}
 *
 * Services that decide at runtime (e.g. only when a factor already exists) call
 * `StepUpService.assert()` instead.
 */
export const STEP_UP_REQUIRED = 'auth:stepUpRequired';
export const STEP_UP_SETTING = 'security.stepUpMinutes';

export interface StepUpState {
  /** Last confirmed step-up of the session, or null. */
  stepUpAt: Date | null;
  /** When the current step-up lapses (null when none is active). */
  stepUpUntil: Date | null;
  stepUpMinutes: number;
  active: boolean;
}

/** Reads security.stepUpMinutes (falls back to the registry default). */
export async function stepUpMinutes(tx: Tx): Promise<number> {
  const [row] = await tx.select({ value: platformSettings.value }).from(platformSettings).where(eq(platformSettings.key, STEP_UP_SETTING)).limit(1);
  const value = row?.value;
  return typeof value === 'number' && value > 0 ? value : settingDefault<number>(STEP_UP_SETTING);
}

/** Step-up state of a session, read on the given transaction. */
export async function readStepUpState(tx: Tx, sessionId: string, now = new Date()): Promise<StepUpState> {
  const minutes = await stepUpMinutes(tx);
  const [session] = await tx.select({ stepUpAt: sessions.stepUpAt }).from(sessions).where(eq(sessions.id, sessionId)).limit(1);
  const stepUpAt = session?.stepUpAt ?? null;
  const until = stepUpAt ? new Date(stepUpAt.getTime() + minutes * 60_000) : null;
  const active = !!until && until.getTime() > now.getTime();
  return { stepUpAt, stepUpUntil: active ? until : null, stepUpMinutes: minutes, active };
}

export function stepUpRequiredError(minutes: number): ForbiddenError {
  return new ForbiddenError("Confirm it's you to continue.", 'STEP_UP_REQUIRED', { stepUpMinutes: minutes });
}

/** Injectable check for services: throws 403 STEP_UP_REQUIRED unless the actor's session stepped up recently. */
@Injectable()
export class StepUpService {
  constructor(private readonly db: DbService) {}

  async state(actor: Actor = RequestContext.requireActor()): Promise<StepUpState> {
    return this.db.tx((tx) => readStepUpState(tx, actor.sessionId));
  }

  async assert(actor: Actor = RequestContext.requireActor()): Promise<void> {
    const state = await this.state(actor);
    if (!state.active) throw stepUpRequiredError(state.stepUpMinutes);
  }
}

/** Route guard behind @RequireStepUp(); runs after the global AuthGuard has set the actor. */
@Injectable()
export class StepUpGuard implements CanActivate {
  constructor(private readonly db: DbService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const actor = RequestContext.actor();
    if (!actor) throw new UnauthenticatedError();
    const state = await this.db.tx((tx) => readStepUpState(tx, actor.sessionId));
    if (!state.active) throw stepUpRequiredError(state.stepUpMinutes);
    return true;
  }
}

/**
 * Marks a handler (or controller) as a sensitive action that needs a recent step-up. Combine it with the
 * route's permission declaration; it does not replace @RequirePermissions()/@AuthenticatedOnly().
 */
export const RequireStepUp = () =>
  applyDecorators(
    SetMetadata(STEP_UP_REQUIRED, true),
    UseGuards(StepUpGuard),
    ApiForbiddenResponse({ description: 'STEP_UP_REQUIRED: confirm an OTP with POST /auth/step-up and retry.' }),
  );
