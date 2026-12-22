import { ApiProperty } from '@nestjs/swagger';
import { CREDENTIAL_TYPES } from '../../../database/schema';
import { ACCESS_SCOPES } from './roles.dto';

/** One grant of a role (C26 matrix row). */
export class RoleGrantResponse {
  @ApiProperty({ example: 'evidence.capture' })
  permission!: string;

  @ApiProperty({ enum: ACCESS_SCOPES })
  scope!: string;

  @ApiProperty()
  web!: boolean;

  @ApiProperty()
  app!: boolean;
}

/** C26 "Company roles" list item. */
export class RoleSummary {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ type: String, nullable: true, example: 'installer', description: 'System role code; null for custom roles.' })
  code!: string | null;

  @ApiProperty({ example: 'Installer' })
  name!: string;

  @ApiProperty({ type: String, nullable: true })
  description!: string | null;

  @ApiProperty({ type: String, nullable: true, example: 'hard-hat' })
  icon!: string | null;

  @ApiProperty({ enum: ['system', 'custom'] })
  kind!: string;

  @ApiProperty()
  isSystem!: boolean;

  @ApiProperty({ description: 'Active, invited and suspended members holding the role.' })
  memberCount!: number;

  @ApiProperty({ enum: ACCESS_SCOPES })
  accessScope!: string;

  @ApiProperty()
  webAccess!: boolean;

  @ApiProperty()
  appAccess!: boolean;

  @ApiProperty()
  permissionCount!: number;

  @ApiProperty({ description: 'The role grants a regulated signing permission (credential required).' })
  regulated!: boolean;

  @ApiProperty()
  rowVersion!: number;
}

/** C26 "Edit role" (GET /roles/:roleId). */
export class RoleDetail extends RoleSummary {
  @ApiProperty({ type: [RoleGrantResponse] })
  grants!: RoleGrantResponse[];

  @ApiProperty({ description: 'The caller may edit this role (custom role and roles.manage).' })
  canEdit!: boolean;

  @ApiProperty({ description: 'Custom role without members: "Delete role" is offered.' })
  canDelete!: boolean;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;
}

/** GET /permissions: the company-grantable catalogue (platform permissions never appear). */
export class PermissionCatalogueItem {
  @ApiProperty({ example: 'evidence.capture' })
  code!: string;

  @ApiProperty({ example: 'Evidence' })
  module!: string;

  @ApiProperty({ example: 'Capture site evidence' })
  label!: string;

  @ApiProperty()
  description!: string;

  @ApiProperty({ description: 'Can be granted in the web portal.' })
  supportsWeb!: boolean;

  @ApiProperty({ description: 'Can be granted in the field app.' })
  supportsApp!: boolean;

  @ApiProperty({ enum: ACCESS_SCOPES, isArray: true })
  scopes!: string[];

  @ApiProperty({ description: 'High-risk action, shown with a warning.' })
  sensitive!: boolean;

  @ApiProperty({ description: 'Regulated signing action: a verified credential and the job assignment are also required.' })
  regulated!: boolean;

  @ApiProperty({ enum: CREDENTIAL_TYPES, isArray: true, description: 'Credential types that satisfy a regulated permission.' })
  credentialTypes!: string[];

  @ApiProperty({ description: 'The caller holds this permission and may grant it (BRD p4).' })
  grantableByMe!: boolean;

  @ApiProperty({ enum: ACCESS_SCOPES, isArray: true, description: 'Scopes the caller may grant.' })
  grantableScopes!: string[];
}

export class EffectivePermissionItem {
  @ApiProperty()
  code!: string;

  @ApiProperty()
  label!: string;

  @ApiProperty({ enum: ACCESS_SCOPES })
  scope!: string;

  @ApiProperty()
  web!: boolean;

  @ApiProperty()
  app!: boolean;
}

/** One module group of the effective permissions (C25 right panel). */
export class EffectivePermissionGroup {
  @ApiProperty({ example: 'Jobs' })
  module!: string;

  @ApiProperty()
  allowed!: boolean;

  @ApiProperty({ example: 'View jobs (assigned jobs)' })
  summary!: string;

  @ApiProperty({ type: [EffectivePermissionItem] })
  permissions!: EffectivePermissionItem[];
}

export class EffectivePermissionsResponse {
  @ApiProperty({ type: [EffectivePermissionGroup] })
  groups!: EffectivePermissionGroup[];

  @ApiProperty({ description: 'At least one chosen role allows the web portal.' })
  webAvailable!: boolean;

  @ApiProperty({ description: 'At least one chosen role allows the field app.' })
  appAvailable!: boolean;

  @ApiProperty({ enum: CREDENTIAL_TYPES, isArray: true, description: 'Credentials the roles require (team.jobRoleCredentialRequirements).' })
  requiredCredentialTypes!: string[];

  @ApiProperty({ type: String, nullable: true, description: 'Why the roles can’t be held together (BRD p4-06), or null.' })
  combinationProblem!: string | null;
}
