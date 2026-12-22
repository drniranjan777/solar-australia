import { Module } from '@nestjs/common';
import { RolesModule } from '../roles/roles.module';
import { CredentialsService } from './credentials.service';
import { TeamController } from './team.controller';
import { TeamJobs } from './team.jobs';
import { TeamService } from './team.service';
import { UploadsController } from './uploads.controller';
import { UploadsService } from './uploads.service';

/**
 * team feature module (docs/MODULES.md row 20): /team/members, invitations, credentials (T04) and
 * /files/uploads for credential documents (C24, C25, UI-CA-04). Uses the auth module's
 * InvitationsService, AccountService and StepUpService (global) and RolesModule's RoleRulesService.
 */
@Module({
  imports: [RolesModule],
  controllers: [TeamController, UploadsController],
  providers: [TeamService, CredentialsService, UploadsService, TeamJobs],
  exports: [CredentialsService],
})
export class TeamModule {}
