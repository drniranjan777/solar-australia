import { Module } from '@nestjs/common';
import { RoleRulesService } from './role-rules.service';
import { RolesController } from './roles.controller';
import { RolesService } from './roles.service';

/**
 * roles feature module (docs/MODULES.md row 21): /roles CRUD, effective permissions and the
 * company-grantable /permissions catalogue (C26, C50). Exports RoleRulesService (grant rights and the
 * BRD p4-06 role-combination rules) for the team module.
 */
@Module({
  controllers: [RolesController],
  providers: [RolesService, RoleRulesService],
  exports: [RoleRulesService],
})
export class RolesModule {}
