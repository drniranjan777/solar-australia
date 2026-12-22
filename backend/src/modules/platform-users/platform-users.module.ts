import { Module } from '@nestjs/common';
import { PlatformUsersController } from './platform-users.controller';
import { PlatformUsersService } from './platform-users.service';

/**
 * platform-users feature module (docs/MODULES.md): UI-03 Users & access — platform team invitations,
 * roles, MFA reset, session revocation, suspension — plus /platform/roles and /platform/users/approvers.
 * Invitations, MFA reset and sessions are delegated to the global AuthModule services.
 */
@Module({
  controllers: [PlatformUsersController],
  providers: [PlatformUsersService],
  exports: [PlatformUsersService],
})
export class PlatformUsersModule {}
