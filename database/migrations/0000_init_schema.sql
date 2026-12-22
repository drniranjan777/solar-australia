CREATE TABLE "auth_throttles" (
	"key" text PRIMARY KEY NOT NULL,
	"scope" text NOT NULL,
	"user_id" uuid,
	"installation_id" text,
	"count" integer DEFAULT 0 NOT NULL,
	"window_started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"locked_until" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "auth_throttles_count_ck" CHECK ("auth_throttles"."count" >= 0),
	CONSTRAINT "auth_throttles_scope_enum" CHECK ("auth_throttles"."scope" in ('sign_in_device', 'sign_in_ip', 'invitation_ip', 'password_reset', 'step_up', 'sign_in_login', 'invitation_device', 'sms_send', 'password_check'))
);
--> statement-breakpoint
CREATE TABLE "auth_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"purpose" text NOT NULL,
	"user_id" uuid NOT NULL,
	"company_id" uuid,
	"membership_id" uuid,
	"surface" text,
	"client_app" text,
	"session_id" uuid,
	"token_hash" text,
	"code_hash" text,
	"channel" text,
	"target_email" text,
	"primary_admin" boolean DEFAULT false NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"accepted_device_id" uuid,
	"attempts" integer DEFAULT 0 NOT NULL,
	"locked_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"revoked_by" uuid,
	"revoked_reason" text,
	"metadata" jsonb,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "auth_tokens_secret_ck" CHECK ("auth_tokens"."token_hash" is not null or "auth_tokens"."code_hash" is not null),
	CONSTRAINT "auth_tokens_invitation_ck" CHECK ("auth_tokens"."purpose" not in ('invitation', 'platform_invitation') or ("auth_tokens"."token_hash" is not null and "auth_tokens"."code_hash" is not null)),
	CONSTRAINT "auth_tokens_company_invitation_ck" CHECK ("auth_tokens"."purpose" <> 'invitation' or ("auth_tokens"."company_id" is not null and "auth_tokens"."membership_id" is not null)),
	CONSTRAINT "auth_tokens_platform_invitation_ck" CHECK ("auth_tokens"."purpose" <> 'platform_invitation' or "auth_tokens"."company_id" is null),
	CONSTRAINT "auth_tokens_handoff_ck" CHECK ("auth_tokens"."purpose" <> 'handoff' or ("auth_tokens"."client_app" is not null and "auth_tokens"."session_id" is not null)),
	CONSTRAINT "auth_tokens_primary_admin_ck" CHECK (not "auth_tokens"."primary_admin" or "auth_tokens"."purpose" = 'invitation'),
	CONSTRAINT "auth_tokens_attempts_ck" CHECK ("auth_tokens"."attempts" >= 0),
	CONSTRAINT "auth_tokens_revoked_ck" CHECK (("auth_tokens"."revoked_at" is null) = ("auth_tokens"."revoked_reason" is null)),
	CONSTRAINT "auth_tokens_purpose_enum" CHECK ("auth_tokens"."purpose" in ('invitation', 'platform_invitation', 'password_reset', 'mfa_challenge', 'company_selection', 'handoff', 'mfa_enrolment', 'recovery_email_verification', 'email_change')),
	CONSTRAINT "auth_tokens_surface_enum" CHECK ("auth_tokens"."surface" in ('platform', 'company', 'field')),
	CONSTRAINT "auth_tokens_client_app_enum" CHECK ("auth_tokens"."client_app" in ('super-admin', 'company-admin')),
	CONSTRAINT "auth_tokens_channel_enum" CHECK ("auth_tokens"."channel" in ('email', 'sms', 'email_sms')),
	CONSTRAINT "auth_tokens_revoked_reason_enum" CHECK ("auth_tokens"."revoked_reason" in ('superseded', 'cancelled', 'member_removed', 'access_suspended', 'password_changed', 'security'))
);
--> statement-breakpoint
CREATE TABLE "companies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"legal_name" text NOT NULL,
	"trading_name" text NOT NULL,
	"abn" text,
	"status" text DEFAULT 'invited' NOT NULL,
	"status_changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"timezone" text DEFAULT 'Australia/Melbourne' NOT NULL,
	"state" text,
	"address_line" text,
	"suburb" text,
	"postcode" text,
	"contact_name" text,
	"contact_email" text,
	"contact_phone" text,
	"billing_name" text,
	"billing_email" text,
	"website" text,
	"customer_update_channels" text DEFAULT 'email_sms' NOT NULL,
	"starts_on" date,
	"ends_on" date,
	"primary_admin_user_id" uuid,
	"recovery_contact_user_id" uuid,
	"activated_at" timestamp with time zone,
	"suspended_at" timestamp with time zone,
	"suspended_by" uuid,
	"suspended_reason" text,
	"review_on" date,
	"archived_at" timestamp with time zone,
	"archived_by" uuid,
	"settings" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"logo_key" text,
	"logo_sha256" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "companies_abn_ck" CHECK ("companies"."abn" is null or "companies"."abn" ~ '^[0-9]{11}$'),
	CONSTRAINT "companies_period_ck" CHECK ("companies"."starts_on" is null or "companies"."ends_on" is null or "companies"."ends_on" >= "companies"."starts_on"),
	CONSTRAINT "companies_suspended_ck" CHECK ("companies"."status" <> 'suspended' or ("companies"."suspended_at" is not null and "companies"."suspended_reason" is not null)),
	CONSTRAINT "companies_archived_ck" CHECK ("companies"."status" <> 'archived' or "companies"."archived_at" is not null),
	CONSTRAINT "companies_logo_hash_ck" CHECK (("companies"."logo_sha256" is null or "companies"."logo_sha256" ~ '^[0-9a-f]{64}$') and ("companies"."logo_key" is not null or "companies"."logo_sha256" is null)),
	CONSTRAINT "companies_status_enum" CHECK ("companies"."status" in ('invited', 'active', 'suspended', 'expired', 'archived')),
	CONSTRAINT "companies_customer_update_channels_enum" CHECK ("companies"."customer_update_channels" in ('email_sms', 'email', 'sms', 'off')),
	CONSTRAINT "companies_suspended_reason_enum" CHECK ("companies"."suspended_reason" in ('subscription_review', 'payment_overdue', 'security_incident', 'company_request', 'compliance_review', 'contract_ended', 'other'))
);
--> statement-breakpoint
CREATE TABLE "company_partners" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"abn" text,
	"contact_email" text,
	"contact_phone" text,
	"status" text DEFAULT 'active' NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"deactivated_at" timestamp with time zone,
	"deactivated_by" uuid,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "company_partners_default_active_ck" CHECK (not "company_partners"."is_default" or "company_partners"."status" = 'active'),
	CONSTRAINT "company_partners_inactive_ck" CHECK ("company_partners"."status" <> 'inactive' or "company_partners"."deactivated_at" is not null),
	CONSTRAINT "company_partners_abn_ck" CHECK ("company_partners"."abn" is null or "company_partners"."abn" ~ '^[0-9]{11}$'),
	CONSTRAINT "company_partners_kind_enum" CHECK ("company_partners"."kind" in ('partner', 'retailer')),
	CONSTRAINT "company_partners_status_enum" CHECK ("company_partners"."status" in ('active', 'inactive'))
);
--> statement-breakpoint
CREATE TABLE "company_status_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"from_status" text,
	"to_status" text NOT NULL,
	"reason_code" text,
	"reason" text NOT NULL,
	"internal_note" text,
	"review_on" date,
	"sessions_revoked" boolean DEFAULT false NOT NULL,
	"impact" jsonb,
	"effective_at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor_type" text DEFAULT 'user' NOT NULL,
	"actor_user_id" uuid,
	"correlation_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "company_status_history_note_ck" CHECK ("company_status_history"."internal_note" is null or char_length("company_status_history"."internal_note") <= 500),
	CONSTRAINT "company_status_history_actor_ck" CHECK ("company_status_history"."actor_type" = 'system' or "company_status_history"."actor_user_id" is not null),
	CONSTRAINT "company_status_history_from_status_enum" CHECK ("company_status_history"."from_status" in ('invited', 'active', 'suspended', 'expired', 'archived')),
	CONSTRAINT "company_status_history_to_status_enum" CHECK ("company_status_history"."to_status" in ('invited', 'active', 'suspended', 'expired', 'archived')),
	CONSTRAINT "company_status_history_reason_code_enum" CHECK ("company_status_history"."reason_code" in ('subscription_review', 'payment_overdue', 'security_incident', 'company_request', 'compliance_review', 'contract_ended', 'other', 'renewal', 'plan_change', 'correction', 'customer_request', 'security', 'primary_admin_activated', 'subscription_lapsed', 'new_company')),
	CONSTRAINT "company_status_history_actor_type_enum" CHECK ("company_status_history"."actor_type" in ('user', 'system'))
);
--> statement-breakpoint
CREATE TABLE "consent_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"device_id" uuid,
	"type" text NOT NULL,
	"version" text NOT NULL,
	"outcome" text NOT NULL,
	"details" jsonb,
	"client_recorded_at" timestamp with time zone,
	"client_request_id" text,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "consent_records_type_enum" CHECK ("consent_records"."type" in ('location_notice', 'electronic_signature')),
	CONSTRAINT "consent_records_outcome_enum" CHECK ("consent_records"."outcome" in ('accepted', 'declined'))
);
--> statement-breakpoint
CREATE TABLE "credentials" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"type" text NOT NULL,
	"label" text,
	"number" text NOT NULL,
	"issuer" text,
	"state" text,
	"licence_class" text,
	"scope" text,
	"valid_from" date,
	"expires_on" date,
	"status" text DEFAULT 'pending' NOT NULL,
	"evidence_key" text,
	"evidence_file_name" text,
	"evidence_content_type" text,
	"evidence_byte_size" bigint,
	"evidence_sha256" text,
	"evidence_uploaded_by" uuid,
	"evidence_uploaded_at" timestamp with time zone,
	"evidence_scan_status" text,
	"evidence_scan_checked_at" timestamp with time zone,
	"verified_by" uuid,
	"verified_at" timestamp with time zone,
	"rejected_by" uuid,
	"rejected_at" timestamp with time zone,
	"rejected_reason" text,
	"revoked_by" uuid,
	"revoked_at" timestamp with time zone,
	"revoked_reason" text,
	"superseded_by_id" uuid,
	"superseded_at" timestamp with time zone,
	"expiry_reminder_sent_at" timestamp with time zone,
	"notes" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "credentials_period_ck" CHECK ("credentials"."valid_from" is null or "credentials"."expires_on" is null or "credentials"."expires_on" >= "credentials"."valid_from"),
	CONSTRAINT "credentials_verified_ck" CHECK ("credentials"."status" <> 'verified' or ("credentials"."verified_at" is not null and "credentials"."verified_by" is not null)),
	CONSTRAINT "credentials_rejected_ck" CHECK ("credentials"."status" <> 'rejected' or "credentials"."rejected_at" is not null),
	CONSTRAINT "credentials_revoked_ck" CHECK ("credentials"."status" <> 'revoked' or "credentials"."revoked_at" is not null),
	CONSTRAINT "credentials_superseded_ck" CHECK ("credentials"."superseded_by_id" is null or "credentials"."superseded_by_id" <> "credentials"."id"),
	CONSTRAINT "credentials_type_enum" CHECK ("credentials"."type" in ('cec_installer', 'cec_designer', 'electrical_licence', 'working_at_heights', 'white_card', 'other')),
	CONSTRAINT "credentials_scope_enum" CHECK ("credentials"."scope" in ('pv', 'battery', 'pv_battery')),
	CONSTRAINT "credentials_status_enum" CHECK ("credentials"."status" in ('pending', 'verified', 'expired', 'rejected', 'revoked')),
	CONSTRAINT "credentials_evidence_scan_status_enum" CHECK ("credentials"."evidence_scan_status" in ('pending', 'clean', 'infected', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "devices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"installation_id" text NOT NULL,
	"platform" text NOT NULL,
	"model" text,
	"os_version" text,
	"app_version" text,
	"push_token" text,
	"push_token_updated_at" timestamp with time zone,
	"permissions" jsonb,
	"permissions_updated_at" timestamp with time zone,
	"pending_upload_count" integer DEFAULT 0 NOT NULL,
	"pending_uploads_reported_at" timestamp with time zone,
	"registered_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"revoked_by" uuid,
	"revoked_reason" text,
	"recovery_authorised_at" timestamp with time zone,
	"recovery_authorised_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "devices_pending_uploads_ck" CHECK ("devices"."pending_upload_count" >= 0),
	CONSTRAINT "devices_revoked_ck" CHECK (("devices"."revoked_at" is null) = ("devices"."revoked_reason" is null)),
	CONSTRAINT "devices_recovery_ck" CHECK ("devices"."recovery_authorised_at" is null or "devices"."revoked_at" is not null),
	CONSTRAINT "devices_platform_enum" CHECK ("devices"."platform" in ('ios', 'android', 'web')),
	CONSTRAINT "devices_revoked_reason_enum" CHECK ("devices"."revoked_reason" in ('admin_revoked', 'member_removed', 'member_suspended', 'user_disabled', 'company_archived', 'lost_or_stolen', 'security'))
);
--> statement-breakpoint
CREATE TABLE "membership_roles" (
	"company_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"role_id" uuid NOT NULL,
	"assigned_by" uuid,
	"assigned_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "membership_roles_membership_id_role_id_pk" PRIMARY KEY("membership_id","role_id")
);
--> statement-breakpoint
CREATE TABLE "memberships" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"status" text DEFAULT 'invited' NOT NULL,
	"job_title" text,
	"web_access" boolean DEFAULT true NOT NULL,
	"app_access" boolean DEFAULT false NOT NULL,
	"availability" jsonb,
	"phone" text,
	"invited_by" uuid,
	"invited_at" timestamp with time zone,
	"activated_at" timestamp with time zone,
	"suspended_at" timestamp with time zone,
	"suspended_by" uuid,
	"suspended_reason" text,
	"suspension_source" text,
	"removed_at" timestamp with time zone,
	"removed_by" uuid,
	"removed_reason" text,
	"last_active_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "memberships_login_access_ck" CHECK ("memberships"."web_access" or "memberships"."app_access"),
	CONSTRAINT "memberships_suspended_ck" CHECK ("memberships"."status" <> 'suspended' or ("memberships"."suspended_at" is not null and "memberships"."suspension_source" is not null)),
	CONSTRAINT "memberships_removed_ck" CHECK ("memberships"."status" <> 'removed' or "memberships"."removed_at" is not null),
	CONSTRAINT "memberships_status_enum" CHECK ("memberships"."status" in ('invited', 'active', 'suspended', 'removed')),
	CONSTRAINT "memberships_suspension_source_enum" CHECK ("memberships"."suspension_source" in ('company', 'platform'))
);
--> statement-breakpoint
CREATE TABLE "mfa_enrolments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"method" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"auth_token_id" uuid,
	"secret_enc" text,
	"phone" text,
	"code_hash" text,
	"webauthn_challenge" text,
	"webauthn_credential_id" text,
	"webauthn_public_key" text,
	"webauthn_sign_count" bigint,
	"webauthn_transports" text[],
	"label" text,
	"expires_at" timestamp with time zone,
	"failed_attempts" integer DEFAULT 0 NOT NULL,
	"locked_until" timestamp with time zone,
	"verified_at" timestamp with time zone,
	"last_used_at" timestamp with time zone,
	"last_used_step" integer,
	"retired_at" timestamp with time zone,
	"retired_by" uuid,
	"retired_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mfa_enrolments_factor_ck" CHECK (("mfa_enrolments"."method" = 'totp' and "mfa_enrolments"."secret_enc" is not null) or ("mfa_enrolments"."method" = 'sms' and "mfa_enrolments"."phone" is not null) or ("mfa_enrolments"."method" = 'passkey' and ("mfa_enrolments"."status" = 'pending' or ("mfa_enrolments"."webauthn_credential_id" is not null and "mfa_enrolments"."webauthn_public_key" is not null)))),
	CONSTRAINT "mfa_enrolments_pending_ck" CHECK ("mfa_enrolments"."status" <> 'pending' or "mfa_enrolments"."expires_at" is not null),
	CONSTRAINT "mfa_enrolments_active_ck" CHECK ("mfa_enrolments"."status" <> 'active' or "mfa_enrolments"."verified_at" is not null),
	CONSTRAINT "mfa_enrolments_retired_ck" CHECK ("mfa_enrolments"."status" <> 'retired' or ("mfa_enrolments"."retired_at" is not null and "mfa_enrolments"."retired_reason" is not null)),
	CONSTRAINT "mfa_enrolments_attempts_ck" CHECK ("mfa_enrolments"."failed_attempts" >= 0),
	CONSTRAINT "mfa_enrolments_method_enum" CHECK ("mfa_enrolments"."method" in ('totp', 'sms', 'passkey')),
	CONSTRAINT "mfa_enrolments_status_enum" CHECK ("mfa_enrolments"."status" in ('pending', 'active', 'retired')),
	CONSTRAINT "mfa_enrolments_retired_reason_enum" CHECK ("mfa_enrolments"."retired_reason" in ('replaced', 'admin_reset', 'disabled', 'expired'))
);
--> statement-breakpoint
CREATE TABLE "mfa_recovery_codes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"enrolment_id" uuid NOT NULL,
	"code_hash" text NOT NULL,
	"used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "platform_memberships" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"role_id" uuid NOT NULL,
	"status" text DEFAULT 'invited' NOT NULL,
	"title" text,
	"mfa_required" boolean DEFAULT true NOT NULL,
	"invited_by" uuid,
	"invited_at" timestamp with time zone,
	"activated_at" timestamp with time zone,
	"suspended_at" timestamp with time zone,
	"suspended_by" uuid,
	"suspended_reason" text,
	"removed_at" timestamp with time zone,
	"removed_by" uuid,
	"removed_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "platform_memberships_suspended_ck" CHECK ("platform_memberships"."status" <> 'suspended' or ("platform_memberships"."suspended_at" is not null and "platform_memberships"."suspended_reason" is not null)),
	CONSTRAINT "platform_memberships_removed_ck" CHECK ("platform_memberships"."status" <> 'removed' or "platform_memberships"."removed_at" is not null),
	CONSTRAINT "platform_memberships_status_enum" CHECK ("platform_memberships"."status" in ('invited', 'active', 'suspended', 'removed'))
);
--> statement-breakpoint
CREATE TABLE "role_permissions" (
	"role_id" uuid NOT NULL,
	"permission" text NOT NULL,
	"scope" text DEFAULT 'company' NOT NULL,
	"web_access" boolean DEFAULT true NOT NULL,
	"app_access" boolean DEFAULT true NOT NULL,
	CONSTRAINT "role_permissions_role_id_permission_pk" PRIMARY KEY("role_id","permission"),
	CONSTRAINT "role_permissions_channel_ck" CHECK ("role_permissions"."web_access" or "role_permissions"."app_access"),
	CONSTRAINT "role_permissions_scope_enum" CHECK ("role_permissions"."scope" in ('company', 'assigned'))
);
--> statement-breakpoint
CREATE TABLE "roles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid,
	"scope" text NOT NULL,
	"kind" text NOT NULL,
	"code" text,
	"name" text NOT NULL,
	"description" text,
	"icon" text,
	"web_access" boolean DEFAULT true NOT NULL,
	"app_access" boolean DEFAULT false NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"archived_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "roles_custom_has_company" CHECK ("roles"."kind" = 'system' or "roles"."company_id" is not null),
	CONSTRAINT "roles_platform_no_company" CHECK ("roles"."scope" = 'company' or "roles"."company_id" is null),
	CONSTRAINT "roles_scope_enum" CHECK ("roles"."scope" in ('company', 'platform')),
	CONSTRAINT "roles_kind_enum" CHECK ("roles"."kind" in ('system', 'custom'))
);
--> statement-breakpoint
CREATE TABLE "session_refresh_rotations" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"session_id" uuid NOT NULL,
	"family_id" uuid NOT NULL,
	"rotated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"surface" text NOT NULL,
	"client" text DEFAULT 'web' NOT NULL,
	"company_id" uuid,
	"membership_id" uuid,
	"device_id" uuid,
	"refresh_token_hash" text NOT NULL,
	"previous_refresh_token_hash" text,
	"last_refreshed_at" timestamp with time zone,
	"family_id" uuid NOT NULL,
	"remember_me" boolean DEFAULT false NOT NULL,
	"mfa_verified_at" timestamp with time zone,
	"step_up_at" timestamp with time zone,
	"ip" text,
	"user_agent" text,
	"device_label" text,
	"approx_location" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"idle_expires_at" timestamp with time zone,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"revoked_by" uuid,
	"revoked_reason" text,
	CONSTRAINT "sessions_tenant_ck" CHECK (("sessions"."surface" = 'platform' and "sessions"."company_id" is null and "sessions"."membership_id" is null) or ("sessions"."surface" <> 'platform' and "sessions"."company_id" is not null and "sessions"."membership_id" is not null)),
	CONSTRAINT "sessions_client_ck" CHECK (("sessions"."surface" = 'field') = ("sessions"."client" in ('ios', 'android'))),
	CONSTRAINT "sessions_field_device_ck" CHECK ("sessions"."surface" <> 'field' or "sessions"."device_id" is not null),
	CONSTRAINT "sessions_revoked_ck" CHECK (("sessions"."revoked_at" is null) = ("sessions"."revoked_reason" is null)),
	CONSTRAINT "sessions_surface_enum" CHECK ("sessions"."surface" in ('platform', 'company', 'field')),
	CONSTRAINT "sessions_client_enum" CHECK ("sessions"."client" in ('web', 'ios', 'android')),
	CONSTRAINT "sessions_revoked_reason_enum" CHECK ("sessions"."revoked_reason" in ('sign_out', 'user_revoked', 'admin_revoked', 'password_reset', 'password_changed', 'mfa_reset', 'member_removed', 'member_suspended', 'user_disabled', 'company_suspended', 'company_archived', 'company_switched', 'device_revoked', 'refresh_reuse', 'security'))
);
--> statement-breakpoint
CREATE TABLE "support_access_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"support_grant_id" uuid NOT NULL,
	"actor_user_id" uuid NOT NULL,
	"action" text NOT NULL,
	"object_type" text NOT NULL,
	"object_id" text,
	"result" text NOT NULL,
	"denial_code" text,
	"correlation_id" text,
	"ip" text,
	"user_agent" text,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "support_access_events_denial_ck" CHECK (("support_access_events"."result" = 'denied') = ("support_access_events"."denial_code" is not null)),
	CONSTRAINT "support_access_events_action_enum" CHECK ("support_access_events"."action" in ('resource_viewed', 'list_viewed', 'download_attempt')),
	CONSTRAINT "support_access_events_result_enum" CHECK ("support_access_events"."result" in ('allowed', 'denied'))
);
--> statement-breakpoint
CREATE TABLE "support_grants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reference" text NOT NULL,
	"company_id" uuid NOT NULL,
	"requested_by" uuid NOT NULL,
	"scope_type" text NOT NULL,
	"job_id" uuid,
	"upload_ref" text,
	"purpose" text NOT NULL,
	"duration_minutes" integer NOT NULL,
	"download_allowed" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"request_expires_at" timestamp with time zone NOT NULL,
	"withdrawn_by" uuid,
	"withdrawn_at" timestamp with time zone,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"decision_note" text,
	"starts_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"revoked_by" uuid,
	"revoked_at" timestamp with time zone,
	"revoked_reason" text,
	"ended_by" uuid,
	"ended_at" timestamp with time zone,
	"end_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "support_grants_reference_ck" CHECK ("support_grants"."reference" ~ '^[A-Z]{2,5}-[0-9]{1,8}$'),
	CONSTRAINT "support_grants_purpose_ck" CHECK (char_length("support_grants"."purpose") between 10 and 500),
	CONSTRAINT "support_grants_duration_ck" CHECK ("support_grants"."duration_minutes" between 1 and 1440),
	CONSTRAINT "support_grants_no_download_ck" CHECK (not "support_grants"."download_allowed"),
	CONSTRAINT "support_grants_decision_note_ck" CHECK ("support_grants"."decision_note" is null or char_length("support_grants"."decision_note") <= 500),
	CONSTRAINT "support_grants_job_scope_ck" CHECK ("support_grants"."scope_type" not in ('upload_event', 'job_record') or "support_grants"."job_id" is not null),
	CONSTRAINT "support_grants_upload_ref_ck" CHECK ("support_grants"."upload_ref" is null or "support_grants"."scope_type" = 'upload_event'),
	CONSTRAINT "support_grants_window_ck" CHECK ("support_grants"."starts_at" is null or "support_grants"."expires_at" is null or "support_grants"."expires_at" > "support_grants"."starts_at"),
	CONSTRAINT "support_grants_status_ck" CHECK (("support_grants"."status" = 'pending' and "support_grants"."decided_at" is null and "support_grants"."starts_at" is null)
        or ("support_grants"."status" = 'active' and "support_grants"."decided_at" is not null and "support_grants"."starts_at" is not null and "support_grants"."expires_at" is not null)
        or ("support_grants"."status" = 'declined' and "support_grants"."decided_at" is not null and "support_grants"."starts_at" is null)
        or ("support_grants"."status" = 'withdrawn' and "support_grants"."withdrawn_at" is not null and "support_grants"."starts_at" is null)
        or ("support_grants"."status" = 'lapsed' and "support_grants"."decided_at" is null and "support_grants"."starts_at" is null)
        or ("support_grants"."status" = 'revoked' and "support_grants"."revoked_at" is not null and "support_grants"."starts_at" is not null)
        or ("support_grants"."status" = 'ended' and "support_grants"."ended_at" is not null and "support_grants"."starts_at" is not null)
        or ("support_grants"."status" = 'expired' and "support_grants"."starts_at" is not null and "support_grants"."expires_at" is not null)),
	CONSTRAINT "support_grants_scope_type_enum" CHECK ("support_grants"."scope_type" in ('upload_event', 'delivery_log', 'invoice_check', 'job_record', 'user_access')),
	CONSTRAINT "support_grants_status_enum" CHECK ("support_grants"."status" in ('pending', 'active', 'declined', 'withdrawn', 'lapsed', 'revoked', 'ended', 'expired'))
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text,
	"email_verified_at" timestamp with time zone,
	"mobile" text,
	"mobile_verified_at" timestamp with time zone,
	"first_name" text NOT NULL,
	"last_name" text NOT NULL,
	"password_hash" text,
	"password_changed_at" timestamp with time zone,
	"status" text DEFAULT 'invited' NOT NULL,
	"activated_at" timestamp with time zone,
	"disabled_at" timestamp with time zone,
	"disabled_by" uuid,
	"disabled_reason" text,
	"recovery_email" text,
	"recovery_email_verified_at" timestamp with time zone,
	"failed_login_count" integer DEFAULT 0 NOT NULL,
	"last_failed_login_at" timestamp with time zone,
	"locked_until" timestamp with time zone,
	"last_login_at" timestamp with time zone,
	"avatar_key" text,
	"avatar_sha256" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "users_sign_in_identifier_ck" CHECK ("users"."email" is not null or "users"."mobile" is not null),
	CONSTRAINT "users_email_normalised_ck" CHECK ("users"."email" is null or "users"."email" = lower(btrim("users"."email"))),
	CONSTRAINT "users_mobile_e164_ck" CHECK ("users"."mobile" is null or "users"."mobile" ~ '^[+][1-9][0-9]{7,14}$'),
	CONSTRAINT "users_failed_login_ck" CHECK ("users"."failed_login_count" >= 0),
	CONSTRAINT "users_disabled_ck" CHECK ("users"."status" <> 'disabled' or "users"."disabled_at" is not null),
	CONSTRAINT "users_avatar_hash_ck" CHECK (("users"."avatar_sha256" is null or "users"."avatar_sha256" ~ '^[0-9a-f]{64}$') and ("users"."avatar_key" is not null or "users"."avatar_sha256" is null)),
	CONSTRAINT "users_status_enum" CHECK ("users"."status" in ('invited', 'active', 'disabled', 'locked'))
);
--> statement-breakpoint
CREATE TABLE "billing_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"job_version" integer NOT NULL,
	"job_type" text NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"previous_event_id" uuid,
	"pv_units" integer DEFAULT 0 NOT NULL,
	"battery_units" integer DEFAULT 0 NOT NULL,
	"total_units" integer DEFAULT 0 NOT NULL,
	"prior_paid_units" integer DEFAULT 0 NOT NULL,
	"credit_units" integer DEFAULT 0 NOT NULL,
	"credit_value_cents" integer DEFAULT 0 NOT NULL,
	"uncredited_reduction_units" integer DEFAULT 0 NOT NULL,
	"agreed_at" timestamp with time zone,
	"agreed_by" uuid,
	"current_quote_id" uuid,
	"plan_version_id" uuid,
	"settlement" text,
	"included_units_applied" integer DEFAULT 0 NOT NULL,
	"credits_applied_units" integer DEFAULT 0 NOT NULL,
	"paid_units" integer DEFAULT 0 NOT NULL,
	"fee_cents" integer DEFAULT 0 NOT NULL,
	"reversed_units" integer DEFAULT 0 NOT NULL,
	"refunded_cents" integer DEFAULT 0 NOT NULL,
	"paid_payment_id" uuid,
	"paid_at" timestamp with time zone,
	"failed_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" uuid,
	"cancel_reason" text,
	"superseded_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "billing_events_units_ck" CHECK ("billing_events"."pv_units" >= 0 and "billing_events"."battery_units" >= 0 and "billing_events"."total_units" = "billing_events"."pv_units" + "billing_events"."battery_units" and "billing_events"."prior_paid_units" >= 0),
	CONSTRAINT "billing_events_settled_ck" CHECK ("billing_events"."included_units_applied" >= 0 and "billing_events"."credits_applied_units" >= 0 and "billing_events"."paid_units" >= 0 and "billing_events"."paid_units" + "billing_events"."included_units_applied" <= "billing_events"."total_units" and "billing_events"."credits_applied_units" <= "billing_events"."paid_units" and "billing_events"."reversed_units" between 0 and "billing_events"."paid_units" and "billing_events"."fee_cents" >= 0 and "billing_events"."refunded_cents" >= 0),
	CONSTRAINT "billing_events_paid_ck" CHECK ("billing_events"."status" not in ('paid', 'covered', 'refunded', 'partially_refunded') or ("billing_events"."paid_at" is not null and "billing_events"."settlement" is not null)),
	CONSTRAINT "billing_events_delta_ck" CHECK ("billing_events"."kind" <> 'delta' or "billing_events"."previous_event_id" is not null),
	CONSTRAINT "billing_events_uncredited_ck" CHECK ("billing_events"."uncredited_reduction_units" >= 0 and ("billing_events"."uncredited_reduction_units" = 0 or ("billing_events"."kind" = 'delta' and "billing_events"."total_units" > 0))),
	CONSTRAINT "billing_events_credit_ck" CHECK ("billing_events"."credit_units" >= 0 and "billing_events"."credit_value_cents" >= 0 and ("billing_events"."kind" = 'delta' or ("billing_events"."credit_units" = 0 and "billing_events"."credit_value_cents" = 0)) and ("billing_events"."credit_units" = 0 or "billing_events"."total_units" = 0) and ("billing_events"."credit_value_cents" = 0 or "billing_events"."credit_units" > 0)),
	CONSTRAINT "billing_events_agreed_ck" CHECK (("billing_events"."agreed_at" is null) = ("billing_events"."agreed_by" is null) and ("billing_events"."credit_units" = 0 or "billing_events"."status" not in ('paid', 'covered', 'refunded', 'partially_refunded') or "billing_events"."agreed_at" is not null)),
	CONSTRAINT "billing_events_cancel_ck" CHECK ("billing_events"."status" <> 'cancelled' or ("billing_events"."cancelled_at" is not null and "billing_events"."cancel_reason" is not null)),
	CONSTRAINT "billing_events_job_type_enum" CHECK ("billing_events"."job_type" in ('PV', 'PVB')),
	CONSTRAINT "billing_events_kind_enum" CHECK ("billing_events"."kind" in ('export', 'delta')),
	CONSTRAINT "billing_events_status_enum" CHECK ("billing_events"."status" in ('open', 'quoted', 'reserved', 'pending_payment', 'paid', 'covered', 'failed', 'cancelled', 'refunded', 'partially_refunded', 'superseded')),
	CONSTRAINT "billing_events_settlement_enum" CHECK ("billing_events"."settlement" in ('gateway', 'prepaid_credits', 'included_units', 'mixed', 'no_charge'))
);
--> statement-breakpoint
CREATE TABLE "company_credit_balances" (
	"company_id" uuid PRIMARY KEY NOT NULL,
	"available_units" integer DEFAULT 0 NOT NULL,
	"reserved_units" integer DEFAULT 0 NOT NULL,
	"used_units" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "credit_balances_non_negative_ck" CHECK ("company_credit_balances"."available_units" >= 0 and "company_credit_balances"."reserved_units" >= 0 and "company_credit_balances"."used_units" >= 0)
);
--> statement-breakpoint
CREATE TABLE "company_subscriptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"plan_id" uuid NOT NULL,
	"plan_version_id" uuid,
	"status" text DEFAULT 'active' NOT NULL,
	"starts_on" date NOT NULL,
	"ends_on" date NOT NULL,
	"auto_renew" boolean DEFAULT false NOT NULL,
	"seat_limit" integer,
	"units_allowance" integer DEFAULT 0 NOT NULL,
	"included_units_used" integer DEFAULT 0 NOT NULL,
	"change_reason_code" text NOT NULL,
	"change_note" text,
	"previous_subscription_id" uuid,
	"activated_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" uuid,
	"cancel_reason" text,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "company_subscriptions_period_ck" CHECK ("company_subscriptions"."ends_on" >= "company_subscriptions"."starts_on"),
	CONSTRAINT "company_subscriptions_units_ck" CHECK ("company_subscriptions"."units_allowance" >= 0 and "company_subscriptions"."included_units_used" between 0 and "company_subscriptions"."units_allowance" and ("company_subscriptions"."seat_limit" is null or "company_subscriptions"."seat_limit" between 1 and 10000)),
	CONSTRAINT "company_subscriptions_reason_ck" CHECK ("company_subscriptions"."change_reason_code" <> 'other' or "company_subscriptions"."change_note" is not null),
	CONSTRAINT "company_subscriptions_cancel_ck" CHECK ("company_subscriptions"."status" <> 'cancelled' or ("company_subscriptions"."cancelled_at" is not null and "company_subscriptions"."cancel_reason" is not null)),
	CONSTRAINT "company_subscriptions_status_enum" CHECK ("company_subscriptions"."status" in ('scheduled', 'active', 'superseded', 'expired', 'cancelled')),
	CONSTRAINT "company_subscriptions_change_reason_code_enum" CHECK ("company_subscriptions"."change_reason_code" in ('new_company', 'renewal', 'plan_change', 'correction', 'customer_request', 'security', 'other'))
);
--> statement-breakpoint
CREATE TABLE "credit_adjustments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reference" text NOT NULL,
	"company_id" uuid NOT NULL,
	"units" integer NOT NULL,
	"reason_code" text,
	"reason" text NOT NULL,
	"related_job_id" uuid,
	"related_payment_id" uuid,
	"status" text DEFAULT 'pending' NOT NULL,
	"requested_by" uuid NOT NULL,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"second_reviewer_id" uuid NOT NULL,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"decision_note" text,
	"withdrawn_at" timestamp with time zone,
	"available_before" integer,
	"available_after" integer,
	"ledger_entry_id" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "credit_adjustments_nonzero_ck" CHECK ("credit_adjustments"."units" <> 0 and abs("credit_adjustments"."units") <= 100000),
	CONSTRAINT "credit_adjustments_second_person_ck" CHECK ("credit_adjustments"."second_reviewer_id" <> "credit_adjustments"."requested_by" and ("credit_adjustments"."decided_by" is null or "credit_adjustments"."decided_by" = "credit_adjustments"."second_reviewer_id")),
	CONSTRAINT "credit_adjustments_decision_ck" CHECK (("credit_adjustments"."status" not in ('approved', 'rejected') or ("credit_adjustments"."decided_by" is not null and "credit_adjustments"."decided_at" is not null)) and ("credit_adjustments"."status" <> 'rejected' or "credit_adjustments"."decision_note" is not null) and ("credit_adjustments"."status" <> 'approved' or ("credit_adjustments"."ledger_entry_id" is not null and "credit_adjustments"."available_after" is not null)) and ("credit_adjustments"."status" <> 'withdrawn' or "credit_adjustments"."withdrawn_at" is not null) and ("credit_adjustments"."available_after" is null or "credit_adjustments"."available_after" >= 0)),
	CONSTRAINT "credit_adjustments_status_enum" CHECK ("credit_adjustments"."status" in ('pending', 'approved', 'rejected', 'withdrawn'))
);
--> statement-breakpoint
CREATE TABLE "credit_ledger_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"seq" bigint GENERATED ALWAYS AS IDENTITY (sequence name "credit_ledger_entries_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"reference" text NOT NULL,
	"company_id" uuid NOT NULL,
	"entry_type" text NOT NULL,
	"units" integer NOT NULL,
	"available_delta" integer DEFAULT 0 NOT NULL,
	"reserved_delta" integer DEFAULT 0 NOT NULL,
	"used_delta" integer DEFAULT 0 NOT NULL,
	"available_after" integer NOT NULL,
	"reserved_after" integer NOT NULL,
	"amount_cents" integer,
	"plan_version_id" uuid,
	"subscription_id" uuid,
	"job_id" uuid,
	"billing_event_id" uuid,
	"payment_id" uuid,
	"reservation_id" uuid,
	"adjustment_id" uuid,
	"credit_purchase_id" uuid,
	"refund_id" uuid,
	"reverses_entry_id" uuid,
	"idempotency_key" text NOT NULL,
	"description" text NOT NULL,
	"reason" text,
	"created_by" uuid,
	"approved_by" uuid,
	"correlation_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "credit_ledger_balances_ck" CHECK ("credit_ledger_entries"."available_after" >= 0 and "credit_ledger_entries"."reserved_after" >= 0),
	CONSTRAINT "credit_ledger_entries_entry_type_enum" CHECK ("credit_ledger_entries"."entry_type" in ('opening', 'purchase', 'grant', 'allowance', 'hold', 'release', 'usage', 'paid_usage', 'reversal', 'adjustment', 'expiry'))
);
--> statement-breakpoint
CREATE TABLE "credit_purchases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" text NOT NULL,
	"company_id" uuid NOT NULL,
	"plan_version_id" uuid NOT NULL,
	"subscription_id" uuid,
	"units" integer NOT NULL,
	"unit_price_cents" integer NOT NULL,
	"amount_cents" integer NOT NULL,
	"tax_policy" text DEFAULT 'to_be_confirmed' NOT NULL,
	"tax_rate_bp" integer,
	"tax_cents" integer DEFAULT 0 NOT NULL,
	"total_cents" integer NOT NULL,
	"currency" text DEFAULT 'AUD' NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"opening_balance" integer,
	"closing_balance" integer,
	"expires_on" date,
	"units_remaining" integer DEFAULT 0 NOT NULL,
	"units_expired" integer DEFAULT 0 NOT NULL,
	"paid_at" timestamp with time zone,
	"failed_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"expired_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "credit_purchases_amount_ck" CHECK ("credit_purchases"."units" > 0 and "credit_purchases"."unit_price_cents" > 0 and "credit_purchases"."amount_cents" = "credit_purchases"."units"::bigint * "credit_purchases"."unit_price_cents"),
	CONSTRAINT "credit_purchases_tax_ck" CHECK ("credit_purchases"."tax_cents" >= 0 and (("credit_purchases"."tax_policy" = 'gst_exclusive' and "credit_purchases"."total_cents" = "credit_purchases"."amount_cents" + "credit_purchases"."tax_cents") or ("credit_purchases"."tax_policy" = 'gst_inclusive' and "credit_purchases"."total_cents" = "credit_purchases"."amount_cents" and "credit_purchases"."tax_cents" <= "credit_purchases"."amount_cents") or ("credit_purchases"."tax_policy" in ('gst_free', 'to_be_confirmed') and "credit_purchases"."tax_cents" = 0 and "credit_purchases"."total_cents" = "credit_purchases"."amount_cents"))),
	CONSTRAINT "credit_purchases_lot_ck" CHECK ("credit_purchases"."units_remaining" >= 0 and "credit_purchases"."units_expired" >= 0 and "credit_purchases"."units_remaining" + "credit_purchases"."units_expired" <= "credit_purchases"."units"),
	CONSTRAINT "credit_purchases_paid_ck" CHECK ("credit_purchases"."status" <> 'paid' or ("credit_purchases"."paid_at" is not null and "credit_purchases"."closing_balance" is not null)),
	CONSTRAINT "credit_purchases_currency_ck" CHECK ("credit_purchases"."currency" = 'AUD'),
	CONSTRAINT "credit_purchases_tax_policy_enum" CHECK ("credit_purchases"."tax_policy" in ('to_be_confirmed', 'gst_exclusive', 'gst_inclusive', 'gst_free')),
	CONSTRAINT "credit_purchases_status_enum" CHECK ("credit_purchases"."status" in ('pending', 'paid', 'failed', 'cancelled', 'expired'))
);
--> statement-breakpoint
CREATE TABLE "credit_reservations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reference" text NOT NULL,
	"company_id" uuid NOT NULL,
	"billing_event_id" uuid NOT NULL,
	"quote_id" uuid,
	"payment_id" uuid,
	"units" integer NOT NULL,
	"status" text DEFAULT 'held' NOT NULL,
	"expires_at" timestamp with time zone,
	"consumed_at" timestamp with time zone,
	"released_at" timestamp with time zone,
	"released_by" uuid,
	"release_reason" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "credit_reservations_positive_ck" CHECK ("credit_reservations"."units" > 0),
	CONSTRAINT "credit_reservations_state_ck" CHECK (("credit_reservations"."status" <> 'consumed' or "credit_reservations"."consumed_at" is not null) and ("credit_reservations"."status" <> 'released' or ("credit_reservations"."released_at" is not null and "credit_reservations"."release_reason" is not null))),
	CONSTRAINT "credit_reservations_status_enum" CHECK ("credit_reservations"."status" in ('held', 'consumed', 'released')),
	CONSTRAINT "credit_reservations_release_reason_enum" CHECK ("credit_reservations"."release_reason" in ('checkout_failed', 'checkout_cancelled', 'checkout_expired', 'quote_expired', 'job_changed', 'manual'))
);
--> statement-breakpoint
CREATE TABLE "feature_flags" (
	"code" text PRIMARY KEY NOT NULL,
	"label" text NOT NULL,
	"description" text,
	"active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fee_quotes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" text NOT NULL,
	"company_id" uuid NOT NULL,
	"billing_event_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"job_version" integer NOT NULL,
	"estimate_id" uuid NOT NULL,
	"pv_rule_version_id" uuid,
	"battery_rule_version_id" uuid,
	"plan_version_id" uuid NOT NULL,
	"subscription_id" uuid,
	"pv_units" integer NOT NULL,
	"battery_units" integer NOT NULL,
	"total_units" integer NOT NULL,
	"pv_rate_cents" integer NOT NULL,
	"battery_rate_cents" integer NOT NULL,
	"allowance_units" integer DEFAULT 0 NOT NULL,
	"chargeable_pv_units" integer DEFAULT 0 NOT NULL,
	"chargeable_battery_units" integer DEFAULT 0 NOT NULL,
	"pv_amount_cents" integer NOT NULL,
	"battery_amount_cents" integer NOT NULL,
	"included_value_cents" integer DEFAULT 0 NOT NULL,
	"fee_cents" integer NOT NULL,
	"credit_balance_units" integer DEFAULT 0 NOT NULL,
	"credits_applied" integer DEFAULT 0 NOT NULL,
	"credits_value_cents" integer DEFAULT 0 NOT NULL,
	"tax_policy" text DEFAULT 'to_be_confirmed' NOT NULL,
	"tax_rate_bp" integer,
	"tax_cents" integer DEFAULT 0 NOT NULL,
	"total_cents" integer NOT NULL,
	"currency" text DEFAULT 'AUD' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"accepted_at" timestamp with time zone,
	"accepted_by" uuid,
	"superseded_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fee_quotes_units_ck" CHECK ("fee_quotes"."pv_units" >= 0 and "fee_quotes"."battery_units" >= 0 and "fee_quotes"."total_units" = "fee_quotes"."pv_units" + "fee_quotes"."battery_units" and "fee_quotes"."chargeable_pv_units" between 0 and "fee_quotes"."pv_units" and "fee_quotes"."chargeable_battery_units" between 0 and "fee_quotes"."battery_units" and "fee_quotes"."allowance_units" = "fee_quotes"."total_units" - "fee_quotes"."chargeable_pv_units" - "fee_quotes"."chargeable_battery_units"),
	CONSTRAINT "fee_quotes_fee_ck" CHECK ("fee_quotes"."pv_rate_cents" >= 0 and "fee_quotes"."battery_rate_cents" >= 0 and "fee_quotes"."pv_amount_cents" = "fee_quotes"."pv_units"::bigint * "fee_quotes"."pv_rate_cents" and "fee_quotes"."battery_amount_cents" = "fee_quotes"."battery_units"::bigint * "fee_quotes"."battery_rate_cents" and "fee_quotes"."fee_cents" = "fee_quotes"."chargeable_pv_units"::bigint * "fee_quotes"."pv_rate_cents" + "fee_quotes"."chargeable_battery_units"::bigint * "fee_quotes"."battery_rate_cents" and "fee_quotes"."included_value_cents" = "fee_quotes"."pv_amount_cents" + "fee_quotes"."battery_amount_cents" - "fee_quotes"."fee_cents"),
	CONSTRAINT "fee_quotes_credits_ck" CHECK ("fee_quotes"."credit_balance_units" >= 0 and "fee_quotes"."credits_applied" between 0 and least("fee_quotes"."credit_balance_units", "fee_quotes"."chargeable_pv_units" + "fee_quotes"."chargeable_battery_units") and "fee_quotes"."credits_value_cents" between 0 and "fee_quotes"."fee_cents"),
	CONSTRAINT "fee_quotes_amounts_ck" CHECK ("fee_quotes"."tax_cents" >= 0 and (("fee_quotes"."tax_policy" = 'gst_exclusive' and "fee_quotes"."total_cents" = "fee_quotes"."fee_cents" + "fee_quotes"."tax_cents") or ("fee_quotes"."tax_policy" = 'gst_inclusive' and "fee_quotes"."total_cents" = "fee_quotes"."fee_cents" and "fee_quotes"."tax_cents" <= "fee_quotes"."fee_cents") or ("fee_quotes"."tax_policy" in ('gst_free', 'to_be_confirmed') and "fee_quotes"."tax_cents" = 0 and "fee_quotes"."total_cents" = "fee_quotes"."fee_cents"))),
	CONSTRAINT "fee_quotes_currency_ck" CHECK ("fee_quotes"."currency" = 'AUD'),
	CONSTRAINT "fee_quotes_tax_policy_enum" CHECK ("fee_quotes"."tax_policy" in ('to_be_confirmed', 'gst_exclusive', 'gst_inclusive', 'gst_free')),
	CONSTRAINT "fee_quotes_status_enum" CHECK ("fee_quotes"."status" in ('active', 'expired', 'accepted', 'superseded'))
);
--> statement-breakpoint
CREATE TABLE "integration_settings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"mode" text NOT NULL,
	"provider" text NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"is_active" boolean DEFAULT false NOT NULL,
	"config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"secret_refs" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"secret_last4" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'not_configured' NOT NULL,
	"last_tested_at" timestamp with time zone,
	"tested_by" uuid,
	"last_test_result" jsonb,
	"health_status" text DEFAULT 'unknown' NOT NULL,
	"last_check_at" timestamp with time zone,
	"consecutive_failures" integer DEFAULT 0 NOT NULL,
	"outage_since" timestamp with time zone,
	"last_error_redacted" text,
	"webhook_signature_status" text,
	"last_webhook_at" timestamp with time zone,
	"activated_at" timestamp with time zone,
	"activated_by" uuid,
	"activation_reason" text,
	"release_gate_confirmed_at" timestamp with time zone,
	"deactivated_at" timestamp with time zone,
	"deactivated_by" uuid,
	"deactivation_reason" text,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "integration_settings_failures_ck" CHECK ("integration_settings"."consecutive_failures" >= 0),
	CONSTRAINT "integration_settings_live_payments_ck" CHECK (not ("integration_settings"."kind" = 'payments' and "integration_settings"."mode" = 'live' and "integration_settings"."is_active") or ("integration_settings"."release_gate_confirmed_at" is not null and "integration_settings"."activation_reason" is not null and "integration_settings"."activated_by" is not null)),
	CONSTRAINT "integration_settings_kind_enum" CHECK ("integration_settings"."kind" in ('payments', 'email', 'sms', 'push', 'maps', 'geocoding', 'storage', 'antivirus', 'equipment_data')),
	CONSTRAINT "integration_settings_mode_enum" CHECK ("integration_settings"."mode" in ('sandbox', 'live')),
	CONSTRAINT "integration_settings_status_enum" CHECK ("integration_settings"."status" in ('not_configured', 'untested', 'connected', 'error', 'disabled')),
	CONSTRAINT "integration_settings_health_status_enum" CHECK ("integration_settings"."health_status" in ('unknown', 'healthy', 'degraded', 'outage')),
	CONSTRAINT "integration_settings_webhook_signature_status_enum" CHECK ("integration_settings"."webhook_signature_status" in ('not_received', 'verified', 'failing'))
);
--> statement-breakpoint
CREATE TABLE "invoice_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"invoice_id" uuid NOT NULL,
	"line_no" integer NOT NULL,
	"component" text NOT NULL,
	"description" text NOT NULL,
	"units" integer,
	"unit_price_cents" integer,
	"amount_cents" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invoice_lines_amount_ck" CHECK (("invoice_lines"."units" is null or "invoice_lines"."units" >= 0) and ("invoice_lines"."unit_price_cents" is null or "invoice_lines"."unit_price_cents" >= 0) and ("invoice_lines"."component" not in ('pv', 'battery', 'credits_purchase') or ("invoice_lines"."units" is not null and "invoice_lines"."unit_price_cents" is not null and "invoice_lines"."amount_cents" = "invoice_lines"."units"::bigint * "invoice_lines"."unit_price_cents")) and ("invoice_lines"."component" not in ('included_units', 'credits_applied') or "invoice_lines"."amount_cents" <= 0)),
	CONSTRAINT "invoice_lines_component_enum" CHECK ("invoice_lines"."component" in ('pv', 'battery', 'included_units', 'credits_applied', 'credits_purchase', 'subscription', 'refund', 'tax'))
);
--> statement-breakpoint
CREATE TABLE "invoices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" text NOT NULL,
	"company_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'issued' NOT NULL,
	"payment_id" uuid,
	"billing_event_id" uuid,
	"credit_purchase_id" uuid,
	"subscription_id" uuid,
	"job_id" uuid,
	"refund_id" uuid,
	"original_invoice_id" uuid,
	"issued_on" date NOT NULL,
	"issued_at" timestamp with time zone DEFAULT now() NOT NULL,
	"billed_to_name" text NOT NULL,
	"billed_to_email" text,
	"billed_to_abn" text,
	"billed_to_address" text,
	"issuer_name" text NOT NULL,
	"issuer_abn" text,
	"issuer_address" text,
	"issuer_email" text,
	"issuer_phone" text,
	"issuer_footer" text,
	"subtotal_cents" integer NOT NULL,
	"tax_policy" text DEFAULT 'to_be_confirmed' NOT NULL,
	"tax_rate_bp" integer,
	"tax_cents" integer DEFAULT 0 NOT NULL,
	"total_cents" integer NOT NULL,
	"currency" text DEFAULT 'AUD' NOT NULL,
	"credits_applied_units" integer DEFAULT 0 NOT NULL,
	"amount_received_cents" integer DEFAULT 0 NOT NULL,
	"refunded_cents" integer DEFAULT 0 NOT NULL,
	"pdf_status" text DEFAULT 'pending' NOT NULL,
	"pdf_key" text,
	"pdf_sha256" text,
	"pdf_generated_at" timestamp with time zone,
	"voided_at" timestamp with time zone,
	"voided_by" uuid,
	"void_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invoices_amounts_ck" CHECK ("invoices"."subtotal_cents" >= 0 and "invoices"."amount_received_cents" between 0 and "invoices"."total_cents" and "invoices"."refunded_cents" between 0 and "invoices"."amount_received_cents" and "invoices"."credits_applied_units" >= 0),
	CONSTRAINT "invoices_tax_ck" CHECK ("invoices"."tax_cents" >= 0 and (("invoices"."tax_policy" = 'gst_exclusive' and "invoices"."total_cents" = "invoices"."subtotal_cents" + "invoices"."tax_cents") or ("invoices"."tax_policy" = 'gst_inclusive' and "invoices"."total_cents" = "invoices"."subtotal_cents" and "invoices"."tax_cents" <= "invoices"."subtotal_cents") or ("invoices"."tax_policy" in ('gst_free', 'to_be_confirmed') and "invoices"."tax_cents" = 0 and "invoices"."total_cents" = "invoices"."subtotal_cents"))),
	CONSTRAINT "invoices_kind_ck" CHECK (("invoices"."kind" <> 'service_fee' or "invoices"."billing_event_id" is not null) and ("invoices"."kind" <> 'credit_purchase' or ("invoices"."credit_purchase_id" is not null and "invoices"."payment_id" is not null)) and ("invoices"."kind" <> 'credit_note' or ("invoices"."original_invoice_id" is not null and "invoices"."refund_id" is not null))),
	CONSTRAINT "invoices_void_ck" CHECK ("invoices"."status" <> 'void' or ("invoices"."voided_at" is not null and "invoices"."void_reason" is not null)),
	CONSTRAINT "invoices_issuer_ck" CHECK ("invoices"."issuer_abn" is not null and "invoices"."issuer_abn" ~ '^[0-9]{11}$' and "invoices"."issuer_address" is not null and length("invoices"."issuer_name") >= 2),
	CONSTRAINT "invoices_currency_ck" CHECK ("invoices"."currency" = 'AUD'),
	CONSTRAINT "invoices_kind_enum" CHECK ("invoices"."kind" in ('service_fee', 'credit_purchase', 'subscription', 'credit_note')),
	CONSTRAINT "invoices_status_enum" CHECK ("invoices"."status" in ('issued', 'partially_refunded', 'refunded', 'void')),
	CONSTRAINT "invoices_tax_policy_enum" CHECK ("invoices"."tax_policy" in ('to_be_confirmed', 'gst_exclusive', 'gst_inclusive', 'gst_free')),
	CONSTRAINT "invoices_pdf_status_enum" CHECK ("invoices"."pdf_status" in ('pending', 'ready', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "payment_webhook_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" text NOT NULL,
	"mode" text,
	"provider_event_id" text NOT NULL,
	"event_type" text NOT NULL,
	"signature_valid" boolean NOT NULL,
	"provider_created_at" timestamp with time zone,
	"payload_sha256" text NOT NULL,
	"payload" jsonb NOT NULL,
	"provider_payment_id" text,
	"provider_session_id" text,
	"provider_refund_id" text,
	"merchant_id" text,
	"amount_cents" integer,
	"currency" text,
	"status" text DEFAULT 'received' NOT NULL,
	"company_id" uuid,
	"payment_id" uuid,
	"refund_id" uuid,
	"delivery_count" integer DEFAULT 1 NOT NULL,
	"last_delivered_at" timestamp with time zone,
	"attempts" integer DEFAULT 0 NOT NULL,
	"error" text,
	"correlation_id" text,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone,
	CONSTRAINT "payment_webhook_events_mode_enum" CHECK ("payment_webhook_events"."mode" in ('sandbox', 'live')),
	CONSTRAINT "payment_webhook_events_status_enum" CHECK ("payment_webhook_events"."status" in ('received', 'processed', 'ignored', 'duplicate', 'out_of_order', 'unmatched', 'rejected', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reference" text NOT NULL,
	"company_id" uuid NOT NULL,
	"purpose" text NOT NULL,
	"billing_event_id" uuid,
	"quote_id" uuid,
	"credit_purchase_id" uuid,
	"job_id" uuid,
	"plan_version_id" uuid,
	"method" text DEFAULT 'hosted' NOT NULL,
	"units" integer DEFAULT 0 NOT NULL,
	"credits_applied_units" integer DEFAULT 0 NOT NULL,
	"refunded_units" integer DEFAULT 0 NOT NULL,
	"provider" text,
	"mode" text NOT NULL,
	"provider_session_id" text,
	"provider_payment_id" text,
	"checkout_url" text,
	"session_expires_at" timestamp with time zone,
	"provider_responded_at" timestamp with time zone,
	"last_provider_lookup_at" timestamp with time zone,
	"last_provider_event_at" timestamp with time zone,
	"amount_cents" integer NOT NULL,
	"currency" text DEFAULT 'AUD' NOT NULL,
	"status" text DEFAULT 'created' NOT NULL,
	"refunded_cents" integer DEFAULT 0 NOT NULL,
	"failure_category" text,
	"failure_code" text,
	"failure_message" text,
	"verified_via" text,
	"confirmed_at" timestamp with time zone,
	"failed_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"expired_at" timestamp with time zone,
	"billing_name" text,
	"receipt_email" text,
	"idempotency_key" text NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "payments_amount_ck" CHECK ("payments"."amount_cents" >= 0 and "payments"."refunded_cents" >= 0 and "payments"."refunded_cents" <= "payments"."amount_cents"),
	CONSTRAINT "payments_units_ck" CHECK ("payments"."units" >= 0 and "payments"."credits_applied_units" between 0 and "payments"."units" and "payments"."refunded_units" between 0 and "payments"."units"),
	CONSTRAINT "payments_purpose_ck" CHECK (("payments"."purpose" = 'export_fee' and "payments"."billing_event_id" is not null and "payments"."credit_purchase_id" is null) or ("payments"."purpose" = 'credit_purchase' and "payments"."credit_purchase_id" is not null and "payments"."billing_event_id" is null and "payments"."method" = 'hosted')),
	CONSTRAINT "payments_method_ck" CHECK (("payments"."method" = 'credits' and "payments"."provider" is null and "payments"."amount_cents" = 0 and "payments"."credits_applied_units" > 0) or ("payments"."method" = 'hosted' and "payments"."provider" is not null and "payments"."amount_cents" > 0 and "payments"."credits_applied_units" = 0) or ("payments"."method" = 'credits_and_hosted' and "payments"."provider" is not null and "payments"."amount_cents" > 0 and "payments"."credits_applied_units" > 0)),
	CONSTRAINT "payments_verified_ck" CHECK ("payments"."status" not in ('succeeded', 'refunded', 'partially_refunded') or ("payments"."confirmed_at" is not null and "payments"."verified_via" is not null)),
	CONSTRAINT "payments_currency_ck" CHECK ("payments"."currency" = 'AUD'),
	CONSTRAINT "payments_purpose_enum" CHECK ("payments"."purpose" in ('export_fee', 'credit_purchase')),
	CONSTRAINT "payments_method_enum" CHECK ("payments"."method" in ('hosted', 'credits', 'credits_and_hosted')),
	CONSTRAINT "payments_provider_enum" CHECK ("payments"."provider" in ('sandbox', 'stripe')),
	CONSTRAINT "payments_mode_enum" CHECK ("payments"."mode" in ('sandbox', 'live')),
	CONSTRAINT "payments_status_enum" CHECK ("payments"."status" in ('created', 'pending', 'succeeded', 'failed', 'cancelled', 'expired', 'refunded', 'partially_refunded')),
	CONSTRAINT "payments_failure_category_enum" CHECK ("payments"."failure_category" in ('card_declined', 'insufficient_funds', 'authentication_failed', 'cancelled_by_user', 'session_expired', 'processing_error', 'amount_mismatch')),
	CONSTRAINT "payments_verified_via_enum" CHECK ("payments"."verified_via" in ('webhook', 'provider_lookup', 'credits_only', 'manual_reconciliation'))
);
--> statement-breakpoint
CREATE TABLE "plan_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"plan_id" uuid NOT NULL,
	"version_no" integer NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"name" text NOT NULL,
	"based_on_version_id" uuid,
	"billing_cycle" text DEFAULT 'monthly' NOT NULL,
	"validity_months" integer DEFAULT 12 NOT NULL,
	"user_limit" integer,
	"included_units" integer DEFAULT 0 NOT NULL,
	"overage_allowed" boolean DEFAULT true NOT NULL,
	"billing_trigger" text DEFAULT 'first_approved_export' NOT NULL,
	"price_cents" integer DEFAULT 0 NOT NULL,
	"pv_rate_cents" integer,
	"battery_rate_cents" integer,
	"entered_unit" text DEFAULT 'cents' NOT NULL,
	"credit_unit_price_cents" integer,
	"credit_expiry_months" integer,
	"currency" text DEFAULT 'AUD' NOT NULL,
	"features" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"eligible_job_types" text[] DEFAULT array['PV','PVB']::text[] NOT NULL,
	"effective_from" date,
	"effective_to" date,
	"change_note" text,
	"created_by" uuid,
	"updated_by" uuid,
	"published_by" uuid,
	"published_at" timestamp with time zone,
	"activated_at" timestamp with time zone,
	"archived_at" timestamp with time zone,
	"cancelled_by" uuid,
	"cancelled_at" timestamp with time zone,
	"cancel_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "plan_versions_amounts_ck" CHECK ("plan_versions"."price_cents" >= 0 and "plan_versions"."included_units" >= 0 and ("plan_versions"."user_limit" is null or "plan_versions"."user_limit" between 1 and 10000) and "plan_versions"."validity_months" between 1 and 120),
	CONSTRAINT "plan_versions_rates_ck" CHECK (("plan_versions"."pv_rate_cents" is null or "plan_versions"."pv_rate_cents" between 0 and 100000) and ("plan_versions"."battery_rate_cents" is null or "plan_versions"."battery_rate_cents" between 0 and 100000) and ("plan_versions"."credit_unit_price_cents" is null or "plan_versions"."credit_unit_price_cents" between 1 and 100000) and ("plan_versions"."credit_expiry_months" is null or "plan_versions"."credit_expiry_months" between 1 and 120)),
	CONSTRAINT "plan_versions_schedulable_ck" CHECK ("plan_versions"."status" = 'draft' or ("plan_versions"."pv_rate_cents" is not null and "plan_versions"."battery_rate_cents" is not null and "plan_versions"."user_limit" is not null and "plan_versions"."effective_from" is not null and "plan_versions"."change_note" is not null)),
	CONSTRAINT "plan_versions_period_ck" CHECK ("plan_versions"."effective_to" is null or "plan_versions"."effective_to" >= "plan_versions"."effective_from"),
	CONSTRAINT "plan_versions_cancel_ck" CHECK ("plan_versions"."status" <> 'cancelled' or ("plan_versions"."cancelled_at" is not null and "plan_versions"."cancel_reason" is not null)),
	CONSTRAINT "plan_versions_job_types_ck" CHECK (cardinality("plan_versions"."eligible_job_types") >= 1 and "plan_versions"."eligible_job_types" <@ array['PV', 'PVB']::text[]),
	CONSTRAINT "plan_versions_currency_ck" CHECK ("plan_versions"."currency" = 'AUD'),
	CONSTRAINT "plan_versions_status_enum" CHECK ("plan_versions"."status" in ('draft', 'scheduled', 'active', 'archived', 'cancelled')),
	CONSTRAINT "plan_versions_billing_cycle_enum" CHECK ("plan_versions"."billing_cycle" in ('monthly', 'quarterly', 'annual')),
	CONSTRAINT "plan_versions_billing_trigger_enum" CHECK ("plan_versions"."billing_trigger" in ('first_approved_export')),
	CONSTRAINT "plan_versions_entered_unit_enum" CHECK ("plan_versions"."entered_unit" in ('cents', 'aud'))
);
--> statement-breakpoint
CREATE TABLE "plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"status" text DEFAULT 'draft' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"archived_at" timestamp with time zone,
	"archived_by" uuid,
	"archive_reason" text,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "plans_archived_ck" CHECK ("plans"."status" <> 'archived' or "plans"."archived_at" is not null),
	CONSTRAINT "plans_status_enum" CHECK ("plans"."status" in ('draft', 'active', 'archived'))
);
--> statement-breakpoint
CREATE TABLE "reconciliation_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reference" text NOT NULL,
	"provider" text NOT NULL,
	"mode" text,
	"provider_reference" text NOT NULL,
	"reason" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"company_id" uuid,
	"payment_id" uuid,
	"refund_id" uuid,
	"billing_event_id" uuid,
	"webhook_event_id" uuid,
	"run_id" uuid,
	"amount_cents" integer,
	"currency" text DEFAULT 'AUD',
	"details" jsonb,
	"resolution" text,
	"resolved_by" uuid,
	"resolved_at" timestamp with time zone,
	"resolution_note" text,
	"second_reviewer_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "reconciliation_items_resolution_ck" CHECK (("reconciliation_items"."status" = 'open' or ("reconciliation_items"."resolved_by" is not null and "reconciliation_items"."resolved_at" is not null and "reconciliation_items"."resolution_note" is not null)) and ("reconciliation_items"."status" <> 'resolved' or "reconciliation_items"."resolution" is not null) and ("reconciliation_items"."second_reviewer_id" is null or "reconciliation_items"."second_reviewer_id" <> "reconciliation_items"."resolved_by")),
	CONSTRAINT "reconciliation_items_mode_enum" CHECK ("reconciliation_items"."mode" in ('sandbox', 'live')),
	CONSTRAINT "reconciliation_items_reason_enum" CHECK ("reconciliation_items"."reason" in ('unmatched', 'amount_mismatch', 'duplicate', 'late_success', 'missing_locally', 'missing_at_provider', 'failed_payment', 'refund_failed', 'daily_difference')),
	CONSTRAINT "reconciliation_items_status_enum" CHECK ("reconciliation_items"."status" in ('open', 'resolved', 'dismissed')),
	CONSTRAINT "reconciliation_items_resolution_enum" CHECK ("reconciliation_items"."resolution" in ('matched_to_billing_event', 'marked_for_refund', 'duplicate_no_action', 'investigated_no_action'))
);
--> statement-breakpoint
CREATE TABLE "reconciliation_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" text NOT NULL,
	"mode" text NOT NULL,
	"run_date" date NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"provider_captured_cents" integer DEFAULT 0 NOT NULL,
	"local_captured_cents" integer DEFAULT 0 NOT NULL,
	"provider_refunded_cents" integer DEFAULT 0 NOT NULL,
	"local_refunded_cents" integer DEFAULT 0 NOT NULL,
	"provider_payment_count" integer DEFAULT 0 NOT NULL,
	"local_payment_count" integer DEFAULT 0 NOT NULL,
	"provider_refund_count" integer DEFAULT 0 NOT NULL,
	"local_refund_count" integer DEFAULT 0 NOT NULL,
	"difference_count" integer DEFAULT 0 NOT NULL,
	"job_run_id" uuid,
	"error" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "reconciliation_runs_counts_ck" CHECK ("reconciliation_runs"."provider_captured_cents" >= 0 and "reconciliation_runs"."local_captured_cents" >= 0 and "reconciliation_runs"."provider_refunded_cents" >= 0 and "reconciliation_runs"."local_refunded_cents" >= 0 and "reconciliation_runs"."provider_payment_count" >= 0 and "reconciliation_runs"."local_payment_count" >= 0 and "reconciliation_runs"."provider_refund_count" >= 0 and "reconciliation_runs"."local_refund_count" >= 0 and "reconciliation_runs"."difference_count" >= 0),
	CONSTRAINT "reconciliation_runs_mode_enum" CHECK ("reconciliation_runs"."mode" in ('sandbox', 'live')),
	CONSTRAINT "reconciliation_runs_status_enum" CHECK ("reconciliation_runs"."status" in ('running', 'matched', 'differences_found', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "refunds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reference" text NOT NULL,
	"payment_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"amount_cents" integer NOT NULL,
	"units_concerned" integer DEFAULT 0 NOT NULL,
	"pv_units" integer DEFAULT 0 NOT NULL,
	"battery_units" integer DEFAULT 0 NOT NULL,
	"reason_code" text NOT NULL,
	"reason" text,
	"status" text DEFAULT 'pending_approval' NOT NULL,
	"requested_by" uuid NOT NULL,
	"approver_id" uuid NOT NULL,
	"approved_by" uuid,
	"decided_at" timestamp with time zone,
	"decision_note" text,
	"withdrawn_at" timestamp with time zone,
	"processing_started_at" timestamp with time zone,
	"provider_refund_id" text,
	"transaction_reference" text,
	"confirmed_at" timestamp with time zone,
	"failed_at" timestamp with time zone,
	"failure_message" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "refunds_amount_ck" CHECK ("refunds"."amount_cents" > 0),
	CONSTRAINT "refunds_units_ck" CHECK ("refunds"."units_concerned" >= 0 and "refunds"."pv_units" >= 0 and "refunds"."battery_units" >= 0 and "refunds"."pv_units" + "refunds"."battery_units" <= "refunds"."units_concerned"),
	CONSTRAINT "refunds_reason_ck" CHECK ("refunds"."reason_code" <> 'other' or "refunds"."reason" is not null),
	CONSTRAINT "refunds_second_person_ck" CHECK ("refunds"."approver_id" <> "refunds"."requested_by" and ("refunds"."approved_by" is null or "refunds"."approved_by" = "refunds"."approver_id")),
	CONSTRAINT "refunds_state_ck" CHECK (("refunds"."status" <> 'rejected' or ("refunds"."decided_at" is not null and "refunds"."decision_note" is not null)) and ("refunds"."status" not in ('approved', 'processing', 'succeeded') or ("refunds"."approved_by" is not null and "refunds"."decided_at" is not null)) and ("refunds"."status" <> 'succeeded' or ("refunds"."transaction_reference" is not null and "refunds"."confirmed_at" is not null)) and ("refunds"."status" <> 'withdrawn' or "refunds"."withdrawn_at" is not null)),
	CONSTRAINT "refunds_reason_code_enum" CHECK ("refunds"."reason_code" in ('incorrect_quantity', 'duplicate_charge', 'charged_in_error', 'export_not_delivered', 'goodwill', 'other')),
	CONSTRAINT "refunds_status_enum" CHECK ("refunds"."status" in ('pending_approval', 'approved', 'processing', 'succeeded', 'failed', 'rejected', 'withdrawn'))
);
--> statement-breakpoint
CREATE TABLE "catalogue_import_changes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"import_id" uuid NOT NULL,
	"row_id" uuid NOT NULL,
	"product_id" uuid,
	"change_kind" text NOT NULL,
	"product_label" text NOT NULL,
	"column_name" text NOT NULL,
	"previous_value" text,
	"new_value" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "catalogue_import_changes_change_kind_enum" CHECK ("catalogue_import_changes"."change_kind" in ('new_product', 'field_changed'))
);
--> statement-breakpoint
CREATE TABLE "catalogue_import_rows" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"import_id" uuid NOT NULL,
	"row_no" integer NOT NULL,
	"raw" jsonb NOT NULL,
	"normalized" jsonb,
	"action" text NOT NULL,
	"candidate_key" text,
	"listing_id" text,
	"product_id" uuid,
	"base_version_no" integer,
	"errors" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"warnings" jsonb DEFAULT '[]'::jsonb NOT NULL,
	CONSTRAINT "catalogue_import_rows_blocked_ck" CHECK (("catalogue_import_rows"."action" = 'blocked') = (jsonb_array_length("catalogue_import_rows"."errors") > 0)),
	CONSTRAINT "catalogue_import_rows_action_enum" CHECK ("catalogue_import_rows"."action" in ('insert', 'revise', 'unchanged', 'blocked'))
);
--> statement-breakpoint
CREATE TABLE "catalogue_imports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reference" text NOT NULL,
	"file_name" text NOT NULL,
	"file_key" text,
	"file_size_bytes" integer,
	"source_hash" text NOT NULL,
	"status" text DEFAULT 'uploaded' NOT NULL,
	"header_columns" text[] DEFAULT array[]::text[] NOT NULL,
	"unrecognised_columns" text[] DEFAULT array[]::text[] NOT NULL,
	"column_mapping" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"total_rows" integer DEFAULT 0 NOT NULL,
	"product_type_count" integer DEFAULT 0 NOT NULL,
	"insert_count" integer DEFAULT 0 NOT NULL,
	"revision_count" integer DEFAULT 0 NOT NULL,
	"unchanged_count" integer DEFAULT 0 NOT NULL,
	"blocked_count" integer DEFAULT 0 NOT NULL,
	"catalogue_revision_at_validation" bigint,
	"validated_at" timestamp with time zone,
	"supersedes_import_id" uuid,
	"superseded_at" timestamp with time zone,
	"uploaded_by" uuid NOT NULL,
	"committed_by" uuid,
	"committed_at" timestamp with time zone,
	"commit_idempotency_key" text,
	"cancelled_by" uuid,
	"cancelled_at" timestamp with time zone,
	"cancel_reason" text,
	"failed_at" timestamp with time zone,
	"failure_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "catalogue_imports_hash_ck" CHECK ("catalogue_imports"."source_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "catalogue_imports_counts_ck" CHECK ("catalogue_imports"."total_rows" >= 0 and "catalogue_imports"."product_type_count" >= 0 and "catalogue_imports"."insert_count" >= 0 and "catalogue_imports"."revision_count" >= 0 and "catalogue_imports"."unchanged_count" >= 0 and "catalogue_imports"."blocked_count" >= 0),
	CONSTRAINT "catalogue_imports_commit_ck" CHECK ("catalogue_imports"."status" <> 'committed' or ("catalogue_imports"."blocked_count" = 0 and "catalogue_imports"."committed_at" is not null and "catalogue_imports"."committed_by" is not null)),
	CONSTRAINT "catalogue_imports_status_enum" CHECK ("catalogue_imports"."status" in ('uploaded', 'validating', 'mapping_required', 'blocked', 'validated', 'committed', 'cancelled', 'superseded', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "catalogue_state" (
	"id" smallint PRIMARY KEY DEFAULT 1 NOT NULL,
	"revision" bigint DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "catalogue_state_single_row_ck" CHECK ("catalogue_state"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "declaration_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"role" text NOT NULL,
	"version_no" integer NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"consent_text" text NOT NULL,
	"consent_version" integer DEFAULT 1 NOT NULL,
	"body_hash" text,
	"consent_text_hash" text,
	"prerequisite_task_codes" text[] DEFAULT array[]::text[] NOT NULL,
	"based_on_version_id" uuid,
	"change_note" text,
	"status" text DEFAULT 'draft' NOT NULL,
	"created_by" uuid,
	"submission_no" integer DEFAULT 0 NOT NULL,
	"submitted_by" uuid,
	"submitted_at" timestamp with time zone,
	"approved_by" uuid,
	"approved_at" timestamp with time zone,
	"published_at" timestamp with time zone,
	"superseded_at" timestamp with time zone,
	"retired_by" uuid,
	"retired_at" timestamp with time zone,
	"retired_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "declaration_templates_second_person_ck" CHECK ("declaration_templates"."approved_by" is null or "declaration_templates"."approved_by" <> "declaration_templates"."created_by"),
	CONSTRAINT "declaration_templates_publication_ck" CHECK ("declaration_templates"."status" not in ('published', 'superseded') or ("declaration_templates"."published_at" is not null and "declaration_templates"."body_hash" is not null and "declaration_templates"."consent_text_hash" is not null)),
	CONSTRAINT "declaration_templates_hash_ck" CHECK (("declaration_templates"."body_hash" is null or "declaration_templates"."body_hash" ~ '^[0-9a-f]{64}$') and ("declaration_templates"."consent_text_hash" is null or "declaration_templates"."consent_text_hash" ~ '^[0-9a-f]{64}$')),
	CONSTRAINT "declaration_templates_retired_ck" CHECK ("declaration_templates"."status" <> 'retired' or "declaration_templates"."retired_reason" is not null),
	CONSTRAINT "declaration_templates_versions_ck" CHECK ("declaration_templates"."version_no" >= 1 and "declaration_templates"."consent_version" >= 1),
	CONSTRAINT "declaration_templates_role_enum" CHECK ("declaration_templates"."role" in ('installer', 'designer', 'electrician', 'customer')),
	CONSTRAINT "declaration_templates_status_enum" CHECK ("declaration_templates"."status" in ('draft', 'in_review', 'published', 'superseded', 'retired'))
);
--> statement-breakpoint
CREATE TABLE "master_approvals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"template_version_id" uuid,
	"declaration_template_id" uuid,
	"stc_rule_version_id" uuid,
	"submission_no" integer NOT NULL,
	"reviewer_id" uuid NOT NULL,
	"decision" text NOT NULL,
	"comment" text,
	"decided_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "master_approvals_one_subject_ck" CHECK (num_nonnulls("master_approvals"."template_version_id", "master_approvals"."declaration_template_id", "master_approvals"."stc_rule_version_id") = 1),
	CONSTRAINT "master_approvals_return_comment_ck" CHECK ("master_approvals"."decision" <> 'returned' or "master_approvals"."comment" is not null),
	CONSTRAINT "master_approvals_round_ck" CHECK ("master_approvals"."submission_no" >= 1),
	CONSTRAINT "master_approvals_decision_enum" CHECK ("master_approvals"."decision" in ('approved', 'returned'))
);
--> statement-breakpoint
CREATE TABLE "model_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reference" text NOT NULL,
	"company_id" uuid NOT NULL,
	"requested_by" uuid NOT NULL,
	"kind" text DEFAULT 'missing' NOT NULL,
	"category" text NOT NULL,
	"manufacturer" text,
	"brand" text NOT NULL,
	"model" text NOT NULL,
	"variant" text,
	"listing_id" text,
	"notes" text,
	"job_id" uuid,
	"target_product_id" uuid,
	"status" text DEFAULT 'open' NOT NULL,
	"idempotency_key" text,
	"review_started_by" uuid,
	"review_started_at" timestamp with time zone,
	"resolution_note" text,
	"product_id" uuid,
	"resolved_by" uuid,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "model_requests_correction_ck" CHECK ("model_requests"."kind" <> 'correction' or "model_requests"."target_product_id" is not null),
	CONSTRAINT "model_requests_added_ck" CHECK ("model_requests"."status" <> 'added' or "model_requests"."product_id" is not null),
	CONSTRAINT "model_requests_rejected_ck" CHECK ("model_requests"."status" <> 'rejected' or "model_requests"."resolution_note" is not null),
	CONSTRAINT "model_requests_resolved_ck" CHECK ("model_requests"."status" not in ('added', 'rejected') or ("model_requests"."resolved_at" is not null and "model_requests"."resolved_by" is not null)),
	CONSTRAINT "model_requests_kind_enum" CHECK ("model_requests"."kind" in ('missing', 'correction')),
	CONSTRAINT "model_requests_category_enum" CHECK ("model_requests"."category" in ('panel', 'inverter', 'battery')),
	CONSTRAINT "model_requests_status_enum" CHECK ("model_requests"."status" in ('open', 'in_review', 'added', 'rejected'))
);
--> statement-breakpoint
CREATE TABLE "product_data_licences" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_name" text NOT NULL,
	"licensor" text NOT NULL,
	"holder" text NOT NULL,
	"licence_reference" text NOT NULL,
	"scope" text NOT NULL,
	"usage_rights" boolean DEFAULT false NOT NULL,
	"update_rights" boolean DEFAULT false NOT NULL,
	"starts_on" date NOT NULL,
	"expires_on" date,
	"evidence_reference" text NOT NULL,
	"notes" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"recorded_by" uuid NOT NULL,
	"activated_by" uuid,
	"activated_at" timestamp with time zone,
	"revoked_by" uuid,
	"revoked_at" timestamp with time zone,
	"revoked_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "product_data_licences_period_ck" CHECK ("product_data_licences"."expires_on" is null or "product_data_licences"."expires_on" >= "product_data_licences"."starts_on"),
	CONSTRAINT "product_data_licences_text_ck" CHECK (char_length("product_data_licences"."source_name") between 2 and 120 and char_length("product_data_licences"."licensor") between 2 and 160 and char_length("product_data_licences"."holder") between 2 and 160 and char_length("product_data_licences"."licence_reference") between 1 and 120 and char_length("product_data_licences"."scope") between 3 and 1000 and char_length("product_data_licences"."evidence_reference") between 3 and 500 and ("product_data_licences"."notes" is null or char_length("product_data_licences"."notes") <= 1000)),
	CONSTRAINT "product_data_licences_state_ck" CHECK (("product_data_licences"."status" = 'pending' or ("product_data_licences"."activated_by" is not null and "product_data_licences"."activated_at" is not null)) and ("product_data_licences"."status" <> 'revoked' or ("product_data_licences"."revoked_by" is not null and "product_data_licences"."revoked_at" is not null and "product_data_licences"."revoked_reason" is not null))),
	CONSTRAINT "product_data_licences_status_enum" CHECK ("product_data_licences"."status" in ('pending', 'active', 'revoked'))
);
--> statement-breakpoint
CREATE TABLE "product_verifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"product_id" uuid NOT NULL,
	"product_version_id" uuid NOT NULL,
	"outcome" text NOT NULL,
	"verified_on" date NOT NULL,
	"source_reference" text NOT NULL,
	"note" text,
	"recorded_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_verifications_outcome_enum" CHECK ("product_verifications"."outcome" in ('verified', 'pending_verification', 'unverified'))
);
--> statement-breakpoint
CREATE TABLE "product_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"product_id" uuid NOT NULL,
	"version_no" integer NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"category" text NOT NULL,
	"manufacturer" text NOT NULL,
	"brand" text NOT NULL,
	"series" text,
	"model" text NOT NULL,
	"variant" text DEFAULT '' NOT NULL,
	"listing_id" text,
	"source" text,
	"approved_on" date,
	"expires_on" date,
	"verified_on" date,
	"verification_status" text DEFAULT 'unverified' NOT NULL,
	"panel_w" numeric(10, 2),
	"nominal_ac_kw" numeric(10, 3),
	"mppt_count" integer,
	"mppt_info" text,
	"max_dc_loading_ratio" numeric(6, 3),
	"nominal_kwh" numeric(10, 3),
	"usable_kwh" numeric(10, 3),
	"module_count" integer,
	"supported_configuration" text,
	"serial_unit" text,
	"serial_pattern" text,
	"serial_example" text,
	"technical" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"image_key" text,
	"image_sha256" text,
	"change_note" text,
	"changed_fields" text[] DEFAULT array[]::text[] NOT NULL,
	"import_id" uuid,
	"import_row_id" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"superseded_at" timestamp with time zone,
	CONSTRAINT "product_versions_capacity_ck" CHECK ("product_versions"."usable_kwh" is null or "product_versions"."nominal_kwh" is null or "product_versions"."usable_kwh" <= "product_versions"."nominal_kwh"),
	CONSTRAINT "product_versions_dates_ck" CHECK ("product_versions"."expires_on" is null or "product_versions"."approved_on" is null or "product_versions"."expires_on" > "product_versions"."approved_on"),
	CONSTRAINT "product_versions_positive_ck" CHECK (("product_versions"."panel_w" is null or "product_versions"."panel_w" > 0) and ("product_versions"."nominal_ac_kw" is null or "product_versions"."nominal_ac_kw" > 0) and ("product_versions"."nominal_kwh" is null or "product_versions"."nominal_kwh" > 0) and ("product_versions"."usable_kwh" is null or "product_versions"."usable_kwh" > 0) and ("product_versions"."mppt_count" is null or "product_versions"."mppt_count" >= 1) and ("product_versions"."module_count" is null or "product_versions"."module_count" >= 1) and ("product_versions"."max_dc_loading_ratio" is null or "product_versions"."max_dc_loading_ratio" > 0)),
	CONSTRAINT "product_versions_active_listing_ck" CHECK ("product_versions"."status" <> 'active' or ("product_versions"."listing_id" is not null and "product_versions"."approved_on" is not null and "product_versions"."expires_on" is not null)),
	CONSTRAINT "product_versions_serial_pattern_ck" CHECK ("product_versions"."serial_pattern" is null or char_length("product_versions"."serial_pattern") <= 200),
	CONSTRAINT "product_versions_image_hash_ck" CHECK (("product_versions"."image_sha256" is null or "product_versions"."image_sha256" ~ '^[0-9a-f]{64}$') and ("product_versions"."image_key" is not null or "product_versions"."image_sha256" is null)),
	CONSTRAINT "product_versions_status_enum" CHECK ("product_versions"."status" in ('draft', 'active', 'superseded', 'retired')),
	CONSTRAINT "product_versions_category_enum" CHECK ("product_versions"."category" in ('panel', 'inverter', 'battery')),
	CONSTRAINT "product_versions_source_enum" CHECK ("product_versions"."source" in ('product_register', 'manufacturer_datasheet', 'csv_import', 'manual', 'demo_only')),
	CONSTRAINT "product_versions_verification_status_enum" CHECK ("product_versions"."verification_status" in ('verified', 'pending_verification', 'unverified')),
	CONSTRAINT "product_versions_serial_unit_enum" CHECK ("product_versions"."serial_unit" in ('panel', 'inverter', 'module', 'system'))
);
--> statement-breakpoint
CREATE TABLE "products" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"category" text NOT NULL,
	"manufacturer" text NOT NULL,
	"brand" text NOT NULL,
	"series" text,
	"model" text NOT NULL,
	"variant" text DEFAULT '' NOT NULL,
	"candidate_key" text GENERATED ALWAYS AS (category || '|' || lower(btrim(manufacturer)) || '|' || lower(btrim(model)) || '|' || lower(btrim(variant))) STORED NOT NULL,
	"listing_id" text,
	"status" text DEFAULT 'draft' NOT NULL,
	"verification_status" text DEFAULT 'unverified' NOT NULL,
	"current_version_id" uuid,
	"current_version_no" integer DEFAULT 0 NOT NULL,
	"approved_on" date,
	"expires_on" date,
	"last_verified_on" date,
	"retired_at" timestamp with time zone,
	"retired_by" uuid,
	"retired_reason" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "products_retired_ck" CHECK ("products"."status" <> 'retired' or ("products"."retired_at" is not null and "products"."retired_reason" is not null)),
	CONSTRAINT "products_category_enum" CHECK ("products"."category" in ('panel', 'inverter', 'battery')),
	CONSTRAINT "products_status_enum" CHECK ("products"."status" in ('draft', 'active', 'retired')),
	CONSTRAINT "products_verification_status_enum" CHECK ("products"."verification_status" in ('verified', 'pending_verification', 'unverified'))
);
--> statement-breakpoint
CREATE TABLE "stc_reference_sources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"url" text,
	"notes" text,
	"active" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stc_rule_sets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"system_type" text NOT NULL,
	"description" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stc_rule_sets_system_type_enum" CHECK ("stc_rule_sets"."system_type" in ('pv', 'battery'))
);
--> statement-breakpoint
CREATE TABLE "stc_rule_test_cases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"rule_version_id" uuid NOT NULL,
	"name" text NOT NULL,
	"inputs" jsonb NOT NULL,
	"expected_stcs" integer NOT NULL,
	"reference_source_id" uuid,
	"reference_captured_on" date,
	"source" text,
	"last_result" integer,
	"last_status" text DEFAULT 'not_run' NOT NULL,
	"last_error" text,
	"last_run_id" uuid,
	"last_run_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stc_rule_test_cases_expected_ck" CHECK ("stc_rule_test_cases"."expected_stcs" >= 0),
	CONSTRAINT "stc_rule_test_cases_inputs_ck" CHECK (jsonb_typeof("stc_rule_test_cases"."inputs") = 'object' and ("stc_rule_test_cases"."inputs" ->> 'installationDate') is not null),
	CONSTRAINT "stc_rule_test_cases_last_status_enum" CHECK ("stc_rule_test_cases"."last_status" in ('not_run', 'matched', 'mismatch', 'error'))
);
--> statement-breakpoint
CREATE TABLE "stc_rule_test_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"rule_version_id" uuid NOT NULL,
	"parameters_hash" text NOT NULL,
	"rounding_mode" text NOT NULL,
	"engine_version" text NOT NULL,
	"status" text NOT NULL,
	"total_count" integer NOT NULL,
	"matched_count" integer NOT NULL,
	"mismatch_count" integer NOT NULL,
	"error_count" integer NOT NULL,
	"results" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"started_by" uuid,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "stc_rule_test_runs_counts_ck" CHECK ("stc_rule_test_runs"."matched_count" + "stc_rule_test_runs"."mismatch_count" + "stc_rule_test_runs"."error_count" = "stc_rule_test_runs"."total_count"),
	CONSTRAINT "stc_rule_test_runs_hash_ck" CHECK ("stc_rule_test_runs"."parameters_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "stc_rule_test_runs_rounding_mode_enum" CHECK ("stc_rule_test_runs"."rounding_mode" in ('floor', 'half_up', 'half_even', 'ceil')),
	CONSTRAINT "stc_rule_test_runs_status_enum" CHECK ("stc_rule_test_runs"."status" in ('passed', 'failed', 'error'))
);
--> statement-breakpoint
CREATE TABLE "stc_rule_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"rule_set_id" uuid NOT NULL,
	"version_no" integer NOT NULL,
	"name" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"method_code" text NOT NULL,
	"effective_from" date NOT NULL,
	"effective_to" date,
	"closed_by_version_id" uuid,
	"regions" text[] DEFAULT array[]::text[] NOT NULL,
	"parameters" jsonb NOT NULL,
	"parameters_hash" text,
	"valid_inputs" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"rounding_mode" text DEFAULT 'floor' NOT NULL,
	"rounding_confirmed" boolean DEFAULT false NOT NULL,
	"rounding_confirmed_by" uuid,
	"rounding_confirmed_at" timestamp with time zone,
	"revision_reason" text,
	"revision_note" text,
	"reference_source_id" uuid,
	"source_reference" text NOT NULL,
	"source_url" text,
	"change_note" text,
	"is_illustrative" boolean DEFAULT false NOT NULL,
	"based_on_version_id" uuid,
	"created_by" uuid,
	"submission_no" integer DEFAULT 0 NOT NULL,
	"submitted_by" uuid,
	"submitted_at" timestamp with time zone,
	"required_approvals" integer,
	"verified_by" uuid,
	"verified_at" timestamp with time zone,
	"published_by" uuid,
	"published_at" timestamp with time zone,
	"superseded_at" timestamp with time zone,
	"retired_by" uuid,
	"retired_at" timestamp with time zone,
	"retired_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "stc_rule_versions_period_ck" CHECK ("stc_rule_versions"."effective_to" is null or "stc_rule_versions"."effective_to" >= "stc_rule_versions"."effective_from"),
	CONSTRAINT "stc_rule_versions_second_person_ck" CHECK ("stc_rule_versions"."verified_by" is null or "stc_rule_versions"."verified_by" <> "stc_rule_versions"."created_by"),
	CONSTRAINT "stc_rule_versions_regions_ck" CHECK ("stc_rule_versions"."regions" <@ array['NSW', 'VIC', 'QLD', 'SA', 'WA', 'TAS', 'NT', 'ACT']::text[]),
	CONSTRAINT "stc_rule_versions_hash_ck" CHECK ("stc_rule_versions"."parameters_hash" is null or "stc_rule_versions"."parameters_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "stc_rule_versions_revision_note_ck" CHECK ("stc_rule_versions"."revision_reason" is distinct from 'other' or "stc_rule_versions"."revision_note" is not null),
	CONSTRAINT "stc_rule_versions_publication_ck" CHECK ("stc_rule_versions"."status" not in ('scheduled', 'published', 'superseded') or ("stc_rule_versions"."rounding_confirmed" and "stc_rule_versions"."parameters_hash" is not null and "stc_rule_versions"."reference_source_id" is not null and "stc_rule_versions"."verified_at" is not null)),
	CONSTRAINT "stc_rule_versions_retired_ck" CHECK ("stc_rule_versions"."status" <> 'retired' or "stc_rule_versions"."retired_reason" is not null),
	CONSTRAINT "stc_rule_versions_required_approvals_ck" CHECK ("stc_rule_versions"."required_approvals" is null or "stc_rule_versions"."required_approvals" >= 1),
	CONSTRAINT "stc_rule_versions_status_enum" CHECK ("stc_rule_versions"."status" in ('draft', 'in_review', 'scheduled', 'published', 'superseded', 'retired')),
	CONSTRAINT "stc_rule_versions_method_code_enum" CHECK ("stc_rule_versions"."method_code" in ('pv_postcode_zone_deeming', 'battery_capacity_band_taper')),
	CONSTRAINT "stc_rule_versions_rounding_mode_enum" CHECK ("stc_rule_versions"."rounding_mode" in ('floor', 'half_up', 'half_even', 'ceil')),
	CONSTRAINT "stc_rule_versions_revision_reason_enum" CHECK ("stc_rule_versions"."revision_reason" in ('date_change', 'factor_change', 'boundary_change', 'correction', 'new_region', 'other'))
);
--> statement-breakpoint
CREATE TABLE "task_assignment_groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"template_version_id" uuid NOT NULL,
	"code" text NOT NULL,
	"label" text NOT NULL,
	"short_label" text NOT NULL,
	"kind" text NOT NULL,
	"display_order" integer NOT NULL,
	"job_types" text[] NOT NULL,
	"fixed_job_role" text,
	"default_due_time" time,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "task_assignment_groups_code_uq" UNIQUE("template_version_id","code"),
	CONSTRAINT "task_assignment_groups_declaration_ck" CHECK ("task_assignment_groups"."kind" <> 'declaration' or "task_assignment_groups"."fixed_job_role" is not null),
	CONSTRAINT "task_assignment_groups_job_types_ck" CHECK (cardinality("task_assignment_groups"."job_types") >= 1),
	CONSTRAINT "task_assignment_groups_kind_enum" CHECK ("task_assignment_groups"."kind" in ('field', 'declaration')),
	CONSTRAINT "task_assignment_groups_fixed_job_role_enum" CHECK ("task_assignment_groups"."fixed_job_role" in ('installer', 'designer', 'electrician', 'technician', 'field_lead'))
);
--> statement-breakpoint
CREATE TABLE "task_definitions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"template_version_id" uuid NOT NULL,
	"library_item_id" uuid NOT NULL,
	"code" text NOT NULL,
	"label" text NOT NULL,
	"instructions" text DEFAULT '' NOT NULL,
	"display_order" integer NOT NULL,
	"stage" text NOT NULL,
	"stage_label" text,
	"job_types" text[] NOT NULL,
	"applicability" text DEFAULT 'required' NOT NULL,
	"condition_key" text,
	"not_required_reason" text,
	"evidence_type" text NOT NULL,
	"camera_default" text,
	"eligible_roles" text[] NOT NULL,
	"requires_accreditation" boolean DEFAULT false NOT NULL,
	"required_credential_types" text[] DEFAULT array[]::text[] NOT NULL,
	"quantity_rule" text DEFAULT 'fixed' NOT NULL,
	"quantity_category" text,
	"min_count" integer DEFAULT 1 NOT NULL,
	"slot_label" text,
	"required_before" text DEFAULT 'field_submission' NOT NULL,
	"location_policy" jsonb DEFAULT '{"required":false}'::jsonb NOT NULL,
	"correction_policy" text DEFAULT 'retake_current_stage' NOT NULL,
	"time_sensitive" boolean DEFAULT false NOT NULL,
	"allow_shared_enclosure" boolean DEFAULT false NOT NULL,
	"accepts_barcode" boolean DEFAULT false NOT NULL,
	"checks" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"checklist_group_code" text,
	"checklist_group_label" text,
	"assignment_group_code" text,
	"handoff_group" text DEFAULT 'none' NOT NULL,
	"evidence_section" text DEFAULT 'none' NOT NULL,
	"viewer_title" text,
	"gallery_caption" text,
	"preview_icon" text,
	"preview_group" text,
	"review_screens" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "task_definitions_version_id_uq" UNIQUE("template_version_id","id"),
	CONSTRAINT "task_definitions_min_count_ck" CHECK ("task_definitions"."min_count" >= 0),
	CONSTRAINT "task_definitions_display_order_ck" CHECK ("task_definitions"."display_order" >= 1),
	CONSTRAINT "task_definitions_roles_ck" CHECK (cardinality("task_definitions"."eligible_roles") >= 1 and cardinality("task_definitions"."job_types") >= 1),
	CONSTRAINT "task_definitions_conditional_ck" CHECK ("task_definitions"."applicability" = 'required' or ("task_definitions"."condition_key" is not null and "task_definitions"."not_required_reason" is not null)),
	CONSTRAINT "task_definitions_quantity_category_ck" CHECK ("task_definitions"."quantity_rule" not in ('per_unit', 'per_model') or "task_definitions"."quantity_category" is not null),
	CONSTRAINT "task_definitions_location_policy_ck" CHECK (jsonb_typeof("task_definitions"."location_policy") = 'object' and coalesce(jsonb_typeof("task_definitions"."location_policy" -> 'required') = 'boolean', false) and coalesce(("task_definitions"."location_policy" ->> 'radiusMetres')::numeric > 0, true) and coalesce(("task_definitions"."location_policy" ->> 'maxAccuracyMetres')::numeric > 0, true) and coalesce(("task_definitions"."location_policy" ->> 'maxFixAgeSeconds')::numeric > 0, true) and coalesce(("task_definitions"."location_policy" ->> 'maxAccuracyMetres')::numeric <= ("task_definitions"."location_policy" ->> 'radiusMetres')::numeric, true)),
	CONSTRAINT "task_definitions_checks_ck" CHECK (jsonb_typeof("task_definitions"."checks") = 'array'),
	CONSTRAINT "task_definitions_stage_enum" CHECK ("task_definitions"."stage" in ('arrival', 'baseline', 'equipment', 'installation', 'storage', 'completion', 'field_handoff', 'correction', 'signatures', 'documents', 'office_review', 'export')),
	CONSTRAINT "task_definitions_applicability_enum" CHECK ("task_definitions"."applicability" in ('required', 'conditional')),
	CONSTRAINT "task_definitions_evidence_type_enum" CHECK ("task_definitions"."evidence_type" in ('location', 'photo', 'selfie', 'serial_scan', 'label_photo', 'signature', 'document', 'review', 'checklist')),
	CONSTRAINT "task_definitions_camera_default_enum" CHECK ("task_definitions"."camera_default" in ('front', 'rear')),
	CONSTRAINT "task_definitions_quantity_rule_enum" CHECK ("task_definitions"."quantity_rule" in ('fixed', 'per_unit', 'per_model', 'per_installer', 'per_inverter', 'per_system', 'per_signatory', 'per_module', 'per_serial_unit', 'per_required_board', 'per_component')),
	CONSTRAINT "task_definitions_quantity_category_enum" CHECK ("task_definitions"."quantity_category" in ('panel', 'inverter', 'battery')),
	CONSTRAINT "task_definitions_required_before_enum" CHECK ("task_definitions"."required_before" in ('field_submission', 'office_approval', 'final_export')),
	CONSTRAINT "task_definitions_correction_policy_enum" CHECK ("task_definitions"."correction_policy" in ('retake_any_time', 'retake_current_stage', 'serial_correction', 'escalate_historic', 'reissue', 'replace_document', 'review_only')),
	CONSTRAINT "task_definitions_handoff_group_enum" CHECK ("task_definitions"."handoff_group" in ('installation_stages', 'panel_serials', 'inverter_serials', 'battery_modules', 'other', 'none')),
	CONSTRAINT "task_definitions_evidence_section_enum" CHECK ("task_definitions"."evidence_section" in ('equipment', 'attendance', 'none'))
);
--> statement-breakpoint
CREATE TABLE "task_dependencies" (
	"definition_id" uuid NOT NULL,
	"depends_on_id" uuid NOT NULL,
	"template_version_id" uuid NOT NULL,
	"required" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "task_dependencies_definition_id_depends_on_id_pk" PRIMARY KEY("definition_id","depends_on_id"),
	CONSTRAINT "task_dependencies_no_self_ck" CHECK ("task_dependencies"."definition_id" <> "task_dependencies"."depends_on_id")
);
--> statement-breakpoint
CREATE TABLE "task_library_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"first_published_at" timestamp with time zone,
	"first_published_version_id" uuid,
	"retired_by" uuid,
	"retired_at" timestamp with time zone,
	"retired_reason" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "task_library_items_id_code_uq" UNIQUE("id","code"),
	CONSTRAINT "task_library_items_code_ck" CHECK ("task_library_items"."code" ~ '^[A-Z]{2,4}-[0-9]{2}$'),
	CONSTRAINT "task_library_items_retired_ck" CHECK ("task_library_items"."retired_at" is null or "task_library_items"."retired_reason" is not null)
);
--> statement-breakpoint
CREATE TABLE "task_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"job_type" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"current_published_version_id" uuid,
	"archived_by" uuid,
	"archived_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "task_templates_job_type_enum" CHECK ("task_templates"."job_type" in ('PV', 'PVB')),
	CONSTRAINT "task_templates_status_enum" CHECK ("task_templates"."status" in ('active', 'archived'))
);
--> statement-breakpoint
CREATE TABLE "template_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"template_id" uuid NOT NULL,
	"version_no" integer NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"based_on_version_id" uuid,
	"change_note" text,
	"author_id" uuid,
	"approver_id" uuid,
	"submission_no" integer DEFAULT 0 NOT NULL,
	"submitted_by" uuid,
	"submitted_at" timestamp with time zone,
	"approved_at" timestamp with time zone,
	"effective_from" timestamp with time zone,
	"published_at" timestamp with time zone,
	"superseded_at" timestamp with time zone,
	"archived_by" uuid,
	"archived_at" timestamp with time zone,
	"archive_reason" text,
	"preview_defaults" jsonb,
	"validation_status" text DEFAULT 'not_run' NOT NULL,
	"validation_errors" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"validated_at" timestamp with time zone,
	"publish_idempotency_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "template_versions_independent_approval_ck" CHECK ("template_versions"."approver_id" is null or "template_versions"."approver_id" <> "template_versions"."author_id"),
	CONSTRAINT "template_versions_publication_ck" CHECK ("template_versions"."status" not in ('scheduled', 'published', 'superseded') or ("template_versions"."effective_from" is not null and "template_versions"."change_note" is not null)),
	CONSTRAINT "template_versions_archive_ck" CHECK ("template_versions"."status" <> 'archived' or "template_versions"."archived_at" is not null),
	CONSTRAINT "template_versions_status_enum" CHECK ("template_versions"."status" in ('draft', 'in_review', 'scheduled', 'published', 'superseded', 'archived')),
	CONSTRAINT "template_versions_validation_status_enum" CHECK ("template_versions"."validation_status" in ('not_run', 'passed', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "customers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"type" text NOT NULL,
	"first_name" text,
	"last_name" text,
	"organisation_name" text,
	"abn" text,
	"contact_name" text,
	"display_name" text GENERATED ALWAYS AS (case when type = 'organisation' then nullif(btrim(coalesce(organisation_name, '')), '') else nullif(btrim(coalesce(first_name, '') || ' ' || coalesce(last_name, '')), '') end) STORED,
	"email" text,
	"phone" text,
	"mobile" text,
	"missing_channel_reasons" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"preferred_channel" text,
	"notes" text,
	"created_by" uuid,
	"updated_by" uuid,
	"archived_at" timestamp with time zone,
	"archived_by" uuid,
	"deidentified_at" timestamp with time zone,
	"deidentified_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "customers_name_ck" CHECK (num_nonnulls("customers"."first_name", "customers"."last_name", "customers"."organisation_name", "customers"."email", "customers"."phone", "customers"."mobile") >= 1),
	CONSTRAINT "customers_type_fields_ck" CHECK (("customers"."type" = 'individual' and "customers"."organisation_name" is null and "customers"."abn" is null and "customers"."contact_name" is null) or ("customers"."type" = 'organisation' and "customers"."first_name" is null and "customers"."last_name" is null)),
	CONSTRAINT "customers_name_length_ck" CHECK (("customers"."first_name" is null or char_length(btrim("customers"."first_name")) between 1 and 60) and ("customers"."last_name" is null or char_length(btrim("customers"."last_name")) between 1 and 60) and ("customers"."organisation_name" is null or char_length(btrim("customers"."organisation_name")) between 1 and 120) and ("customers"."contact_name" is null or char_length(btrim("customers"."contact_name")) between 1 and 120)),
	CONSTRAINT "customers_deidentified_ck" CHECK ("customers"."deidentified_at" is null or ("customers"."archived_at" is not null and num_nonnulls("customers"."email", "customers"."phone", "customers"."mobile", "customers"."abn", "customers"."contact_name", "customers"."notes") = 0)),
	CONSTRAINT "customers_abn_ck" CHECK ("customers"."abn" is null or "customers"."abn" ~ '^[0-9]{11}$'),
	CONSTRAINT "customers_email_ck" CHECK ("customers"."email" is null or ("customers"."email" = lower(btrim("customers"."email")) and char_length("customers"."email") <= 254 and "customers"."email" like '%_@_%')),
	CONSTRAINT "customers_phone_ck" CHECK ("customers"."phone" is null or "customers"."phone" ~ '^([+]61[23478][0-9]{8}|1[38]00[0-9]{6}|13[0-9]{4})$'),
	CONSTRAINT "customers_mobile_ck" CHECK ("customers"."mobile" is null or "customers"."mobile" ~ '^[+]614[0-9]{8}$'),
	CONSTRAINT "customers_missing_channel_ck" CHECK (jsonb_typeof("customers"."missing_channel_reasons") = 'object' and ("customers"."phone" is null or "customers"."missing_channel_reasons" -> 'phone' is null) and ("customers"."mobile" is null or "customers"."missing_channel_reasons" -> 'mobile' is null) and ("customers"."email" is null or "customers"."missing_channel_reasons" -> 'email' is null)),
	CONSTRAINT "customers_notes_ck" CHECK ("customers"."notes" is null or char_length("customers"."notes") <= 2000),
	CONSTRAINT "customers_archived_ck" CHECK ("customers"."archived_at" is null or "customers"."archived_by" is not null),
	CONSTRAINT "customers_type_enum" CHECK ("customers"."type" in ('individual', 'organisation')),
	CONSTRAINT "customers_preferred_channel_enum" CHECK ("customers"."preferred_channel" in ('email', 'sms', 'phone'))
);
--> statement-breakpoint
CREATE TABLE "field_check_ins" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"site_id" uuid NOT NULL,
	"visit_id" uuid,
	"job_task_id" uuid,
	"user_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"device_id" uuid NOT NULL,
	"client_check_in_id" uuid NOT NULL,
	"latitude" double precision,
	"longitude" double precision,
	"accuracy_m" numeric(8, 2),
	"fix_time_utc" timestamp with time zone,
	"fix_age_s" integer,
	"provider" text,
	"is_mock" boolean DEFAULT false NOT NULL,
	"device_time" text NOT NULL,
	"device_time_utc" timestamp with time zone NOT NULL,
	"device_tz_offset_min" integer NOT NULL,
	"site_pin_history_id" uuid NOT NULL,
	"site_pin_version_no" integer NOT NULL,
	"distance_m_device" numeric(9, 2),
	"distance_m_server" numeric(9, 2),
	"radius_m" integer NOT NULL,
	"accuracy_limit_m" integer NOT NULL,
	"max_fix_age_s" integer NOT NULL,
	"within_radius" boolean,
	"accuracy_ok" boolean,
	"status" text NOT NULL,
	"accepted" boolean GENERATED ALWAYS AS (status in ('in_range', 'review_requested')) STORED NOT NULL,
	"flags" text[] DEFAULT array[]::text[] NOT NULL,
	"clock_drift_s" integer,
	"connectivity" text NOT NULL,
	"job_material_version" integer NOT NULL,
	"site_review_request_id" uuid,
	"server_received_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "field_check_ins_fix_pair_ck" CHECK (("field_check_ins"."latitude" is null) = ("field_check_ins"."longitude" is null)),
	CONSTRAINT "field_check_ins_fix_ck" CHECK ("field_check_ins"."latitude" is not null or "field_check_ins"."status" in ('no_fix', 'review_requested')),
	CONSTRAINT "field_check_ins_values_ck" CHECK (("field_check_ins"."accuracy_m" is null or "field_check_ins"."accuracy_m" >= 0) and ("field_check_ins"."fix_age_s" is null or "field_check_ins"."fix_age_s" >= 0) and ("field_check_ins"."distance_m_device" is null or "field_check_ins"."distance_m_device" >= 0) and ("field_check_ins"."distance_m_server" is null or "field_check_ins"."distance_m_server" >= 0) and "field_check_ins"."radius_m" > 0 and "field_check_ins"."accuracy_limit_m" > 0 and "field_check_ins"."max_fix_age_s" > 0 and "field_check_ins"."site_pin_version_no" >= 1 and "field_check_ins"."job_material_version" >= 1),
	CONSTRAINT "field_check_ins_in_range_ck" CHECK ("field_check_ins"."status" <> 'in_range' or ("field_check_ins"."within_radius" and "field_check_ins"."accuracy_ok" and "field_check_ins"."distance_m_server" is not null)),
	CONSTRAINT "field_check_ins_tz_offset_ck" CHECK ("field_check_ins"."device_tz_offset_min" between -840 and 840),
	CONSTRAINT "field_check_ins_provider_ck" CHECK ("field_check_ins"."provider" is null or char_length("field_check_ins"."provider") <= 40),
	CONSTRAINT "field_check_ins_status_enum" CHECK ("field_check_ins"."status" in ('in_range', 'out_of_range', 'low_accuracy', 'stale_fix', 'no_fix', 'mock_location', 'review_requested')),
	CONSTRAINT "field_check_ins_connectivity_enum" CHECK ("field_check_ins"."connectivity" in ('online', 'offline'))
);
--> statement-breakpoint
CREATE TABLE "field_submissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"material_version" integer NOT NULL,
	"client_submission_id" uuid NOT NULL,
	"submitted_by" uuid NOT NULL,
	"submitted_by_membership_id" uuid NOT NULL,
	"device_id" uuid NOT NULL,
	"device_time" timestamp with time zone NOT NULL,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"device_summary" jsonb NOT NULL,
	"server_summary" jsonb NOT NULL,
	"held_issue_ids" uuid[] DEFAULT array[]::uuid[] NOT NULL,
	"reviewer_membership_id" uuid,
	"status" text DEFAULT 'submitted' NOT NULL,
	"superseded_at" timestamp with time zone,
	"superseded_by_id" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "field_submissions_version_ck" CHECK ("field_submissions"."material_version" >= 1),
	CONSTRAINT "field_submissions_superseded_ck" CHECK (("field_submissions"."status" = 'superseded') = ("field_submissions"."superseded_at" is not null)),
	CONSTRAINT "field_submissions_summaries_ck" CHECK (jsonb_typeof("field_submissions"."device_summary") = 'object' and jsonb_typeof("field_submissions"."server_summary") = 'object'),
	CONSTRAINT "field_submissions_status_enum" CHECK ("field_submissions"."status" in ('submitted', 'superseded'))
);
--> statement-breakpoint
CREATE TABLE "job_assignment_groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"template_version_id" uuid NOT NULL,
	"group_code" text NOT NULL,
	"assignee_membership_id" uuid,
	"due_at" timestamp with time zone,
	"applied_at" timestamp with time zone,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "job_duplicate_warnings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"duplicate_job_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"match_details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"detected_at" timestamp with time zone DEFAULT now() NOT NULL,
	"acknowledged_at" timestamp with time zone,
	"acknowledged_by" uuid,
	"cleared_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "job_duplicate_warnings_pair_ck" CHECK ("job_duplicate_warnings"."job_id" <> "job_duplicate_warnings"."duplicate_job_id"),
	CONSTRAINT "job_duplicate_warnings_acknowledged_ck" CHECK ("job_duplicate_warnings"."status" <> 'acknowledged' or ("job_duplicate_warnings"."acknowledged_at" is not null and "job_duplicate_warnings"."acknowledged_by" is not null)),
	CONSTRAINT "job_duplicate_warnings_cleared_ck" CHECK ("job_duplicate_warnings"."status" <> 'cleared' or "job_duplicate_warnings"."cleared_at" is not null),
	CONSTRAINT "job_duplicate_warnings_details_ck" CHECK (jsonb_typeof("job_duplicate_warnings"."match_details") = 'object'),
	CONSTRAINT "job_duplicate_warnings_kind_enum" CHECK ("job_duplicate_warnings"."kind" in ('reference', 'site_date', 'similar_equipment')),
	CONSTRAINT "job_duplicate_warnings_status_enum" CHECK ("job_duplicate_warnings"."status" in ('open', 'acknowledged', 'cleared'))
);
--> statement-breakpoint
CREATE TABLE "job_equipment" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"line_no" integer NOT NULL,
	"category" text NOT NULL,
	"product_id" uuid NOT NULL,
	"product_version_id" uuid NOT NULL,
	"snapshot" jsonb NOT NULL,
	"snapshot_taken_at" timestamp with time zone DEFAULT now() NOT NULL,
	"snapshot_status" text DEFAULT 'valid' NOT NULL,
	"snapshot_refreshed_at" timestamp with time zone,
	"snapshot_refreshed_by" uuid,
	"listing_state" text,
	"listing_checked_on" date,
	"listing_checked_at" timestamp with time zone,
	"quantity" integer NOT NULL,
	"battery_aggregated_control" boolean,
	"battery_defaults_changed" boolean,
	"battery_settings" jsonb,
	"notes" text,
	"added_in_material_version" integer DEFAULT 1 NOT NULL,
	"removed_at" timestamp with time zone,
	"removed_by" uuid,
	"removal_reason" text,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "job_equipment_job_id_uq" UNIQUE("job_id","id"),
	CONSTRAINT "job_equipment_quantity_ck" CHECK ("job_equipment"."quantity" between 1 and 9999),
	CONSTRAINT "job_equipment_line_no_ck" CHECK ("job_equipment"."line_no" >= 1 and "job_equipment"."added_in_material_version" >= 1),
	CONSTRAINT "job_equipment_snapshot_ck" CHECK (jsonb_typeof("job_equipment"."snapshot") = 'object' and "job_equipment"."snapshot" ->> 'productId' = "job_equipment"."product_id"::text and "job_equipment"."snapshot" ->> 'productVersionId' = "job_equipment"."product_version_id"::text and "job_equipment"."snapshot" ->> 'category' = "job_equipment"."category"),
	CONSTRAINT "job_equipment_battery_ck" CHECK ("job_equipment"."category" = 'battery' or ("job_equipment"."battery_aggregated_control" is null and "job_equipment"."battery_defaults_changed" is null and "job_equipment"."battery_settings" is null)),
	CONSTRAINT "job_equipment_battery_settings_ck" CHECK ("job_equipment"."battery_settings" is null or (jsonb_typeof("job_equipment"."battery_settings") = 'object' and char_length(coalesce("job_equipment"."battery_settings" ->> 'description', '')) <= 1000)),
	CONSTRAINT "job_equipment_removed_ck" CHECK ("job_equipment"."removed_at" is null or ("job_equipment"."removed_by" is not null and "job_equipment"."removal_reason" is not null)),
	CONSTRAINT "job_equipment_refreshed_ck" CHECK ("job_equipment"."snapshot_refreshed_at" is null or "job_equipment"."snapshot_refreshed_by" is not null),
	CONSTRAINT "job_equipment_notes_ck" CHECK ("job_equipment"."notes" is null or char_length("job_equipment"."notes") <= 1000),
	CONSTRAINT "job_equipment_category_enum" CHECK ("job_equipment"."category" in ('panel', 'inverter', 'battery')),
	CONSTRAINT "job_equipment_snapshot_status_enum" CHECK ("job_equipment"."snapshot_status" in ('valid', 'stale', 'expired')),
	CONSTRAINT "job_equipment_listing_state_enum" CHECK ("job_equipment"."listing_state" in ('active', 'expiring', 'pending_verification', 'not_yet_listed', 'expired', 'retired'))
);
--> statement-breakpoint
CREATE TABLE "job_external_status_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"from_status" text,
	"to_status" text,
	"external_reference" text,
	"note" text,
	"changed_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "job_external_status_events_codes_ck" CHECK (("job_external_status_events"."from_status" is null or "job_external_status_events"."from_status" ~ '^[a-z][a-z0-9_]{0,39}$') and ("job_external_status_events"."to_status" is null or "job_external_status_events"."to_status" ~ '^[a-z][a-z0-9_]{0,39}$') and ("job_external_status_events"."from_status" is distinct from "job_external_status_events"."to_status" or "job_external_status_events"."external_reference" is not null)),
	CONSTRAINT "job_external_status_events_reference_ck" CHECK ("job_external_status_events"."external_reference" is null or char_length(btrim("job_external_status_events"."external_reference")) between 1 and 60),
	CONSTRAINT "job_external_status_events_note_ck" CHECK ("job_external_status_events"."note" is null or char_length("job_external_status_events"."note") <= 500)
);
--> statement-breakpoint
CREATE TABLE "job_material_changes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"from_version" integer NOT NULL,
	"to_version" integer NOT NULL,
	"source" text DEFAULT 'job_edit' NOT NULL,
	"fields" text[] NOT NULL,
	"summary" text NOT NULL,
	"reason" text NOT NULL,
	"changes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"invalidated" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"reopened_from_status" text,
	"changed_by" uuid,
	"changed_by_membership_id" uuid,
	"correlation_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "job_material_changes_version_ck" CHECK ("job_material_changes"."from_version" >= 1 and "job_material_changes"."to_version" = "job_material_changes"."from_version" + 1),
	CONSTRAINT "job_material_changes_reason_ck" CHECK (char_length(btrim("job_material_changes"."reason")) between 1 and 1000),
	CONSTRAINT "job_material_changes_fields_ck" CHECK (cardinality("job_material_changes"."fields") >= 1 and jsonb_typeof("job_material_changes"."changes") = 'array' and jsonb_typeof("job_material_changes"."invalidated") = 'object'),
	CONSTRAINT "job_material_changes_reopened_ck" CHECK ("job_material_changes"."reopened_from_status" is null or "job_material_changes"."reopened_from_status" in ('approved', 'exported')),
	CONSTRAINT "job_material_changes_source_enum" CHECK ("job_material_changes"."source" in ('job_edit', 'template_migration')),
	CONSTRAINT "job_material_changes_reopened_from_status_enum" CHECK ("job_material_changes"."reopened_from_status" in ('draft', 'assigned', 'in_progress', 'field_submitted', 'in_review', 'correction', 'approved', 'exported', 'on_hold', 'cancelled'))
);
--> statement-breakpoint
CREATE TABLE "job_number_sequences" (
	"company_id" uuid PRIMARY KEY NOT NULL,
	"prefix" text NOT NULL,
	"next_value" integer NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "job_number_sequences_prefix_ck" CHECK ("job_number_sequences"."prefix" ~ '^[A-Z][A-Z0-9]{0,5}$'),
	CONSTRAINT "job_number_sequences_next_ck" CHECK ("job_number_sequences"."next_value" >= 1)
);
--> statement-breakpoint
CREATE TABLE "job_package_downloads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"device_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"material_version" integer NOT NULL,
	"package_version" integer NOT NULL,
	"trigger" text NOT NULL,
	"downloaded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "job_package_downloads_versions_ck" CHECK ("job_package_downloads"."material_version" >= 1 and "job_package_downloads"."package_version" >= 1),
	CONSTRAINT "job_package_downloads_trigger_enum" CHECK ("job_package_downloads"."trigger" in ('assignment_push', 'job_opened', 'prepare_offline', 'app_start'))
);
--> statement-breakpoint
CREATE TABLE "job_reassignment_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"reassignment_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"group_code" text,
	"job_task_id" uuid,
	"from_membership_id" uuid,
	"to_membership_id" uuid,
	"moved_task_count" integer DEFAULT 0 NOT NULL,
	"previous_due_at" timestamp with time zone,
	"new_due_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "job_reassignment_items_target_ck" CHECK ("job_reassignment_items"."group_code" is not null or "job_reassignment_items"."job_task_id" is not null),
	CONSTRAINT "job_reassignment_items_change_ck" CHECK (("job_reassignment_items"."from_membership_id" is distinct from "job_reassignment_items"."to_membership_id" or "job_reassignment_items"."previous_due_at" is distinct from "job_reassignment_items"."new_due_at") and "job_reassignment_items"."moved_task_count" >= 0)
);
--> statement-breakpoint
CREATE TABLE "job_reassignments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"reason" text NOT NULL,
	"material_version" integer NOT NULL,
	"idempotency_key" text,
	"changed_by" uuid NOT NULL,
	"changed_by_membership_id" uuid,
	"correlation_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "job_reassignments_reason_ck" CHECK (char_length(btrim("job_reassignments"."reason")) between 1 and 500)
);
--> statement-breakpoint
CREATE TABLE "job_state_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"from_status" text,
	"to_status" text NOT NULL,
	"material_version" integer NOT NULL,
	"reason_code" text,
	"reason" text,
	"actor_type" text DEFAULT 'user' NOT NULL,
	"actor_user_id" uuid,
	"actor_membership_id" uuid,
	"correlation_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "job_state_history_change_ck" CHECK ("job_state_history"."from_status" is distinct from "job_state_history"."to_status"),
	CONSTRAINT "job_state_history_version_ck" CHECK ("job_state_history"."material_version" >= 1),
	CONSTRAINT "job_state_history_reason_ck" CHECK ("job_state_history"."reason" is null or char_length("job_state_history"."reason") <= 1000),
	CONSTRAINT "job_state_history_actor_ck" CHECK ("job_state_history"."actor_type" <> 'user' or "job_state_history"."actor_user_id" is not null),
	CONSTRAINT "job_state_history_from_status_enum" CHECK ("job_state_history"."from_status" in ('draft', 'assigned', 'in_progress', 'field_submitted', 'in_review', 'correction', 'approved', 'exported', 'on_hold', 'cancelled')),
	CONSTRAINT "job_state_history_to_status_enum" CHECK ("job_state_history"."to_status" in ('draft', 'assigned', 'in_progress', 'field_submitted', 'in_review', 'correction', 'approved', 'exported', 'on_hold', 'cancelled')),
	CONSTRAINT "job_state_history_actor_type_enum" CHECK ("job_state_history"."actor_type" in ('user', 'system', 'support', 'signer', 'provider'))
);
--> statement-breakpoint
CREATE TABLE "job_task_slots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"job_task_id" uuid NOT NULL,
	"slot_no" integer NOT NULL,
	"label" text NOT NULL,
	"job_equipment_id" uuid,
	"unit_no" integer,
	"module_no" integer,
	"subject_membership_id" uuid,
	"applicability" text DEFAULT 'required' NOT NULL,
	"not_required_reason" text,
	"added_in_material_version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "job_task_slots_no_uq" UNIQUE("job_task_id","slot_no"),
	CONSTRAINT "job_task_slots_numbers_ck" CHECK ("job_task_slots"."slot_no" >= 1 and "job_task_slots"."added_in_material_version" >= 1 and ("job_task_slots"."unit_no" is null or "job_task_slots"."unit_no" >= 1) and ("job_task_slots"."module_no" is null or ("job_task_slots"."module_no" >= 1 and "job_task_slots"."unit_no" is not null))),
	CONSTRAINT "job_task_slots_label_ck" CHECK (char_length(btrim("job_task_slots"."label")) between 1 and 120),
	CONSTRAINT "job_task_slots_not_required_ck" CHECK ("job_task_slots"."applicability" = 'required' or "job_task_slots"."not_required_reason" is not null),
	CONSTRAINT "job_task_slots_applicability_enum" CHECK ("job_task_slots"."applicability" in ('required', 'not_required'))
);
--> statement-breakpoint
CREATE TABLE "job_tasks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"task_definition_id" uuid NOT NULL,
	"template_version_id" uuid NOT NULL,
	"code" text NOT NULL,
	"label" text NOT NULL,
	"stage" text NOT NULL,
	"display_order" integer NOT NULL,
	"evidence_type" text NOT NULL,
	"assignment_group_code" text,
	"added_in_material_version" integer DEFAULT 1 NOT NULL,
	"subject_membership_id" uuid,
	"job_equipment_id" uuid,
	"required_quantity" integer NOT NULL,
	"accepted_quantity" integer DEFAULT 0 NOT NULL,
	"submitted_quantity" integer DEFAULT 0 NOT NULL,
	"applicability" text DEFAULT 'required' NOT NULL,
	"not_required_reason" text,
	"assignee_membership_id" uuid,
	"assignee_role" text,
	"assigned_at" timestamp with time zone,
	"assigned_by" uuid,
	"due_at" timestamp with time zone,
	"status" text DEFAULT 'not_started' NOT NULL,
	"locked_reason" text,
	"current_attempt_id" uuid,
	"started_at" timestamp with time zone,
	"submitted_at" timestamp with time zone,
	"returned_at" timestamp with time zone,
	"accepted_by" uuid,
	"accepted_at" timestamp with time zone,
	"stage_closed_at" timestamp with time zone,
	"stage_closed_reason" text,
	"stage_closed_by" uuid,
	"last_activity_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "job_tasks_instance_uq" UNIQUE NULLS NOT DISTINCT("job_id","task_definition_id","subject_membership_id","job_equipment_id"),
	CONSTRAINT "job_tasks_job_id_uq" UNIQUE("job_id","id"),
	CONSTRAINT "job_tasks_quantity_ck" CHECK ("job_tasks"."required_quantity" >= 0 and "job_tasks"."accepted_quantity" >= 0 and "job_tasks"."submitted_quantity" >= 0),
	CONSTRAINT "job_tasks_not_required_reason_ck" CHECK ("job_tasks"."applicability" = 'required' or "job_tasks"."not_required_reason" is not null),
	CONSTRAINT "job_tasks_status_applicability_ck" CHECK (("job_tasks"."status" = 'not_required') = ("job_tasks"."applicability" = 'not_required')),
	CONSTRAINT "job_tasks_accepted_ck" CHECK ("job_tasks"."status" <> 'accepted' or "job_tasks"."accepted_at" is not null),
	CONSTRAINT "job_tasks_blocked_ck" CHECK ("job_tasks"."status" <> 'blocked' or "job_tasks"."locked_reason" is not null),
	CONSTRAINT "job_tasks_stage_closed_ck" CHECK (("job_tasks"."stage_closed_at" is null) = ("job_tasks"."stage_closed_reason" is null)),
	CONSTRAINT "job_tasks_added_version_ck" CHECK ("job_tasks"."added_in_material_version" >= 1),
	CONSTRAINT "job_tasks_submitted_ck" CHECK ("job_tasks"."status" <> 'submitted' or "job_tasks"."submitted_at" is not null),
	CONSTRAINT "job_tasks_stage_enum" CHECK ("job_tasks"."stage" in ('arrival', 'baseline', 'equipment', 'installation', 'storage', 'completion', 'field_handoff', 'correction', 'signatures', 'documents', 'office_review', 'export')),
	CONSTRAINT "job_tasks_evidence_type_enum" CHECK ("job_tasks"."evidence_type" in ('location', 'photo', 'selfie', 'serial_scan', 'label_photo', 'signature', 'document', 'review', 'checklist')),
	CONSTRAINT "job_tasks_applicability_enum" CHECK ("job_tasks"."applicability" in ('required', 'not_required')),
	CONSTRAINT "job_tasks_assignee_role_enum" CHECK ("job_tasks"."assignee_role" in ('assigned_field_user', 'installer', 'technician', 'designer', 'electrician', 'field_lead', 'reviewer', 'company_user', 'customer')),
	CONSTRAINT "job_tasks_status_enum" CHECK ("job_tasks"."status" in ('not_started', 'in_progress', 'submitted', 'accepted', 'returned', 'on_hold', 'not_required', 'blocked')),
	CONSTRAINT "job_tasks_stage_closed_reason_enum" CHECK ("job_tasks"."stage_closed_reason" in ('later_stage_accepted', 'field_submitted', 'office_marked'))
);
--> statement-breakpoint
CREATE TABLE "job_team" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"job_role" text NOT NULL,
	"is_primary" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'planned' NOT NULL,
	"credential_status" text,
	"credential_checked_at" timestamp with time zone,
	"credential_id" uuid,
	"credential_check" jsonb,
	"availability_status" text,
	"availability_checked_at" timestamp with time zone,
	"assigned_by" uuid,
	"assigned_at" timestamp with time zone DEFAULT now() NOT NULL,
	"notified_at" timestamp with time zone,
	"removed_at" timestamp with time zone,
	"removed_by" uuid,
	"removal_reason" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "job_team_removed_ck" CHECK (("job_team"."status" = 'removed') = ("job_team"."removed_at" is not null)),
	CONSTRAINT "job_team_removal_reason_ck" CHECK ("job_team"."status" <> 'removed' or "job_team"."notified_at" is null or "job_team"."removal_reason" is not null),
	CONSTRAINT "job_team_active_ck" CHECK ("job_team"."status" <> 'active' or "job_team"."notified_at" is not null),
	CONSTRAINT "job_team_removal_reason_length_ck" CHECK ("job_team"."removal_reason" is null or char_length("job_team"."removal_reason") <= 500),
	CONSTRAINT "job_team_availability_ck" CHECK ("job_team"."availability_status" is null or "job_team"."availability_checked_at" is not null),
	CONSTRAINT "job_team_dispatch_check_ck" CHECK ("job_team"."notified_at" is null or ("job_team"."credential_check" is not null and "job_team"."credential_status" is not null)),
	CONSTRAINT "job_team_dispatch_credential_ck" CHECK ("job_team"."notified_at" is null or "job_team"."credential_status" in ('verified', 'not_required')),
	CONSTRAINT "job_team_lead_ck" CHECK (not "job_team"."is_primary" or ("job_team"."job_role" in ('installer', 'field_lead') and "job_team"."status" <> 'removed')),
	CONSTRAINT "job_team_job_role_enum" CHECK ("job_team"."job_role" in ('installer', 'designer', 'electrician', 'technician', 'field_lead')),
	CONSTRAINT "job_team_status_enum" CHECK ("job_team"."status" in ('planned', 'active', 'removed')),
	CONSTRAINT "job_team_credential_status_enum" CHECK ("job_team"."credential_status" in ('verified', 'not_required', 'pending', 'expired', 'missing', 'out_of_scope', 'no_app_access', 'not_activated', 'suspended')),
	CONSTRAINT "job_team_availability_status_enum" CHECK ("job_team"."availability_status" in ('available', 'booked', 'leave', 'unavailable'))
);
--> statement-breakpoint
CREATE TABLE "job_template_migrations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"from_template_version_id" uuid NOT NULL,
	"to_template_version_id" uuid NOT NULL,
	"from_material_version" integer NOT NULL,
	"differences" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" text DEFAULT 'proposed' NOT NULL,
	"reason" text NOT NULL,
	"requested_by" uuid NOT NULL,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reviewed_by" uuid,
	"reviewed_at" timestamp with time zone,
	"review_note" text,
	"applied_at" timestamp with time zone,
	"applied_by" uuid,
	"material_change_id" uuid,
	"idempotency_key" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "job_template_migrations_versions_ck" CHECK ("job_template_migrations"."from_template_version_id" <> "job_template_migrations"."to_template_version_id" and "job_template_migrations"."from_material_version" >= 1),
	CONSTRAINT "job_template_migrations_reason_ck" CHECK (char_length(btrim("job_template_migrations"."reason")) between 1 and 1000),
	CONSTRAINT "job_template_migrations_differences_ck" CHECK (jsonb_typeof("job_template_migrations"."differences") = 'array'),
	CONSTRAINT "job_template_migrations_review_ck" CHECK (("job_template_migrations"."status" in ('proposed', 'withdrawn') or ("job_template_migrations"."reviewed_by" is not null and "job_template_migrations"."reviewed_at" is not null and "job_template_migrations"."reviewed_by" <> "job_template_migrations"."requested_by")) and ("job_template_migrations"."status" <> 'rejected' or "job_template_migrations"."review_note" is not null)),
	CONSTRAINT "job_template_migrations_applied_ck" CHECK (("job_template_migrations"."status" = 'applied') = ("job_template_migrations"."applied_at" is not null) and ("job_template_migrations"."status" <> 'applied' or ("job_template_migrations"."applied_by" is not null and "job_template_migrations"."material_change_id" is not null))),
	CONSTRAINT "job_template_migrations_note_ck" CHECK ("job_template_migrations"."review_note" is null or char_length("job_template_migrations"."review_note") <= 1000),
	CONSTRAINT "job_template_migrations_status_enum" CHECK ("job_template_migrations"."status" in ('proposed', 'approved', 'rejected', 'withdrawn', 'applied'))
);
--> statement-breakpoint
CREATE TABLE "job_visit_members" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"visit_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"job_team_id" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"removed_at" timestamp with time zone,
	"removed_by" uuid,
	CONSTRAINT "job_visit_members_removed_ck" CHECK ("job_visit_members"."removed_at" is null or "job_visit_members"."removed_by" is not null)
);
--> statement-breakpoint
CREATE TABLE "job_visits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"visit_no" integer DEFAULT 1 NOT NULL,
	"visit_type" text DEFAULT 'installation' NOT NULL,
	"label" text,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'scheduled' NOT NULL,
	"check_in_at" timestamp with time zone,
	"check_out_at" timestamp with time zone,
	"notes" text,
	"completed_at" timestamp with time zone,
	"completed_by" uuid,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" uuid,
	"cancel_reason" text,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "job_visits_job_id_uq" UNIQUE("job_id","id"),
	CONSTRAINT "job_visits_period_ck" CHECK ("job_visits"."ends_at" > "job_visits"."starts_at"),
	CONSTRAINT "job_visits_no_ck" CHECK ("job_visits"."visit_no" >= 1),
	CONSTRAINT "job_visits_label_ck" CHECK ("job_visits"."label" is null or char_length("job_visits"."label") <= 60),
	CONSTRAINT "job_visits_cancelled_ck" CHECK ("job_visits"."status" <> 'cancelled' or ("job_visits"."cancelled_at" is not null and "job_visits"."cancel_reason" is not null)),
	CONSTRAINT "job_visits_check_times_ck" CHECK ("job_visits"."check_out_at" is null or ("job_visits"."check_in_at" is not null and "job_visits"."check_out_at" >= "job_visits"."check_in_at")),
	CONSTRAINT "job_visits_completed_ck" CHECK ("job_visits"."status" <> 'completed' or "job_visits"."completed_at" is not null),
	CONSTRAINT "job_visits_text_ck" CHECK (("job_visits"."notes" is null or char_length("job_visits"."notes") <= 1000) and ("job_visits"."cancel_reason" is null or char_length("job_visits"."cancel_reason") <= 500)),
	CONSTRAINT "job_visits_visit_type_enum" CHECK ("job_visits"."visit_type" in ('installation', 'inspection', 'site_check', 'return_visit')),
	CONSTRAINT "job_visits_status_enum" CHECK ("job_visits"."status" in ('scheduled', 'in_progress', 'completed', 'cancelled'))
);
--> statement-breakpoint
CREATE TABLE "jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"job_number" text NOT NULL,
	"job_sequence_no" integer NOT NULL,
	"reference" text,
	"name" text,
	"job_type" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"status_changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"material_version" integer DEFAULT 1 NOT NULL,
	"package_version" integer DEFAULT 1 NOT NULL,
	"package_updated_at" timestamp with time zone,
	"partner_id" uuid,
	"retailer_id" uuid,
	"customer_id" uuid,
	"site_id" uuid,
	"client_type" text,
	"account_manager_membership_id" uuid,
	"reviewer_membership_id" uuid,
	"installation_date" date,
	"scheduled_start_at" timestamp with time zone,
	"scheduled_end_at" timestamp with time zone,
	"grid_connection" text,
	"nmi" text,
	"meter_number" text,
	"grid_application_ref" text,
	"classification" text,
	"previous_system" jsonb,
	"building_status" text,
	"property_use" text,
	"storeys" integer,
	"mounting" text,
	"deeming_period_mode" text,
	"deeming_period_years" integer,
	"deeming_rule_version_id" uuid,
	"pv_system_class" text,
	"previous_failed_claim" boolean,
	"previous_failed_claim_notes" text,
	"multiple_systems_at_address" boolean,
	"meter_box_separate" boolean,
	"required_board_count" integer DEFAULT 1 NOT NULL,
	"coes_required" boolean DEFAULT true NOT NULL,
	"notes" text,
	"template_version_id" uuid,
	"wizard_step" text DEFAULT 'customer' NOT NULL,
	"completed_steps" text[] DEFAULT array[]::text[] NOT NULL,
	"visited_steps" text[] DEFAULT array[]::text[] NOT NULL,
	"validation_status" text DEFAULT 'not_checked' NOT NULL,
	"missing_required_count" integer DEFAULT 0 NOT NULL,
	"before_approval_count" integer DEFAULT 0 NOT NULL,
	"validation_checked_at" timestamp with time zone,
	"dc_kw" numeric(10, 3),
	"ac_kw" numeric(10, 3),
	"battery_nominal_kwh" numeric(10, 3),
	"battery_usable_kwh" numeric(10, 3),
	"panel_count" integer DEFAULT 0 NOT NULL,
	"inverter_count" integer DEFAULT 0 NOT NULL,
	"battery_module_count" integer DEFAULT 0 NOT NULL,
	"current_estimate_id" uuid,
	"estimate_status" text DEFAULT 'none' NOT NULL,
	"estimated_stcs" integer,
	"estimated_pv_stcs" integer,
	"estimated_battery_stcs" integer,
	"estimate_updated_at" timestamp with time zone,
	"product_verified" boolean DEFAULT false NOT NULL,
	"installation_verified" boolean DEFAULT false NOT NULL,
	"audit_issue_state" text DEFAULT 'none' NOT NULL,
	"read_model_updated_at" timestamp with time zone,
	"create_idempotency_key" text,
	"assign_idempotency_key" text,
	"assigned_at" timestamp with time zone,
	"assigned_by" uuid,
	"first_field_activity_at" timestamp with time zone,
	"first_field_activity_by" uuid,
	"field_submitted_at" timestamp with time zone,
	"field_submitted_by" uuid,
	"latest_field_submission_id" uuid,
	"review_started_at" timestamp with time zone,
	"review_started_by" uuid,
	"correction_requested_at" timestamp with time zone,
	"correction_requested_by" uuid,
	"approved_at" timestamp with time zone,
	"approved_by" uuid,
	"approved_material_version" integer,
	"exported_at" timestamp with time zone,
	"exported_by" uuid,
	"on_hold_at" timestamp with time zone,
	"on_hold_by" uuid,
	"hold_reason" text,
	"status_before_hold" text,
	"reopened_at" timestamp with time zone,
	"reopened_by" uuid,
	"reopen_reason" text,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" uuid,
	"cancel_reason_code" text,
	"cancel_reason" text,
	"external_status" text,
	"external_reference" text,
	"external_status_updated_at" timestamp with time zone,
	"external_status_updated_by" uuid,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "jobs_number_ck" CHECK ("jobs"."job_sequence_no" >= 1 and "jobs"."job_number" ~ '^[A-Z][A-Z0-9]{0,5}-[1-9][0-9]*$' and "jobs"."job_number" = split_part("jobs"."job_number", '-', 1) || '-' || "jobs"."job_sequence_no"::text),
	CONSTRAINT "jobs_storeys_ck" CHECK ("jobs"."storeys" is null or "jobs"."storeys" between 1 and 3),
	CONSTRAINT "jobs_name_ck" CHECK ("jobs"."name" is null or char_length(btrim("jobs"."name")) between 1 and 120),
	CONSTRAINT "jobs_reference_ck" CHECK ("jobs"."reference" is null or (char_length("jobs"."reference") between 1 and 40 and "jobs"."reference" ~ '^[A-Za-z0-9 _/-]+$')),
	CONSTRAINT "jobs_nmi_ck" CHECK ("jobs"."nmi" is null or "jobs"."nmi" ~ '^[A-Z0-9]{10,11}$'),
	CONSTRAINT "jobs_meter_number_ck" CHECK ("jobs"."meter_number" is null or "jobs"."meter_number" ~ '^[A-Za-z0-9-]{1,20}$'),
	CONSTRAINT "jobs_grid_application_ref_ck" CHECK ("jobs"."grid_application_ref" is null or char_length("jobs"."grid_application_ref") <= 40),
	CONSTRAINT "jobs_text_lengths_ck" CHECK (("jobs"."notes" is null or char_length("jobs"."notes") <= 2000) and ("jobs"."previous_failed_claim_notes" is null or char_length("jobs"."previous_failed_claim_notes") <= 1000) and ("jobs"."hold_reason" is null or char_length("jobs"."hold_reason") <= 500) and ("jobs"."cancel_reason" is null or char_length("jobs"."cancel_reason") <= 500) and ("jobs"."reopen_reason" is null or char_length("jobs"."reopen_reason") <= 500)),
	CONSTRAINT "jobs_schedule_ck" CHECK ("jobs"."scheduled_start_at" is null or "jobs"."scheduled_end_at" is null or "jobs"."scheduled_end_at" > "jobs"."scheduled_start_at"),
	CONSTRAINT "jobs_deeming_ck" CHECK (("jobs"."deeming_period_mode" is distinct from 'specified' or "jobs"."deeming_period_years" is not null) and ("jobs"."deeming_period_years" is null or "jobs"."deeming_period_years" > 0)),
	CONSTRAINT "jobs_versions_ck" CHECK ("jobs"."material_version" >= 1 and "jobs"."package_version" >= 1 and ("jobs"."approved_material_version" is null or "jobs"."approved_material_version" between 1 and "jobs"."material_version")),
	CONSTRAINT "jobs_counts_ck" CHECK ("jobs"."panel_count" >= 0 and "jobs"."inverter_count" >= 0 and "jobs"."battery_module_count" >= 0 and "jobs"."missing_required_count" >= 0 and "jobs"."before_approval_count" >= 0 and ("jobs"."estimated_stcs" is null or "jobs"."estimated_stcs" >= 0)),
	CONSTRAINT "jobs_validation_ck" CHECK ("jobs"."validation_status" <> 'ready' or "jobs"."missing_required_count" = 0),
	CONSTRAINT "jobs_required_board_count_ck" CHECK ("jobs"."required_board_count" >= 1),
	CONSTRAINT "jobs_estimate_ck" CHECK (("jobs"."estimate_status" = 'current') = ("jobs"."estimated_stcs" is not null) and ("jobs"."estimated_pv_stcs" is null or "jobs"."estimated_pv_stcs" >= 0) and ("jobs"."estimated_battery_stcs" is null or "jobs"."estimated_battery_stcs" >= 0) and ("jobs"."estimated_pv_stcs" is null or "jobs"."estimated_battery_stcs" is null or "jobs"."estimated_stcs" = "jobs"."estimated_pv_stcs" + "jobs"."estimated_battery_stcs") and ("jobs"."estimate_status" = 'none' or "jobs"."estimate_updated_at" is not null)),
	CONSTRAINT "jobs_assigned_grid_ck" CHECK ("jobs"."status" in ('draft', 'cancelled') or ("jobs"."grid_connection" is not null and "jobs"."client_type" is not null and ("jobs"."grid_connection" = 'stand_alone' or "jobs"."nmi" is not null) and not ("jobs"."job_type" = 'PV' and "jobs"."grid_connection" = 'grid_with_storage') and not ("jobs"."job_type" = 'PVB' and "jobs"."grid_connection" = 'grid_connected'))),
	CONSTRAINT "jobs_assigned_fields_ck" CHECK ("jobs"."status" in ('draft', 'cancelled') or ("jobs"."customer_id" is not null and "jobs"."site_id" is not null and "jobs"."installation_date" is not null and "jobs"."template_version_id" is not null and "jobs"."assigned_at" is not null)),
	CONSTRAINT "jobs_field_submitted_ck" CHECK ("jobs"."status" <> 'field_submitted' or "jobs"."field_submitted_at" is not null),
	CONSTRAINT "jobs_approved_ck" CHECK ("jobs"."status" not in ('approved', 'exported') or ("jobs"."approved_at" is not null and "jobs"."approved_by" is not null and "jobs"."approved_material_version" is not null)),
	CONSTRAINT "jobs_exported_ck" CHECK ("jobs"."status" <> 'exported' or "jobs"."exported_at" is not null),
	CONSTRAINT "jobs_on_hold_ck" CHECK (("jobs"."status" <> 'on_hold' or ("jobs"."on_hold_at" is not null and "jobs"."hold_reason" is not null and "jobs"."status_before_hold" is not null)) and ("jobs"."status_before_hold" is null or "jobs"."status_before_hold" in ('assigned', 'in_progress', 'field_submitted', 'in_review', 'correction'))),
	CONSTRAINT "jobs_cancelled_ck" CHECK (("jobs"."status" <> 'cancelled' or ("jobs"."cancelled_at" is not null and "jobs"."cancel_reason_code" is not null)) and ("jobs"."cancel_reason_code" is distinct from 'other' or "jobs"."cancel_reason" is not null)),
	CONSTRAINT "jobs_reopened_ck" CHECK ("jobs"."reopened_at" is null or "jobs"."reopen_reason" is not null),
	CONSTRAINT "jobs_external_status_ck" CHECK (("jobs"."external_status" is null or "jobs"."external_status" ~ '^[a-z][a-z0-9_]{0,39}$') and ("jobs"."external_reference" is null or char_length(btrim("jobs"."external_reference")) between 1 and 60) and (("jobs"."external_status" is null and "jobs"."external_reference" is null) or ("jobs"."external_status_updated_at" is not null and "jobs"."external_status_updated_by" is not null))),
	CONSTRAINT "jobs_job_type_enum" CHECK ("jobs"."job_type" in ('PV', 'PVB')),
	CONSTRAINT "jobs_status_enum" CHECK ("jobs"."status" in ('draft', 'assigned', 'in_progress', 'field_submitted', 'in_review', 'correction', 'approved', 'exported', 'on_hold', 'cancelled')),
	CONSTRAINT "jobs_client_type_enum" CHECK ("jobs"."client_type" in ('individual', 'organisation')),
	CONSTRAINT "jobs_grid_connection_enum" CHECK ("jobs"."grid_connection" in ('grid_connected', 'grid_with_storage', 'stand_alone')),
	CONSTRAINT "jobs_classification_enum" CHECK ("jobs"."classification" in ('new', 'replacement', 'additional', 'extension')),
	CONSTRAINT "jobs_building_status_enum" CHECK ("jobs"."building_status" in ('existing', 'new_build', 'under_construction')),
	CONSTRAINT "jobs_property_use_enum" CHECK ("jobs"."property_use" in ('residential', 'school', 'commercial', 'other')),
	CONSTRAINT "jobs_mounting_enum" CHECK ("jobs"."mounting" in ('building', 'ground')),
	CONSTRAINT "jobs_deeming_period_mode_enum" CHECK ("jobs"."deeming_period_mode" in ('maximum', 'specified')),
	CONSTRAINT "jobs_wizard_step_enum" CHECK ("jobs"."wizard_step" in ('customer', 'site', 'equipment', 'details', 'team', 'review')),
	CONSTRAINT "jobs_validation_status_enum" CHECK ("jobs"."validation_status" in ('not_checked', 'incomplete', 'ready')),
	CONSTRAINT "jobs_estimate_status_enum" CHECK ("jobs"."estimate_status" in ('none', 'current', 'unavailable', 'invalidated')),
	CONSTRAINT "jobs_audit_issue_state_enum" CHECK ("jobs"."audit_issue_state" in ('none', 'open', 'escalated')),
	CONSTRAINT "jobs_status_before_hold_enum" CHECK ("jobs"."status_before_hold" in ('draft', 'assigned', 'in_progress', 'field_submitted', 'in_review', 'correction', 'approved', 'exported', 'on_hold', 'cancelled')),
	CONSTRAINT "jobs_cancel_reason_code_enum" CHECK ("jobs"."cancel_reason_code" in ('draft_discarded', 'customer_cancelled', 'duplicate', 'other'))
);
--> statement-breakpoint
CREATE TABLE "site_pin_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"site_id" uuid NOT NULL,
	"version_no" integer NOT NULL,
	"latitude" double precision NOT NULL,
	"longitude" double precision NOT NULL,
	"source" text NOT NULL,
	"distance_from_address_m" numeric(9, 2),
	"job_id" uuid,
	"after_assignment" boolean DEFAULT false NOT NULL,
	"site_review_request_id" uuid,
	"reason" text,
	"changed_by" uuid,
	"changed_by_membership_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "site_pin_history_site_id_uq" UNIQUE("site_id","id"),
	CONSTRAINT "site_pin_history_version_ck" CHECK ("site_pin_history"."version_no" >= 1),
	CONSTRAINT "site_pin_history_bounds_ck" CHECK ("site_pin_history"."latitude" between -44 and -9 and "site_pin_history"."longitude" between 112 and 160),
	CONSTRAINT "site_pin_history_distance_ck" CHECK ("site_pin_history"."distance_from_address_m" is null or "site_pin_history"."distance_from_address_m" >= 0),
	CONSTRAINT "site_pin_history_reason_ck" CHECK ("site_pin_history"."reason" is null or char_length("site_pin_history"."reason") <= 500),
	CONSTRAINT "site_pin_history_after_assignment_ck" CHECK (not "site_pin_history"."after_assignment" or ("site_pin_history"."job_id" is not null and char_length(btrim(coalesce("site_pin_history"."reason", ''))) >= 1)),
	CONSTRAINT "site_pin_history_source_enum" CHECK ("site_pin_history"."source" in ('geocoded', 'manual', 'device'))
);
--> statement-breakpoint
CREATE TABLE "site_review_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"site_id" uuid NOT NULL,
	"site_pin_history_id" uuid NOT NULL,
	"site_pin_version_no" integer NOT NULL,
	"client_request_id" uuid NOT NULL,
	"reason" text NOT NULL,
	"note" text NOT NULL,
	"raised_by" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"device_id" uuid NOT NULL,
	"latitude" double precision,
	"longitude" double precision,
	"accuracy_m" numeric(8, 2),
	"fix_time_utc" timestamp with time zone,
	"fix_age_s" integer,
	"provider" text,
	"is_mock" boolean DEFAULT false NOT NULL,
	"distance_m_device" numeric(9, 2),
	"distance_m_server" numeric(9, 2),
	"device_time" text,
	"device_time_utc" timestamp with time zone,
	"check_in_client_id" uuid,
	"check_in_id" uuid,
	"connectivity" text,
	"server_received_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "site_review_requests_note_ck" CHECK (char_length(btrim("site_review_requests"."note")) between 10 and 500),
	CONSTRAINT "site_review_requests_fix_pair_ck" CHECK (("site_review_requests"."latitude" is null) = ("site_review_requests"."longitude" is null)),
	CONSTRAINT "site_review_requests_values_ck" CHECK (("site_review_requests"."accuracy_m" is null or "site_review_requests"."accuracy_m" >= 0) and ("site_review_requests"."fix_age_s" is null or "site_review_requests"."fix_age_s" >= 0) and ("site_review_requests"."distance_m_device" is null or "site_review_requests"."distance_m_device" >= 0) and ("site_review_requests"."distance_m_server" is null or "site_review_requests"."distance_m_server" >= 0) and "site_review_requests"."site_pin_version_no" >= 1),
	CONSTRAINT "site_review_requests_provider_ck" CHECK ("site_review_requests"."provider" is null or char_length("site_review_requests"."provider") <= 40),
	CONSTRAINT "site_review_requests_reason_enum" CHECK ("site_review_requests"."reason" in ('pin_incorrect', 'gps_unreliable', 'other')),
	CONSTRAINT "site_review_requests_connectivity_enum" CHECK ("site_review_requests"."connectivity" in ('online', 'offline'))
);
--> statement-breakpoint
CREATE TABLE "sites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"unit_type" text,
	"unit_number" text,
	"street_number" text,
	"street_name" text,
	"street_type" text,
	"suburb" text,
	"state" text,
	"postcode" text,
	"country" text DEFAULT 'AU' NOT NULL,
	"formatted_address" text,
	"timezone" text,
	"address_latitude" double precision,
	"address_longitude" double precision,
	"latitude" double precision,
	"longitude" double precision,
	"pin_version" integer DEFAULT 0 NOT NULL,
	"current_pin_history_id" uuid,
	"pin_status" text DEFAULT 'unconfirmed' NOT NULL,
	"pin_source" text,
	"pin_confirmed_by" uuid,
	"pin_confirmed_at" timestamp with time zone,
	"address_changed_at" timestamp with time zone,
	"geocode_provider" text,
	"geocode_reference" text,
	"geocode_status" text DEFAULT 'not_checked' NOT NULL,
	"geocoded_at" timestamp with time zone,
	"postal_same_as_site" boolean DEFAULT true NOT NULL,
	"postal_address" jsonb,
	"access_notes" text,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "sites_customer_id_uq" UNIQUE("customer_id","id"),
	CONSTRAINT "sites_geocoded_ck" CHECK ("sites"."geocode_status" in ('not_checked', 'unavailable') or "sites"."geocoded_at" is not null),
	CONSTRAINT "sites_coordinates_ck" CHECK (("sites"."latitude" is null) = ("sites"."longitude" is null)),
	CONSTRAINT "sites_address_point_ck" CHECK (("sites"."address_latitude" is null) = ("sites"."address_longitude" is null)),
	CONSTRAINT "sites_pin_bounds_ck" CHECK (("sites"."latitude" is null or ("sites"."latitude" between -44 and -9 and "sites"."longitude" between 112 and 160)) and ("sites"."address_latitude" is null or ("sites"."address_latitude" between -44 and -9 and "sites"."address_longitude" between 112 and 160))),
	CONSTRAINT "sites_country_ck" CHECK ("sites"."country" = 'AU'),
	CONSTRAINT "sites_state_ck" CHECK ("sites"."state" is null or "sites"."state" ~ '^(NSW|VIC|QLD|SA|WA|TAS|NT|ACT)$'),
	CONSTRAINT "sites_postcode_ck" CHECK ("sites"."postcode" is null or "sites"."postcode" ~ '^(0[2-9][0-9]{2}|[1-9][0-9]{3})$'),
	CONSTRAINT "sites_street_number_ck" CHECK ("sites"."street_number" is null or "sites"."street_number" ~ '^[0-9]{1,5}[A-Za-z]?(-[0-9]{1,5}[A-Za-z]?)?$'),
	CONSTRAINT "sites_address_lengths_ck" CHECK (("sites"."unit_number" is null or char_length("sites"."unit_number") <= 10) and ("sites"."street_name" is null or char_length("sites"."street_name") <= 60) and ("sites"."suburb" is null or char_length("sites"."suburb") <= 60) and ("sites"."access_notes" is null or char_length("sites"."access_notes") <= 1000)),
	CONSTRAINT "sites_timezone_ck" CHECK ("sites"."timezone" is null or "sites"."timezone" like 'Australia/%'),
	CONSTRAINT "sites_pin_status_ck" CHECK (("sites"."pin_status" <> 'confirmed' or ("sites"."pin_version" >= 1 and "sites"."current_pin_history_id" is not null and "sites"."pin_confirmed_at" is not null and "sites"."latitude" is not null)) and ("sites"."pin_status" <> 'address_changed' or ("sites"."pin_version" >= 1 and "sites"."address_changed_at" is not null))),
	CONSTRAINT "sites_pin_version_ck" CHECK ("sites"."pin_version" >= 0 and ("sites"."pin_version" = 0) = ("sites"."current_pin_history_id" is null)),
	CONSTRAINT "sites_postal_ck" CHECK (("sites"."postal_same_as_site" and "sites"."postal_address" is null) or (not "sites"."postal_same_as_site" and "sites"."postal_address" is not null)),
	CONSTRAINT "sites_pin_status_enum" CHECK ("sites"."pin_status" in ('unconfirmed', 'confirmed', 'address_changed')),
	CONSTRAINT "sites_pin_source_enum" CHECK ("sites"."pin_source" in ('geocoded', 'manual', 'device')),
	CONSTRAINT "sites_geocode_status_enum" CHECK ("sites"."geocode_status" in ('not_checked', 'matched', 'unmatched', 'unavailable'))
);
--> statement-breakpoint
CREATE TABLE "capture_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"job_task_id" uuid NOT NULL,
	"attempt_id" uuid,
	"slot_no" integer,
	"event_type" text NOT NULL,
	"discard_reason" text DEFAULT 'retake' NOT NULL,
	"asset_kind" text,
	"client_asset_id" text NOT NULL,
	"sha256" text NOT NULL,
	"app_version" text,
	"device_captured_at" timestamp with time zone,
	"device_event_at" timestamp with time zone NOT NULL,
	"fix" jsonb,
	"user_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"device_id" uuid,
	"server_received_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "capture_events_hash_ck" CHECK ("capture_events"."sha256" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "capture_events_event_type_enum" CHECK ("capture_events"."event_type" in ('discarded')),
	CONSTRAINT "capture_events_discard_reason_enum" CHECK ("capture_events"."discard_reason" in ('retake', 'rescan', 'no_code_found', 'duplicate_abandoned', 'other')),
	CONSTRAINT "capture_events_asset_kind_enum" CHECK ("capture_events"."asset_kind" in ('photo', 'selfie', 'label', 'serial_frame', 'signature', 'document_scan'))
);
--> statement-breakpoint
CREATE TABLE "evidence_assets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"job_task_id" uuid NOT NULL,
	"attempt_id" uuid NOT NULL,
	"reference" text NOT NULL,
	"slot_no" integer NOT NULL,
	"kind" text NOT NULL,
	"capture_source" text DEFAULT 'in_app_camera' NOT NULL,
	"recovery_grant_id" uuid,
	"upload_session_id" uuid,
	"storage_key" text NOT NULL,
	"preview_key" text,
	"thumbnail_key" text,
	"variants_status" text DEFAULT 'pending' NOT NULL,
	"variants_ready_at" timestamp with time zone,
	"content_type" text NOT NULL,
	"byte_size" bigint NOT NULL,
	"sha256" text NOT NULL,
	"device_sha256" text NOT NULL,
	"width_px" integer,
	"height_px" integer,
	"exif" jsonb,
	"captured_by" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"device_id" uuid,
	"camera_facing" text,
	"device_captured_at" timestamp with time zone NOT NULL,
	"device_local_time" text NOT NULL,
	"device_tz_offset_minutes" integer NOT NULL,
	"site_timezone" text,
	"server_received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"clock_drift_s" integer,
	"latitude" double precision,
	"longitude" double precision,
	"accuracy_m" double precision,
	"fix_at" timestamp with time zone,
	"fix_age_s" double precision,
	"altitude_m" double precision,
	"location_provider" text,
	"mock_location" boolean DEFAULT false NOT NULL,
	"site_pin_history_id" uuid,
	"site_pin_version" integer,
	"site_latitude" double precision,
	"site_longitude" double precision,
	"distance_m" double precision,
	"device_distance_m" double precision,
	"radius_policy_m" integer,
	"accuracy_limit_m" integer,
	"max_fix_age_s" integer,
	"location_status" text NOT NULL,
	"connectivity" text NOT NULL,
	"network_type" text,
	"app_version" text,
	"captured_job_version" integer,
	"captured_template_version_id" uuid,
	"site_review_request_id" uuid,
	"device_advisory" jsonb,
	"quality_flags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"restricted_reason" text,
	"caption" text,
	"review_status" text DEFAULT 'pending' NOT NULL,
	"reviewed_by" uuid,
	"reviewed_at" timestamp with time zone,
	"review_note" text,
	"location_exception_accepted" boolean DEFAULT false NOT NULL,
	"restricted_released_by" uuid,
	"restricted_released_at" timestamp with time zone,
	"superseded_by_asset_id" uuid,
	"superseded_at" timestamp with time zone,
	"superseded_reason" text,
	"idempotency_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "evidence_assets_coordinates_ck" CHECK (("evidence_assets"."latitude" is null) = ("evidence_assets"."longitude" is null)),
	CONSTRAINT "evidence_assets_coordinate_range_ck" CHECK ("evidence_assets"."latitude" is null or ("evidence_assets"."latitude" between -90 and 90 and "evidence_assets"."longitude" between -180 and 180)),
	CONSTRAINT "evidence_assets_fix_values_ck" CHECK (("evidence_assets"."accuracy_m" is null or "evidence_assets"."accuracy_m" >= 0) and ("evidence_assets"."fix_age_s" is null or "evidence_assets"."fix_age_s" >= 0) and ("evidence_assets"."distance_m" is null or "evidence_assets"."distance_m" >= 0) and ("evidence_assets"."device_distance_m" is null or "evidence_assets"."device_distance_m" >= 0)),
	CONSTRAINT "evidence_assets_policy_ck" CHECK (("evidence_assets"."radius_policy_m" is null or "evidence_assets"."radius_policy_m" > 0) and ("evidence_assets"."accuracy_limit_m" is null or "evidence_assets"."accuracy_limit_m" > 0) and ("evidence_assets"."max_fix_age_s" is null or "evidence_assets"."max_fix_age_s" > 0)),
	CONSTRAINT "evidence_assets_capture_source_ck" CHECK ("evidence_assets"."capture_source" in ('in_app_camera', 'scanner', 'recovery_upload')),
	CONSTRAINT "evidence_assets_recovery_device_ck" CHECK ("evidence_assets"."capture_source" <> 'recovery_upload' or "evidence_assets"."device_id" is not null),
	CONSTRAINT "evidence_assets_recovery_grant_ck" CHECK (("evidence_assets"."capture_source" = 'recovery_upload') = ("evidence_assets"."recovery_grant_id" is not null)),
	CONSTRAINT "evidence_assets_hash_ck" CHECK ("evidence_assets"."sha256" ~ '^[0-9a-f]{64}$' and "evidence_assets"."device_sha256" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "evidence_assets_size_ck" CHECK ("evidence_assets"."byte_size" > 0 and ("evidence_assets"."width_px" is null or "evidence_assets"."width_px" > 0) and ("evidence_assets"."height_px" is null or "evidence_assets"."height_px" > 0)),
	CONSTRAINT "evidence_assets_site_pin_ck" CHECK (("evidence_assets"."site_pin_history_id" is null) = ("evidence_assets"."site_pin_version" is null)),
	CONSTRAINT "evidence_assets_site_pin_values_ck" CHECK (("evidence_assets"."site_pin_version" is null or "evidence_assets"."site_pin_version" >= 1) and ("evidence_assets"."distance_m" is null or "evidence_assets"."site_pin_version" is not null)),
	CONSTRAINT "evidence_assets_tz_offset_ck" CHECK ("evidence_assets"."device_tz_offset_minutes" between -720 and 840),
	CONSTRAINT "evidence_assets_reviewed_ck" CHECK ("evidence_assets"."review_status" not in ('accepted', 'flagged', 'returned') or ("evidence_assets"."reviewed_at" is not null and "evidence_assets"."reviewed_by" is not null)),
	CONSTRAINT "evidence_assets_superseded_ck" CHECK ("evidence_assets"."review_status" <> 'superseded' or ("evidence_assets"."superseded_at" is not null and "evidence_assets"."superseded_reason" is not null)),
	CONSTRAINT "evidence_assets_location_exception_ck" CHECK (not "evidence_assets"."location_exception_accepted" or ("evidence_assets"."review_status" in ('accepted', 'superseded') and "evidence_assets"."review_note" is not null)),
	CONSTRAINT "evidence_assets_restricted_release_ck" CHECK (("evidence_assets"."restricted_released_at" is null) = ("evidence_assets"."restricted_released_by" is null)),
	CONSTRAINT "evidence_assets_review_note_ck" CHECK ("evidence_assets"."review_note" is null or char_length("evidence_assets"."review_note") <= 1000),
	CONSTRAINT "evidence_assets_job_version_ck" CHECK ("evidence_assets"."captured_job_version" is null or "evidence_assets"."captured_job_version" >= 1),
	CONSTRAINT "evidence_assets_superseded_self_ck" CHECK ("evidence_assets"."superseded_by_asset_id" is null or "evidence_assets"."superseded_by_asset_id" <> "evidence_assets"."id"),
	CONSTRAINT "evidence_assets_variants_ck" CHECK ("evidence_assets"."variants_status" <> 'ready' or ("evidence_assets"."preview_key" is not null and "evidence_assets"."variants_ready_at" is not null)),
	CONSTRAINT "evidence_assets_kind_enum" CHECK ("evidence_assets"."kind" in ('photo', 'selfie', 'label', 'serial_frame', 'signature', 'document_scan')),
	CONSTRAINT "evidence_assets_capture_source_enum" CHECK ("evidence_assets"."capture_source" in ('in_app_camera', 'scanner', 'recovery_upload')),
	CONSTRAINT "evidence_assets_variants_status_enum" CHECK ("evidence_assets"."variants_status" in ('pending', 'ready', 'failed')),
	CONSTRAINT "evidence_assets_camera_facing_enum" CHECK ("evidence_assets"."camera_facing" in ('front', 'rear')),
	CONSTRAINT "evidence_assets_location_provider_enum" CHECK ("evidence_assets"."location_provider" in ('gps', 'fused', 'network', 'unknown')),
	CONSTRAINT "evidence_assets_location_status_enum" CHECK ("evidence_assets"."location_status" in ('ok', 'poor_accuracy', 'out_of_range', 'missing', 'stale', 'mock_location', 'permission_denied', 'precise_off')),
	CONSTRAINT "evidence_assets_connectivity_enum" CHECK ("evidence_assets"."connectivity" in ('online', 'offline')),
	CONSTRAINT "evidence_assets_network_type_enum" CHECK ("evidence_assets"."network_type" in ('wifi', 'cellular', 'none', 'unknown')),
	CONSTRAINT "evidence_assets_restricted_reason_enum" CHECK ("evidence_assets"."restricted_reason" in ('job_version_changed', 'assignment_removed', 'template_changed', 'task_closed', 'recovery_upload', 'external_duplicate')),
	CONSTRAINT "evidence_assets_review_status_enum" CHECK ("evidence_assets"."review_status" in ('pending', 'accepted', 'flagged', 'returned', 'on_hold', 'superseded', 'duplicate_blocked')),
	CONSTRAINT "evidence_assets_superseded_reason_enum" CHECK ("evidence_assets"."superseded_reason" in ('resubmission', 'rescan', 'retake', 'manual_correction', 'restored_original'))
);
--> statement-breakpoint
CREATE TABLE "evidence_export_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"export_id" uuid NOT NULL,
	"asset_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "evidence_exports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"requested_by" uuid NOT NULL,
	"idempotency_key" text,
	"include_metadata" boolean DEFAULT true NOT NULL,
	"asset_count" integer NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"storage_key" text,
	"sha256" text,
	"byte_size" bigint,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"failed_at" timestamp with time zone,
	"error_code" text,
	"failure_reason" text,
	"expires_at" timestamp with time zone,
	"download_count" integer DEFAULT 0 NOT NULL,
	"last_downloaded_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "evidence_exports_ready_ck" CHECK ("evidence_exports"."status" <> 'ready' or ("evidence_exports"."storage_key" is not null and "evidence_exports"."sha256" is not null and "evidence_exports"."completed_at" is not null)),
	CONSTRAINT "evidence_exports_failed_ck" CHECK ("evidence_exports"."status" <> 'failed' or ("evidence_exports"."failed_at" is not null and "evidence_exports"."error_code" is not null)),
	CONSTRAINT "evidence_exports_hash_ck" CHECK ("evidence_exports"."sha256" is null or "evidence_exports"."sha256" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "evidence_exports_counts_ck" CHECK ("evidence_exports"."download_count" >= 0 and "evidence_exports"."asset_count" >= 1 and ("evidence_exports"."byte_size" is null or "evidence_exports"."byte_size" > 0)),
	CONSTRAINT "evidence_exports_ready_expiry_ck" CHECK ("evidence_exports"."status" not in ('ready', 'expired') or "evidence_exports"."expires_at" is not null),
	CONSTRAINT "evidence_exports_status_enum" CHECK ("evidence_exports"."status" in ('queued', 'building', 'ready', 'failed', 'expired'))
);
--> statement-breakpoint
CREATE TABLE "evidence_recovery_grants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"device_id" uuid NOT NULL,
	"job_id" uuid,
	"reason" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"max_assets" integer,
	"uploaded_count" integer DEFAULT 0 NOT NULL,
	"granted_by" uuid NOT NULL,
	"granted_by_membership_id" uuid NOT NULL,
	"first_used_at" timestamp with time zone,
	"last_used_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"closed_by" uuid,
	"expired_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"revoked_by" uuid,
	"revoked_reason" text,
	"idempotency_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "evidence_recovery_grants_reason_ck" CHECK (char_length(btrim("evidence_recovery_grants"."reason")) between 10 and 500),
	CONSTRAINT "evidence_recovery_grants_independent_ck" CHECK ("evidence_recovery_grants"."granted_by" <> "evidence_recovery_grants"."user_id"),
	CONSTRAINT "evidence_recovery_grants_counts_ck" CHECK ("evidence_recovery_grants"."uploaded_count" >= 0 and ("evidence_recovery_grants"."max_assets" is null or ("evidence_recovery_grants"."max_assets" between 1 and 10000 and "evidence_recovery_grants"."uploaded_count" <= "evidence_recovery_grants"."max_assets"))),
	CONSTRAINT "evidence_recovery_grants_expiry_ck" CHECK ("evidence_recovery_grants"."expires_at" > "evidence_recovery_grants"."created_at"),
	CONSTRAINT "evidence_recovery_grants_closed_ck" CHECK ("evidence_recovery_grants"."status" <> 'closed' or "evidence_recovery_grants"."closed_at" is not null),
	CONSTRAINT "evidence_recovery_grants_expired_ck" CHECK ("evidence_recovery_grants"."status" <> 'expired' or "evidence_recovery_grants"."expired_at" is not null),
	CONSTRAINT "evidence_recovery_grants_revoked_ck" CHECK (("evidence_recovery_grants"."status" = 'revoked') = ("evidence_recovery_grants"."revoked_at" is not null) and ("evidence_recovery_grants"."revoked_at" is null or ("evidence_recovery_grants"."revoked_by" is not null and "evidence_recovery_grants"."revoked_reason" is not null and char_length("evidence_recovery_grants"."revoked_reason") <= 500))),
	CONSTRAINT "evidence_recovery_grants_used_ck" CHECK (("evidence_recovery_grants"."first_used_at" is null) = ("evidence_recovery_grants"."last_used_at" is null) and ("evidence_recovery_grants"."uploaded_count" = 0 or "evidence_recovery_grants"."first_used_at" is not null)),
	CONSTRAINT "evidence_recovery_grants_status_enum" CHECK ("evidence_recovery_grants"."status" in ('active', 'closed', 'expired', 'revoked'))
);
--> statement-breakpoint
CREATE TABLE "review_bulk_decisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"decision" text NOT NULL,
	"skipped" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"decided_by" uuid NOT NULL,
	"idempotency_key" text,
	"job_version" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "review_bulk_decisions_decision_enum" CHECK ("review_bulk_decisions"."decision" in ('accept'))
);
--> statement-breakpoint
CREATE TABLE "review_decisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"target_type" text NOT NULL,
	"job_task_id" uuid,
	"attempt_id" uuid,
	"asset_id" uuid,
	"serial_record_id" uuid,
	"document_id" uuid,
	"issue_id" uuid,
	"bulk_decision_id" uuid,
	"decision" text NOT NULL,
	"reason_code" text,
	"reason" text,
	"confirmations" text[] DEFAULT array[]::text[] NOT NULL,
	"reviewer_id" uuid NOT NULL,
	"reviewer_membership_id" uuid,
	"previous_status" text,
	"resulting_status" text,
	"issue_round" integer,
	"self_review" boolean DEFAULT false NOT NULL,
	"job_version" integer,
	"idempotency_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "review_decisions_target_ck" CHECK (("review_decisions"."target_type" <> 'asset' or "review_decisions"."asset_id" is not null) and ("review_decisions"."target_type" <> 'serial_record' or "review_decisions"."serial_record_id" is not null) and ("review_decisions"."target_type" <> 'attempt' or "review_decisions"."attempt_id" is not null) and ("review_decisions"."target_type" <> 'issue' or "review_decisions"."issue_id" is not null) and ("review_decisions"."target_type" <> 'document' or "review_decisions"."document_id" is not null)),
	CONSTRAINT "review_decisions_job_decision_ck" CHECK ("review_decisions"."decision" not in ('approve_job', 'reopen_job') or "review_decisions"."target_type" = 'job'),
	CONSTRAINT "review_decisions_issue_decision_ck" CHECK ("review_decisions"."decision" not in ('accept_resubmission', 'report_mismatch', 'waive', 'cancel') or "review_decisions"."target_type" = 'issue'),
	CONSTRAINT "review_decisions_reason_ck" CHECK ("review_decisions"."decision" not in ('return', 'report_mismatch', 'waive', 'cancel', 'hold', 'escalate', 'reopen_job') or "review_decisions"."reason_code" is not null or "review_decisions"."reason" is not null),
	CONSTRAINT "review_decisions_hold_decision_ck" CHECK ("review_decisions"."decision" not in ('start_assessment', 'accept_records', 'mark_eligibility_unresolved', 'withdraw') or "review_decisions"."target_type" = 'issue'),
	CONSTRAINT "review_decisions_outcome_reason_ck" CHECK ("review_decisions"."decision" not in ('reject', 'mark_eligibility_unresolved', 'withdraw', 'accept_records', 'release') or "review_decisions"."reason" is not null),
	CONSTRAINT "review_decisions_round_ck" CHECK ("review_decisions"."issue_round" is null or "review_decisions"."issue_round" >= 1),
	CONSTRAINT "review_decisions_reason_length_ck" CHECK ("review_decisions"."reason" is null or char_length("review_decisions"."reason") <= 1000),
	CONSTRAINT "review_decisions_bulk_ck" CHECK ("review_decisions"."bulk_decision_id" is null or ("review_decisions"."target_type" = 'asset' and "review_decisions"."decision" = 'accept')),
	CONSTRAINT "review_decisions_target_type_enum" CHECK ("review_decisions"."target_type" in ('asset', 'serial_record', 'attempt', 'issue', 'document', 'job')),
	CONSTRAINT "review_decisions_decision_enum" CHECK ("review_decisions"."decision" in ('accept', 'flag', 'reject', 'return', 'accept_resubmission', 'report_mismatch', 'waive', 'hold', 'start_assessment', 'accept_records', 'mark_eligibility_unresolved', 'release', 'escalate', 'withdraw', 'cancel', 'approve_job', 'reopen_job')),
	CONSTRAINT "review_decisions_reason_code_enum" CHECK ("review_decisions"."reason_code" in ('missing_serial', 'invalid_serial', 'duplicate_serial', 'unreadable_label', 'wrong_equipment', 'wrong_subject', 'blurred', 'missing_photo', 'outside_radius', 'low_gps_accuracy', 'location_exception', 'pin_incorrect', 'gps_unreliable', 'document_incorrect', 'original_unavailable', 'original_pending_upload', 'original_damaged', 'stage_missed', 'equipment_details', 'customer_details', 'evidence_attribution', 'electrical_details', 'design_mismatch', 'design_revision', 'address', 'installation_date', 'declaration_wording', 'other'))
);
--> statement-breakpoint
CREATE TABLE "review_issues" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reference" text NOT NULL,
	"company_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"job_task_id" uuid,
	"attempt_id" uuid,
	"asset_id" uuid,
	"serial_record_id" uuid,
	"document_id" uuid,
	"signature_request_id" uuid,
	"site_review_request_id" uuid,
	"slot_ids" uuid[] DEFAULT array[]::uuid[] NOT NULL,
	"kind" text NOT NULL,
	"severity" text DEFAULT 'blocker' NOT NULL,
	"reason_code" text NOT NULL,
	"reason_text" text,
	"instructions" text,
	"correction_path" text DEFAULT 'retake_current_stage' NOT NULL,
	"raised_via" text DEFAULT 'office' NOT NULL,
	"idempotency_key" text,
	"owner_membership_id" uuid,
	"reviewer_membership_id" uuid,
	"due_at" timestamp with time zone,
	"due_reminder_sent_at" timestamp with time zone,
	"overdue_notified_at" timestamp with time zone,
	"notify_channels" text[] DEFAULT array[]::text[] NOT NULL,
	"round" integer DEFAULT 1 NOT NULL,
	"job_version" integer NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"raised_by" uuid,
	"raised_by_membership_id" uuid,
	"device_id" uuid,
	"raised_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_by" uuid,
	"sent_at" timestamp with time zone,
	"resubmitted_attempt_id" uuid,
	"resubmitted_document_id" uuid,
	"resubmitted_at" timestamp with time zone,
	"assessment_started_by" uuid,
	"assessment_started_at" timestamp with time zone,
	"escalated_from_issue_id" uuid,
	"field_context" jsonb,
	"resolved_by" uuid,
	"resolved_at" timestamp with time zone,
	"resolution" text,
	"resolution_note" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "review_issues_id_task_uq" UNIQUE("id","job_task_id"),
	CONSTRAINT "review_issues_reference_ck" CHECK ("review_issues"."reference" ~ '^(AUD|HOLD|REQ)-[0-9]+$'),
	CONSTRAINT "review_issues_round_ck" CHECK ("review_issues"."round" >= 1 and "review_issues"."job_version" >= 1),
	CONSTRAINT "review_issues_slots_ck" CHECK (cardinality("review_issues"."slot_ids") = 0 or "review_issues"."job_task_id" is not null),
	CONSTRAINT "review_issues_site_review_ck" CHECK (("review_issues"."site_review_request_id" is null or "review_issues"."kind" = 'site_review') and ("review_issues"."kind" <> 'site_review' or "review_issues"."raised_via" <> 'field' or "review_issues"."site_review_request_id" is not null)),
	CONSTRAINT "review_issues_task_target_ck" CHECK ("review_issues"."kind" not in ('correction', 'hold') or "review_issues"."job_task_id" is not null),
	CONSTRAINT "review_issues_attempt_task_ck" CHECK (("review_issues"."attempt_id" is null and "review_issues"."resubmitted_attempt_id" is null) or "review_issues"."job_task_id" is not null),
	CONSTRAINT "review_issues_hold_blocker_ck" CHECK ("review_issues"."kind" <> 'hold' or "review_issues"."severity" = 'blocker'),
	CONSTRAINT "review_issues_other_reason_ck" CHECK ("review_issues"."reason_code" <> 'other' or "review_issues"."reason_text" is not null),
	CONSTRAINT "review_issues_raised_by_ck" CHECK ("review_issues"."raised_via" in ('system', 'customer') or "review_issues"."raised_by" is not null),
	CONSTRAINT "review_issues_correction_ck" CHECK ("review_issues"."kind" <> 'correction' or "review_issues"."status" = 'draft' or ("review_issues"."instructions" is not null and "review_issues"."owner_membership_id" is not null and "review_issues"."due_at" is not null)),
	CONSTRAINT "review_issues_sent_ck" CHECK ("review_issues"."status" = 'draft' or "review_issues"."sent_at" is not null),
	CONSTRAINT "review_issues_resubmitted_ck" CHECK ("review_issues"."status" <> 'resubmitted' or ("review_issues"."resubmitted_at" is not null and ("review_issues"."resubmitted_attempt_id" is not null or "review_issues"."resubmitted_document_id" is not null))),
	CONSTRAINT "review_issues_assessment_ck" CHECK ("review_issues"."status" <> 'under_assessment' or "review_issues"."assessment_started_at" is not null),
	CONSTRAINT "review_issues_closed_ck" CHECK (("review_issues"."status" in ('resolved', 'cancelled')) = ("review_issues"."resolved_at" is not null) and ("review_issues"."resolved_at" is null) = ("review_issues"."resolution" is null)),
	CONSTRAINT "review_issues_cancelled_ck" CHECK ("review_issues"."status" <> 'cancelled' or ("review_issues"."resolution" in ('cancelled', 'withdrawn') and "review_issues"."resolution_note" is not null)),
	CONSTRAINT "review_issues_waiver_note_ck" CHECK ("review_issues"."resolution" is distinct from 'waived_with_reason' or "review_issues"."resolution_note" is not null),
	CONSTRAINT "review_issues_customer_change_ck" CHECK ("review_issues"."kind" <> 'customer_change' or ("review_issues"."signature_request_id" is not null and "review_issues"."raised_via" = 'customer')),
	CONSTRAINT "review_issues_text_length_ck" CHECK (("review_issues"."instructions" is null or char_length(btrim("review_issues"."instructions")) between 10 and 1000) and ("review_issues"."reason_text" is null or char_length("review_issues"."reason_text") <= 1000) and ("review_issues"."resolution_note" is null or char_length("review_issues"."resolution_note") <= 1000)),
	CONSTRAINT "review_issues_due_markers_ck" CHECK (("review_issues"."due_reminder_sent_at" is null and "review_issues"."overdue_notified_at" is null) or "review_issues"."due_at" is not null),
	CONSTRAINT "review_issues_escalated_self_ck" CHECK ("review_issues"."escalated_from_issue_id" is null or "review_issues"."escalated_from_issue_id" <> "review_issues"."id"),
	CONSTRAINT "review_issues_kind_enum" CHECK ("review_issues"."kind" in ('correction', 'hold', 'missing_unit', 'duplicate_serial', 'site_review', 'declaration_issue', 'design_mismatch', 'customer_change')),
	CONSTRAINT "review_issues_severity_enum" CHECK ("review_issues"."severity" in ('blocker', 'warning')),
	CONSTRAINT "review_issues_reason_code_enum" CHECK ("review_issues"."reason_code" in ('missing_serial', 'invalid_serial', 'duplicate_serial', 'unreadable_label', 'wrong_equipment', 'wrong_subject', 'blurred', 'missing_photo', 'outside_radius', 'low_gps_accuracy', 'location_exception', 'pin_incorrect', 'gps_unreliable', 'document_incorrect', 'original_unavailable', 'original_pending_upload', 'original_damaged', 'stage_missed', 'equipment_details', 'customer_details', 'evidence_attribution', 'electrical_details', 'design_mismatch', 'design_revision', 'address', 'installation_date', 'declaration_wording', 'other')),
	CONSTRAINT "review_issues_correction_path_enum" CHECK ("review_issues"."correction_path" in ('retake_any_time', 'retake_current_stage', 'serial_correction', 'escalate_historic', 'reissue', 'replace_document', 'review_only')),
	CONSTRAINT "review_issues_raised_via_enum" CHECK ("review_issues"."raised_via" in ('office', 'field', 'system', 'customer')),
	CONSTRAINT "review_issues_status_enum" CHECK ("review_issues"."status" in ('draft', 'open', 'resubmitted', 'under_assessment', 'resolved', 'cancelled')),
	CONSTRAINT "review_issues_resolution_enum" CHECK ("review_issues"."resolution" in ('accepted_resubmission', 'records_accepted', 'eligibility_unresolved', 'waived_with_reason', 'escalated', 'corrected', 'no_change', 'withdrawn', 'cancelled'))
);
--> statement-breakpoint
CREATE TABLE "review_queue_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"item_type" text NOT NULL,
	"source_type" text NOT NULL,
	"source_id" uuid NOT NULL,
	"blocking" boolean DEFAULT false NOT NULL,
	"job_task_id" uuid,
	"due_at" timestamp with time zone,
	"reviewer_membership_id" uuid,
	"waiting_since" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"resolved_by" uuid,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "review_queue_items_resolved_ck" CHECK (("review_queue_items"."status" = 'resolved') = ("review_queue_items"."resolved_at" is not null)),
	CONSTRAINT "review_queue_items_source_ck" CHECK (("review_queue_items"."item_type" not in ('resubmission', 'compliance_hold', 'field_request') or "review_queue_items"."source_type" = 'issue') and ("review_queue_items"."item_type" <> 'field_submitted' or "review_queue_items"."source_type" = 'field_submission') and ("review_queue_items"."item_type" <> 'ready_for_approval' or "review_queue_items"."source_type" = 'job') and ("review_queue_items"."item_type" <> 'document_review' or "review_queue_items"."source_type" = 'document')),
	CONSTRAINT "review_queue_items_item_type_enum" CHECK ("review_queue_items"."item_type" in ('resubmission', 'document_review', 'location_flag', 'duplicate_serial', 'signature_expired', 'signature_declined', 'compliance_hold', 'field_submitted', 'ready_for_approval', 'restricted_review', 'field_request', 'signing_renewal')),
	CONSTRAINT "review_queue_items_source_type_enum" CHECK ("review_queue_items"."source_type" in ('issue', 'attempt', 'asset', 'serial_record', 'document', 'signature_request', 'field_submission', 'job')),
	CONSTRAINT "review_queue_items_status_enum" CHECK ("review_queue_items"."status" in ('open', 'resolved'))
);
--> statement-breakpoint
CREATE TABLE "serial_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"job_task_id" uuid NOT NULL,
	"attempt_id" uuid NOT NULL,
	"job_equipment_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"category" text NOT NULL,
	"slot_no" integer NOT NULL,
	"serial" text NOT NULL,
	"normalized_serial" text NOT NULL,
	"decoded_value" text,
	"capture_method" text NOT NULL,
	"symbology" text,
	"frame_asset_id" uuid NOT NULL,
	"label_asset_id" uuid,
	"format_check" text NOT NULL,
	"product_version_id" uuid,
	"serial_pattern_applied" text,
	"status" text DEFAULT 'pending_review' NOT NULL,
	"restricted_reason" text,
	"duplicate_of_id" uuid,
	"duplicate_scope" text,
	"duplicate_checked_at" timestamp with time zone,
	"correction_reason" text,
	"correction_note" text,
	"captured_by" uuid NOT NULL,
	"membership_id" uuid,
	"captured_at" timestamp with time zone NOT NULL,
	"server_received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"device_id" uuid,
	"reviewed_by" uuid,
	"reviewed_at" timestamp with time zone,
	"review_note" text,
	"superseded_by_id" uuid,
	"superseded_by" uuid,
	"superseded_at" timestamp with time zone,
	"superseded_reason" text,
	"idempotency_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "serial_records_company_id_uq" UNIQUE("company_id","id"),
	CONSTRAINT "serial_records_length_ck" CHECK (char_length("serial_records"."serial") between 1 and 128 and char_length("serial_records"."normalized_serial") between 1 and 128),
	CONSTRAINT "serial_records_manual_reason_ck" CHECK ("serial_records"."capture_method" <> 'manual_correction' or ("serial_records"."correction_reason" is not null and "serial_records"."correction_note" is not null and char_length(btrim("serial_records"."correction_note")) between 10 and 500)),
	CONSTRAINT "serial_records_duplicate_ck" CHECK ("serial_records"."status" <> 'duplicate' or "serial_records"."duplicate_scope" is not null),
	CONSTRAINT "serial_records_external_duplicate_ck" CHECK ("serial_records"."duplicate_scope" is distinct from 'platform' or "serial_records"."duplicate_of_id" is null),
	CONSTRAINT "serial_records_reviewed_ck" CHECK ("serial_records"."status" not in ('accepted', 'returned', 'rejected') or ("serial_records"."reviewed_at" is not null and "serial_records"."reviewed_by" is not null)),
	CONSTRAINT "serial_records_superseded_ck" CHECK ("serial_records"."status" <> 'superseded' or ("serial_records"."superseded_at" is not null and "serial_records"."superseded_reason" is not null)),
	CONSTRAINT "serial_records_rejected_note_ck" CHECK ("serial_records"."status" <> 'rejected' or "serial_records"."review_note" is not null),
	CONSTRAINT "serial_records_on_hold_ck" CHECK ("serial_records"."status" <> 'on_hold' or "serial_records"."restricted_reason" is not null),
	CONSTRAINT "serial_records_pattern_ck" CHECK (("serial_records"."format_check" = 'no_pattern') = ("serial_records"."serial_pattern_applied" is null) and ("serial_records"."serial_pattern_applied" is null or char_length("serial_records"."serial_pattern_applied") <= 200)),
	CONSTRAINT "serial_records_capture_method_ck" CHECK (case when "serial_records"."capture_method" = 'manual_correction' then "serial_records"."symbology" is null and "serial_records"."decoded_value" is null else "serial_records"."symbology" is not null and "serial_records"."decoded_value" is not null end),
	CONSTRAINT "serial_records_self_ck" CHECK (("serial_records"."superseded_by_id" is null or "serial_records"."superseded_by_id" <> "serial_records"."id") and ("serial_records"."duplicate_of_id" is null or "serial_records"."duplicate_of_id" <> "serial_records"."id")),
	CONSTRAINT "serial_records_category_enum" CHECK ("serial_records"."category" in ('panel', 'inverter', 'battery')),
	CONSTRAINT "serial_records_capture_method_enum" CHECK ("serial_records"."capture_method" in ('barcode', 'qr', 'manual_correction')),
	CONSTRAINT "serial_records_symbology_enum" CHECK ("serial_records"."symbology" in ('code128', 'code39', 'code93', 'ean13', 'ean8', 'upc_a', 'itf', 'datamatrix', 'qr', 'pdf417', 'aztec', 'other')),
	CONSTRAINT "serial_records_format_check_enum" CHECK ("serial_records"."format_check" in ('matched', 'mismatch', 'no_pattern')),
	CONSTRAINT "serial_records_status_enum" CHECK ("serial_records"."status" in ('pending_review', 'accepted', 'returned', 'on_hold', 'duplicate', 'rejected', 'superseded')),
	CONSTRAINT "serial_records_restricted_reason_enum" CHECK ("serial_records"."restricted_reason" in ('job_version_changed', 'assignment_removed', 'template_changed', 'task_closed', 'recovery_upload', 'external_duplicate')),
	CONSTRAINT "serial_records_duplicate_scope_enum" CHECK ("serial_records"."duplicate_scope" in ('job', 'company', 'platform')),
	CONSTRAINT "serial_records_correction_reason_enum" CHECK ("serial_records"."correction_reason" in ('label_damaged', 'barcode_unreadable', 'other')),
	CONSTRAINT "serial_records_superseded_reason_enum" CHECK ("serial_records"."superseded_reason" in ('resubmission', 'rescan', 'retake', 'manual_correction', 'restored_original'))
);
--> statement-breakpoint
CREATE TABLE "task_attempt_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"job_task_id" uuid NOT NULL,
	"attempt_id" uuid NOT NULL,
	"slot_no" integer NOT NULL,
	"asset_id" uuid,
	"serial_record_id" uuid,
	"carried_forward" boolean DEFAULT false NOT NULL,
	"carried_from_attempt_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "task_attempt_items_record_ck" CHECK ("task_attempt_items"."asset_id" is not null or "task_attempt_items"."serial_record_id" is not null),
	CONSTRAINT "task_attempt_items_carried_ck" CHECK ("task_attempt_items"."carried_forward" = ("task_attempt_items"."carried_from_attempt_id" is not null) and ("task_attempt_items"."carried_from_attempt_id" is null or "task_attempt_items"."carried_from_attempt_id" <> "task_attempt_items"."attempt_id"))
);
--> statement-breakpoint
CREATE TABLE "task_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"job_task_id" uuid NOT NULL,
	"attempt_no" integer NOT NULL,
	"kind" text DEFAULT 'original' NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"submitted_by" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"device_id" uuid,
	"device_submitted_at" timestamp with time zone,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"submitted_at" timestamp with time zone,
	"idempotency_key" text NOT NULL,
	"correction_of_attempt_id" uuid,
	"issue_id" uuid,
	"issue_round" integer,
	"reason_text" text,
	"note" text,
	"change_kind" text,
	"app_version" text,
	"reviewer_membership_id" uuid,
	"result_received_count" integer,
	"result_required_count" integer,
	"conflict_reason" text,
	"captured_job_version" integer,
	"captured_template_version_id" uuid,
	"accepted_by" uuid,
	"accepted_at" timestamp with time zone,
	"returned_by" uuid,
	"returned_at" timestamp with time zone,
	"held_at" timestamp with time zone,
	"superseded_by_attempt_id" uuid,
	"superseded_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "task_attempts_id_task_uq" UNIQUE("id","job_task_id"),
	CONSTRAINT "task_attempts_no_ck" CHECK ("task_attempts"."attempt_no" >= 1),
	CONSTRAINT "task_attempts_resubmission_ck" CHECK (("task_attempts"."kind" = 'resubmission') = ("task_attempts"."issue_id" is not null) and ("task_attempts"."kind" <> 'resubmission' or ("task_attempts"."issue_round" is not null and "task_attempts"."issue_round" >= 1 and "task_attempts"."reason_text" is not null and char_length(btrim("task_attempts"."reason_text")) > 0))),
	CONSTRAINT "task_attempts_submitted_ck" CHECK ("task_attempts"."status" = 'draft' or "task_attempts"."submitted_at" is not null),
	CONSTRAINT "task_attempts_conflict_ck" CHECK ("task_attempts"."status" <> 'conflict' or "task_attempts"."conflict_reason" is not null),
	CONSTRAINT "task_attempts_accepted_ck" CHECK ("task_attempts"."status" <> 'accepted' or ("task_attempts"."accepted_at" is not null and "task_attempts"."accepted_by" is not null)),
	CONSTRAINT "task_attempts_returned_ck" CHECK ("task_attempts"."status" <> 'returned' or "task_attempts"."returned_at" is not null),
	CONSTRAINT "task_attempts_superseded_ck" CHECK ("task_attempts"."status" <> 'superseded' or "task_attempts"."superseded_at" is not null),
	CONSTRAINT "task_attempts_held_ck" CHECK ("task_attempts"."status" <> 'on_hold' or "task_attempts"."held_at" is not null),
	CONSTRAINT "task_attempts_text_length_ck" CHECK (("task_attempts"."reason_text" is null or char_length(btrim("task_attempts"."reason_text")) between 10 and 500) and ("task_attempts"."note" is null or char_length("task_attempts"."note") <= 1000)),
	CONSTRAINT "task_attempts_change_kind_ck" CHECK ("task_attempts"."change_kind" is null or "task_attempts"."kind" = 'resubmission'),
	CONSTRAINT "task_attempts_result_counts_ck" CHECK (("task_attempts"."result_received_count" is null or "task_attempts"."result_received_count" >= 0) and ("task_attempts"."result_required_count" is null or "task_attempts"."result_required_count" >= 0)),
	CONSTRAINT "task_attempts_submitted_order_ck" CHECK ("task_attempts"."submitted_at" is null or "task_attempts"."submitted_at" >= "task_attempts"."received_at"),
	CONSTRAINT "task_attempts_self_ck" CHECK (("task_attempts"."correction_of_attempt_id" is null or "task_attempts"."correction_of_attempt_id" <> "task_attempts"."id") and ("task_attempts"."superseded_by_attempt_id" is null or "task_attempts"."superseded_by_attempt_id" <> "task_attempts"."id")),
	CONSTRAINT "task_attempts_kind_enum" CHECK ("task_attempts"."kind" in ('original', 'resubmission')),
	CONSTRAINT "task_attempts_status_enum" CHECK ("task_attempts"."status" in ('draft', 'submitted', 'conflict', 'accepted', 'returned', 'on_hold', 'superseded')),
	CONSTRAINT "task_attempts_change_kind_enum" CHECK ("task_attempts"."change_kind" in ('serial_added', 'evidence_replaced', 'document_added')),
	CONSTRAINT "task_attempts_conflict_reason_enum" CHECK ("task_attempts"."conflict_reason" in ('job_version_changed', 'assignment_removed', 'template_changed', 'task_closed'))
);
--> statement-breakpoint
CREATE TABLE "upload_session_parts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"upload_session_id" uuid NOT NULL,
	"part_no" integer NOT NULL,
	"size_bytes" bigint NOT NULL,
	"etag" text NOT NULL,
	"sha256" text,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "upload_session_parts_no_ck" CHECK ("upload_session_parts"."part_no" between 1 and 10000),
	CONSTRAINT "upload_session_parts_size_ck" CHECK ("upload_session_parts"."size_bytes" > 0),
	CONSTRAINT "upload_session_parts_hash_ck" CHECK ("upload_session_parts"."sha256" is null or "upload_session_parts"."sha256" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "upload_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"device_id" uuid,
	"idempotency_key" text NOT NULL,
	"purpose" text NOT NULL,
	"job_id" uuid,
	"job_task_id" uuid,
	"file_name" text,
	"content_type" text NOT NULL,
	"expected_bytes" bigint NOT NULL,
	"expected_sha256" text NOT NULL,
	"part_size" integer NOT NULL,
	"storage_upload_id" text,
	"received_bytes" bigint DEFAULT 0 NOT NULL,
	"computed_sha256" text,
	"status" text DEFAULT 'open' NOT NULL,
	"storage_key" text,
	"result_id" uuid,
	"retry_count" integer DEFAULT 0 NOT NULL,
	"last_error_code" text,
	"failure_reason" text,
	"client_attempt_count" integer DEFAULT 0 NOT NULL,
	"client_last_error_code" text,
	"detected_content_type" text,
	"recovery_grant_id" uuid,
	"device_queued_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"verified_at" timestamp with time zone,
	"failed_at" timestamp with time zone,
	"aborted_at" timestamp with time zone,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "upload_sessions_size_ck" CHECK ("upload_sessions"."expected_bytes" > 0 and "upload_sessions"."part_size" > 0 and "upload_sessions"."received_bytes" >= 0 and "upload_sessions"."retry_count" >= 0),
	CONSTRAINT "upload_sessions_hash_ck" CHECK ("upload_sessions"."expected_sha256" ~ '^[0-9a-f]{64}$' and ("upload_sessions"."computed_sha256" is null or "upload_sessions"."computed_sha256" ~ '^[0-9a-f]{64}$')),
	CONSTRAINT "upload_sessions_task_job_ck" CHECK ("upload_sessions"."job_task_id" is null or "upload_sessions"."job_id" is not null),
	CONSTRAINT "upload_sessions_completed_ck" CHECK ("upload_sessions"."status" not in ('completed', 'verified') or "upload_sessions"."completed_at" is not null),
	CONSTRAINT "upload_sessions_verified_ck" CHECK ("upload_sessions"."status" <> 'verified' or ("upload_sessions"."verified_at" is not null and "upload_sessions"."computed_sha256" is not null and "upload_sessions"."computed_sha256" = "upload_sessions"."expected_sha256")),
	CONSTRAINT "upload_sessions_failed_ck" CHECK ("upload_sessions"."status" <> 'failed' or ("upload_sessions"."failed_at" is not null and "upload_sessions"."last_error_code" is not null)),
	CONSTRAINT "upload_sessions_aborted_ck" CHECK ("upload_sessions"."status" <> 'aborted' or "upload_sessions"."aborted_at" is not null),
	CONSTRAINT "upload_sessions_client_report_ck" CHECK ("upload_sessions"."client_attempt_count" >= 0 and ("upload_sessions"."client_last_error_code" is null or "upload_sessions"."client_last_error_code" ~ '^[A-Za-z0-9_.:-]{1,64}$')),
	CONSTRAINT "upload_sessions_detected_type_ck" CHECK ("upload_sessions"."detected_content_type" is null or char_length("upload_sessions"."detected_content_type") <= 100),
	CONSTRAINT "upload_sessions_recovery_ck" CHECK ("upload_sessions"."recovery_grant_id" is null or "upload_sessions"."purpose" = 'evidence'),
	CONSTRAINT "upload_sessions_purpose_enum" CHECK ("upload_sessions"."purpose" in ('evidence', 'document', 'signature', 'credential')),
	CONSTRAINT "upload_sessions_status_enum" CHECK ("upload_sessions"."status" in ('open', 'completed', 'verified', 'failed', 'aborted', 'expired')),
	CONSTRAINT "upload_sessions_last_error_code_enum" CHECK ("upload_sessions"."last_error_code" in ('CHECKSUM_MISMATCH', 'SIZE_MISMATCH', 'PART_MISSING', 'CONTENT_TYPE_REJECTED', 'STORAGE_ERROR', 'EXPIRED', 'ABORTED', 'MALWARE_DETECTED', 'SCAN_UNAVAILABLE'))
);
--> statement-breakpoint
CREATE TABLE "job_declarations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"role" text NOT NULL,
	"version_no" integer NOT NULL,
	"job_version" integer NOT NULL,
	"declaration_template_id" uuid NOT NULL,
	"consent_version" integer NOT NULL,
	"document_hash" text NOT NULL,
	"snapshot" jsonb NOT NULL,
	"storage_key" text,
	"pdf_sha256" text,
	"generated_at" timestamp with time zone,
	"status" text DEFAULT 'current' NOT NULL,
	"superseded_at" timestamp with time zone,
	"superseded_reason" text,
	"superseded_by_material_change_id" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "job_declarations_versions_ck" CHECK ("job_declarations"."version_no" >= 1 and "job_declarations"."job_version" >= 1 and "job_declarations"."consent_version" >= 1),
	CONSTRAINT "job_declarations_hash_ck" CHECK ("job_declarations"."document_hash" ~ '^[0-9a-f]{64}$' and ("job_declarations"."pdf_sha256" is null or "job_declarations"."pdf_sha256" ~ '^[0-9a-f]{64}$')),
	CONSTRAINT "job_declarations_superseded_ck" CHECK ("job_declarations"."status" <> 'superseded' or ("job_declarations"."superseded_at" is not null and "job_declarations"."superseded_reason" is not null)),
	CONSTRAINT "job_declarations_pdf_ck" CHECK (("job_declarations"."storage_key" is null) = ("job_declarations"."generated_at" is null) and ("job_declarations"."storage_key" is null) = ("job_declarations"."pdf_sha256" is null)),
	CONSTRAINT "job_declarations_role_enum" CHECK ("job_declarations"."role" in ('installer', 'designer', 'electrician', 'customer')),
	CONSTRAINT "job_declarations_status_enum" CHECK ("job_declarations"."status" in ('current', 'superseded'))
);
--> statement-breakpoint
CREATE TABLE "job_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"series_id" uuid NOT NULL,
	"doc_type" text NOT NULL,
	"title" text NOT NULL,
	"issuer_reference" text,
	"issue_date" date,
	"version_no" integer NOT NULL,
	"supersedes_document_id" uuid,
	"is_default" boolean DEFAULT false NOT NULL,
	"made_default_at" timestamp with time zone,
	"made_default_by" uuid,
	"storage_key" text NOT NULL,
	"file_name" text NOT NULL,
	"content_type" text NOT NULL,
	"byte_size" bigint NOT NULL,
	"sha256" text NOT NULL,
	"hash_verified_at" timestamp with time zone,
	"source" text NOT NULL,
	"client_document_id" text,
	"device_id" uuid,
	"job_task_id" uuid,
	"uploaded_by" uuid NOT NULL,
	"uploaded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"submitted_by_user_id" uuid,
	"submitted_by_external_name" text,
	"scan_status" text DEFAULT 'pending' NOT NULL,
	"scan_checked_at" timestamp with time zone,
	"scan_detail" text,
	"review_status" text DEFAULT 'pending' NOT NULL,
	"reviewed_by" uuid,
	"reviewed_at" timestamp with time zone,
	"review_note" text,
	"return_reason" text,
	"superseded_at" timestamp with time zone,
	"superseded_by_document_id" uuid,
	"locked_at" timestamp with time zone,
	"locked_for_job_version" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "job_documents_hash_ck" CHECK ("job_documents"."sha256" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "job_documents_size_ck" CHECK ("job_documents"."byte_size" > 0 and "job_documents"."version_no" >= 1),
	CONSTRAINT "job_documents_series_ck" CHECK (("job_documents"."version_no" = 1) = ("job_documents"."supersedes_document_id" is null) and ("job_documents"."version_no" > 1 or "job_documents"."series_id" = "job_documents"."id")),
	CONSTRAINT "job_documents_coes_ck" CHECK ("job_documents"."doc_type" <> 'coes' or ("job_documents"."issuer_reference" is not null and "job_documents"."issue_date" is not null)),
	CONSTRAINT "job_documents_submitted_by_ck" CHECK (not ("job_documents"."submitted_by_user_id" is not null and "job_documents"."submitted_by_external_name" is not null)),
	CONSTRAINT "job_documents_default_ck" CHECK (not "job_documents"."is_default" or ("job_documents"."scan_status" <> 'infected' and "job_documents"."superseded_at" is null and "job_documents"."made_default_at" is not null)),
	CONSTRAINT "job_documents_review_ck" CHECK ("job_documents"."review_status" = 'pending' or ("job_documents"."scan_status" = 'clean' and "job_documents"."reviewed_by" is not null and "job_documents"."reviewed_at" is not null)),
	CONSTRAINT "job_documents_returned_ck" CHECK ("job_documents"."review_status" <> 'returned' or "job_documents"."return_reason" is not null),
	CONSTRAINT "job_documents_scan_ck" CHECK ("job_documents"."scan_status" = 'pending' or "job_documents"."scan_checked_at" is not null),
	CONSTRAINT "job_documents_locked_ck" CHECK (("job_documents"."locked_at" is null) = ("job_documents"."locked_for_job_version" is null)),
	CONSTRAINT "job_documents_doc_type_enum" CHECK ("job_documents"."doc_type" in ('coes', 'stc_form', 'design', 'site_plan', 'compliance', 'other')),
	CONSTRAINT "job_documents_source_enum" CHECK ("job_documents"."source" in ('web', 'app')),
	CONSTRAINT "job_documents_scan_status_enum" CHECK ("job_documents"."scan_status" in ('pending', 'clean', 'infected', 'failed')),
	CONSTRAINT "job_documents_review_status_enum" CHECK ("job_documents"."review_status" in ('pending', 'accepted', 'returned'))
);
--> statement-breakpoint
CREATE TABLE "report_exports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"job_version" integer NOT NULL,
	"version_no" integer NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"is_draft" boolean DEFAULT false NOT NULL,
	"billing_event_id" uuid,
	"estimate_id" uuid,
	"rule_version_ids" uuid[] DEFAULT array[]::uuid[] NOT NULL,
	"approved_reviewer_id" uuid,
	"approved_at" timestamp with time zone,
	"cover" jsonb,
	"sections" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"contents" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"generator_version" text,
	"storage_key" text,
	"sha256" text,
	"manifest_sha256" text,
	"byte_size" bigint,
	"page_count" integer,
	"requested_by" uuid,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"idempotency_key" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"started_at" timestamp with time zone,
	"generated_at" timestamp with time zone,
	"failed_at" timestamp with time zone,
	"error_code" text,
	"error" text,
	"superseded_at" timestamp with time zone,
	"superseded_reason" text,
	"superseded_by_report_id" uuid,
	"superseded_by_material_change_id" uuid,
	"download_count" integer DEFAULT 0 NOT NULL,
	"first_downloaded_at" timestamp with time zone,
	"last_downloaded_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "report_exports_draft_ck" CHECK ("report_exports"."is_draft" = ("report_exports"."kind" = 'draft_preview')),
	CONSTRAINT "report_exports_pack_ck" CHECK ("report_exports"."kind" <> 'evidence_pack' or ("report_exports"."billing_event_id" is not null and "report_exports"."approved_reviewer_id" is not null and "report_exports"."approved_at" is not null)),
	CONSTRAINT "report_exports_ready_ck" CHECK ("report_exports"."status" <> 'ready' or ("report_exports"."storage_key" is not null and "report_exports"."sha256" is not null and "report_exports"."generated_at" is not null and "report_exports"."cover" is not null)),
	CONSTRAINT "report_exports_failed_ck" CHECK ("report_exports"."status" <> 'failed' or ("report_exports"."failed_at" is not null and "report_exports"."error_code" is not null)),
	CONSTRAINT "report_exports_superseded_ck" CHECK ("report_exports"."status" <> 'superseded' or ("report_exports"."superseded_at" is not null and "report_exports"."superseded_reason" is not null)),
	CONSTRAINT "report_exports_hash_ck" CHECK (("report_exports"."sha256" is null or "report_exports"."sha256" ~ '^[0-9a-f]{64}$') and ("report_exports"."manifest_sha256" is null or "report_exports"."manifest_sha256" ~ '^[0-9a-f]{64}$')),
	CONSTRAINT "report_exports_manifest_ck" CHECK ("report_exports"."status" <> 'ready' or "report_exports"."kind" <> 'evidence_pack' or "report_exports"."manifest_sha256" is not null),
	CONSTRAINT "report_exports_numbers_ck" CHECK ("report_exports"."job_version" >= 1 and "report_exports"."version_no" >= 1 and "report_exports"."attempts" >= 0 and "report_exports"."download_count" >= 0 and ("report_exports"."byte_size" is null or "report_exports"."byte_size" > 0) and ("report_exports"."page_count" is null or "report_exports"."page_count" >= 1)),
	CONSTRAINT "report_exports_sections_ck" CHECK (jsonb_typeof("report_exports"."sections") = 'array' and jsonb_typeof("report_exports"."contents") = 'array'),
	CONSTRAINT "report_exports_kind_enum" CHECK ("report_exports"."kind" in ('evidence_pack', 'draft_preview')),
	CONSTRAINT "report_exports_status_enum" CHECK ("report_exports"."status" in ('queued', 'generating', 'ready', 'failed', 'superseded'))
);
--> statement-breakpoint
CREATE TABLE "signature_order_exceptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"signature_request_id" uuid NOT NULL,
	"job_version" integer NOT NULL,
	"reason_code" text NOT NULL,
	"note" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"requested_by" uuid NOT NULL,
	"requested_by_membership_id" uuid NOT NULL,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_by" uuid,
	"decided_by_membership_id" uuid,
	"decided_at" timestamp with time zone,
	"decision_note" text,
	"withdrawn_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"revoked_by" uuid,
	"revoked_reason" text,
	"revoked_by_material_change_id" uuid,
	"idempotency_key" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "signature_order_exceptions_reason_code_ck" CHECK ("signature_order_exceptions"."reason_code" ~ '^[a-z][a-z0-9_]{1,63}$'),
	CONSTRAINT "signature_order_exceptions_text_ck" CHECK (char_length(btrim("signature_order_exceptions"."note")) between 10 and 1000 and ("signature_order_exceptions"."decision_note" is null or char_length("signature_order_exceptions"."decision_note") <= 1000) and ("signature_order_exceptions"."revoked_reason" is null or char_length("signature_order_exceptions"."revoked_reason") <= 1000)),
	CONSTRAINT "signature_order_exceptions_version_ck" CHECK ("signature_order_exceptions"."job_version" >= 1),
	CONSTRAINT "signature_order_exceptions_decided_ck" CHECK (("signature_order_exceptions"."status" in ('approved', 'rejected') or ("signature_order_exceptions"."status" = 'revoked' and "signature_order_exceptions"."decided_at" is not null)) = ("signature_order_exceptions"."decided_at" is not null) and ("signature_order_exceptions"."decided_at" is null) = ("signature_order_exceptions"."decided_by" is null)),
	CONSTRAINT "signature_order_exceptions_independent_ck" CHECK ("signature_order_exceptions"."decided_by" is null or "signature_order_exceptions"."decided_by" <> "signature_order_exceptions"."requested_by"),
	CONSTRAINT "signature_order_exceptions_rejected_ck" CHECK ("signature_order_exceptions"."status" <> 'rejected' or "signature_order_exceptions"."decision_note" is not null),
	CONSTRAINT "signature_order_exceptions_withdrawn_ck" CHECK (("signature_order_exceptions"."status" = 'withdrawn') = ("signature_order_exceptions"."withdrawn_at" is not null)),
	CONSTRAINT "signature_order_exceptions_revoked_ck" CHECK (("signature_order_exceptions"."status" = 'revoked') = ("signature_order_exceptions"."revoked_at" is not null) and ("signature_order_exceptions"."revoked_at" is null or "signature_order_exceptions"."revoked_reason" is not null)),
	CONSTRAINT "signature_order_exceptions_status_enum" CHECK ("signature_order_exceptions"."status" in ('pending', 'approved', 'rejected', 'withdrawn', 'revoked'))
);
--> statement-breakpoint
CREATE TABLE "signature_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"job_declaration_id" uuid NOT NULL,
	"job_version" integer NOT NULL,
	"signer_role" text NOT NULL,
	"signer_user_id" uuid,
	"signer_membership_id" uuid,
	"customer_id" uuid,
	"signer_name" text NOT NULL,
	"signer_is_representative" boolean DEFAULT false NOT NULL,
	"signer_email" text,
	"signer_mobile" text,
	"declaration_template_id" uuid NOT NULL,
	"declaration_version" integer NOT NULL,
	"document_hash" text NOT NULL,
	"channel" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"sequence" integer NOT NULL,
	"due_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"requested_by" uuid,
	"requested_at" timestamp with time zone,
	"reminder_count" integer DEFAULT 0 NOT NULL,
	"last_reminder_at" timestamp with time zone,
	"sent_at" timestamp with time zone,
	"viewed_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"expired_at" timestamp with time zone,
	"signed_at" timestamp with time zone,
	"declined_at" timestamp with time zone,
	"decline_reason_code" text,
	"decline_reason" text,
	"invalidated_at" timestamp with time zone,
	"invalidated_by" uuid,
	"invalidated_reason" text,
	"invalidated_by_material_change_id" uuid,
	"superseded_by_request_id" uuid,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" uuid,
	"cancel_reason" text,
	"not_required_reason" text,
	"order_exception_id" uuid,
	"order_exception_approved_by" uuid,
	"order_exception_approved_at" timestamp with time zone,
	"order_exception_reason" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "signature_requests_signer_ck" CHECK (("signature_requests"."signer_role" = 'customer' and "signature_requests"."customer_id" is not null and "signature_requests"."signer_user_id" is null) or ("signature_requests"."signer_role" <> 'customer' and "signature_requests"."customer_id" is null and ("signature_requests"."signer_user_id" is not null or "signature_requests"."status" = 'not_required'))),
	CONSTRAINT "signature_requests_channel_ck" CHECK (("signature_requests"."signer_role" = 'customer' and "signature_requests"."channel" <> 'in_app') or ("signature_requests"."signer_role" <> 'customer' and "signature_requests"."channel" in ('in_app', 'in_person'))),
	CONSTRAINT "signature_requests_hash_ck" CHECK ("signature_requests"."document_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "signature_requests_numbers_ck" CHECK ("signature_requests"."job_version" >= 1 and "signature_requests"."declaration_version" >= 1 and "signature_requests"."sequence" >= 1 and "signature_requests"."reminder_count" >= 0),
	CONSTRAINT "signature_requests_requested_ck" CHECK ("signature_requests"."status" not in ('requested', 'sent', 'viewed') or "signature_requests"."requested_at" is not null),
	CONSTRAINT "signature_requests_sent_ck" CHECK ("signature_requests"."status" not in ('sent', 'viewed') or ("signature_requests"."sent_at" is not null and "signature_requests"."expires_at" is not null)),
	CONSTRAINT "signature_requests_signed_ck" CHECK ("signature_requests"."status" <> 'signed' or "signature_requests"."signed_at" is not null),
	CONSTRAINT "signature_requests_declined_ck" CHECK ("signature_requests"."status" <> 'declined' or ("signature_requests"."declined_at" is not null and "signature_requests"."decline_reason_code" is not null and ("signature_requests"."decline_reason_code" <> 'other' or "signature_requests"."decline_reason" is not null))),
	CONSTRAINT "signature_requests_expired_ck" CHECK ("signature_requests"."status" <> 'expired' or "signature_requests"."expired_at" is not null),
	CONSTRAINT "signature_requests_invalidated_ck" CHECK ("signature_requests"."status" <> 'invalidated' or ("signature_requests"."invalidated_at" is not null and "signature_requests"."invalidated_reason" is not null)),
	CONSTRAINT "signature_requests_cancelled_ck" CHECK ("signature_requests"."status" <> 'cancelled' or ("signature_requests"."cancelled_at" is not null and "signature_requests"."cancel_reason" is not null)),
	CONSTRAINT "signature_requests_not_required_ck" CHECK ("signature_requests"."status" <> 'not_required' or "signature_requests"."not_required_reason" is not null),
	CONSTRAINT "signature_requests_exception_ck" CHECK (("signature_requests"."order_exception_approved_by" is null) = ("signature_requests"."order_exception_approved_at" is null) and ("signature_requests"."order_exception_approved_by" is null or "signature_requests"."order_exception_reason" is not null) and ("signature_requests"."order_exception_id" is null) = ("signature_requests"."order_exception_approved_by" is null)),
	CONSTRAINT "signature_requests_exception_customer_ck" CHECK ("signature_requests"."order_exception_id" is null or "signature_requests"."signer_role" = 'customer'),
	CONSTRAINT "signature_requests_signer_role_enum" CHECK ("signature_requests"."signer_role" in ('installer', 'designer', 'electrician', 'customer')),
	CONSTRAINT "signature_requests_channel_enum" CHECK ("signature_requests"."channel" in ('in_app', 'in_person', 'email', 'sms', 'email_and_sms')),
	CONSTRAINT "signature_requests_status_enum" CHECK ("signature_requests"."status" in ('pending', 'requested', 'sent', 'viewed', 'signed', 'declined', 'expired', 'invalidated', 'cancelled', 'not_required')),
	CONSTRAINT "signature_requests_decline_reason_code_enum" CHECK ("signature_requests"."decline_reason_code" in ('customer_details', 'address', 'equipment_details', 'installation_date', 'declaration_wording', 'other'))
);
--> statement-breakpoint
CREATE TABLE "signatures" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"signature_request_id" uuid NOT NULL,
	"job_declaration_id" uuid NOT NULL,
	"signer_role" text NOT NULL,
	"signer_name" text NOT NULL,
	"signer_user_id" uuid,
	"signer_membership_id" uuid,
	"customer_id" uuid,
	"signing_token_id" uuid,
	"witness_user_id" uuid,
	"image_key" text NOT NULL,
	"image_sha256" text NOT NULL,
	"strokes" jsonb NOT NULL,
	"consent_given" boolean DEFAULT true NOT NULL,
	"consent_version" integer NOT NULL,
	"consent_text_hash" text NOT NULL,
	"privacy_notice_id" uuid,
	"document_hash" text NOT NULL,
	"job_version" integer NOT NULL,
	"channel" text NOT NULL,
	"signed_at" timestamp with time zone NOT NULL,
	"signed_at_client" timestamp with time zone,
	"client_timezone" text,
	"client_signature_id" text,
	"ip" text,
	"user_agent" text,
	"device_id" uuid,
	"latitude" double precision,
	"longitude" double precision,
	"accuracy_m" double precision,
	"signed_record_key" text,
	"signed_record_sha256" text,
	"signed_record_generated_at" timestamp with time zone,
	"status" text DEFAULT 'valid' NOT NULL,
	"invalidated_at" timestamp with time zone,
	"invalidated_by" uuid,
	"invalidated_reason" text,
	"invalidated_by_material_change_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "signatures_hash_ck" CHECK ("signatures"."image_sha256" ~ '^[0-9a-f]{64}$' and "signatures"."consent_text_hash" ~ '^[0-9a-f]{64}$' and "signatures"."document_hash" ~ '^[0-9a-f]{64}$' and ("signatures"."signed_record_sha256" is null or "signatures"."signed_record_sha256" ~ '^[0-9a-f]{64}$')),
	CONSTRAINT "signatures_consent_ck" CHECK ("signatures"."consent_given" and "signatures"."consent_version" >= 1 and "signatures"."job_version" >= 1),
	CONSTRAINT "signatures_signer_ck" CHECK (("signatures"."signer_role" = 'customer' and "signatures"."customer_id" is not null and "signatures"."signing_token_id" is not null and "signatures"."channel" <> 'in_app') or ("signatures"."signer_role" <> 'customer' and "signatures"."signer_user_id" is not null and "signatures"."channel" in ('in_app', 'in_person'))),
	CONSTRAINT "signatures_witness_ck" CHECK ("signatures"."channel" <> 'in_person' or "signatures"."witness_user_id" is not null),
	CONSTRAINT "signatures_strokes_ck" CHECK (jsonb_typeof("signatures"."strokes") = 'array' and jsonb_array_length("signatures"."strokes") >= 1),
	CONSTRAINT "signatures_location_ck" CHECK (("signatures"."latitude" is null) = ("signatures"."longitude" is null) and ("signatures"."accuracy_m" is null or "signatures"."accuracy_m" >= 0)),
	CONSTRAINT "signatures_invalidated_ck" CHECK ("signatures"."status" <> 'invalidated' or ("signatures"."invalidated_at" is not null and "signatures"."invalidated_reason" is not null)),
	CONSTRAINT "signatures_record_ck" CHECK (("signatures"."signed_record_key" is null) = ("signatures"."signed_record_sha256" is null) and ("signatures"."signed_record_key" is null) = ("signatures"."signed_record_generated_at" is null)),
	CONSTRAINT "signatures_privacy_notice_ck" CHECK ("signatures"."privacy_notice_id" is null or "signatures"."signer_role" = 'customer'),
	CONSTRAINT "signatures_signer_role_enum" CHECK ("signatures"."signer_role" in ('installer', 'designer', 'electrician', 'customer')),
	CONSTRAINT "signatures_channel_enum" CHECK ("signatures"."channel" in ('in_app', 'in_person', 'email_link', 'sms_link')),
	CONSTRAINT "signatures_status_enum" CHECK ("signatures"."status" in ('valid', 'invalidated'))
);
--> statement-breakpoint
CREATE TABLE "signing_renewal_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid,
	"token_hash" text NOT NULL,
	"signing_token_id" uuid,
	"signature_request_id" uuid,
	"job_id" uuid,
	"outcome" text NOT NULL,
	"notified_count" integer DEFAULT 0 NOT NULL,
	"ip_hash" text,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "signing_renewal_requests_hash_ck" CHECK ("signing_renewal_requests"."token_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "signing_renewal_requests_known_ck" CHECK (("signing_renewal_requests"."outcome" = 'unknown_token') = ("signing_renewal_requests"."signing_token_id" is null) and ("signing_renewal_requests"."signing_token_id" is null or ("signing_renewal_requests"."company_id" is not null and "signing_renewal_requests"."signature_request_id" is not null and "signing_renewal_requests"."job_id" is not null))),
	CONSTRAINT "signing_renewal_requests_notified_ck" CHECK ("signing_renewal_requests"."notified_count" >= 0 and ("signing_renewal_requests"."outcome" = 'notified' or "signing_renewal_requests"."notified_count" = 0)),
	CONSTRAINT "signing_renewal_requests_outcome_enum" CHECK ("signing_renewal_requests"."outcome" in ('notified', 'already_signed', 'rate_limited', 'unknown_token', 'job_inactive'))
);
--> statement-breakpoint
CREATE TABLE "signing_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"signature_request_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"mode" text DEFAULT 'remote' NOT NULL,
	"channel" text NOT NULL,
	"sent_to_email_masked" text,
	"sent_to_mobile_masked" text,
	"ttl_hours" integer,
	"expires_at" timestamp with time zone NOT NULL,
	"idempotency_key" text,
	"source" text NOT NULL,
	"created_by" uuid,
	"witness_user_id" uuid,
	"handover_device_id" uuid,
	"sent_at" timestamp with time zone,
	"first_viewed_at" timestamp with time zone,
	"last_viewed_at" timestamp with time zone,
	"view_count" integer DEFAULT 0 NOT NULL,
	"verification_required" boolean DEFAULT true NOT NULL,
	"otp_hash" text,
	"otp_channel" text,
	"otp_sent_at" timestamp with time zone,
	"otp_expires_at" timestamp with time zone,
	"otp_send_count" integer DEFAULT 0 NOT NULL,
	"otp_attempts" integer DEFAULT 0 NOT NULL,
	"verified_at" timestamp with time zone,
	"locked_at" timestamp with time zone,
	"session_hash" text,
	"session_started_at" timestamp with time zone,
	"session_last_seen_at" timestamp with time zone,
	"session_expires_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"used_at" timestamp with time zone,
	"consumed_for" text,
	"revoked_at" timestamp with time zone,
	"revoked_by" uuid,
	"revoked_reason" text,
	"renewal_request_count" integer DEFAULT 0 NOT NULL,
	"last_renewal_requested_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "signing_tokens_hash_ck" CHECK ("signing_tokens"."token_hash" ~ '^[0-9a-f]{64}$' and ("signing_tokens"."otp_hash" is null or "signing_tokens"."otp_hash" ~ '^[0-9a-f]{64}$') and ("signing_tokens"."session_hash" is null or "signing_tokens"."session_hash" ~ '^[0-9a-f]{64}$')),
	CONSTRAINT "signing_tokens_mode_ck" CHECK (("signing_tokens"."mode" = 'handover') = ("signing_tokens"."channel" = 'in_person') and ("signing_tokens"."mode" <> 'handover' or "signing_tokens"."witness_user_id" is not null)),
	CONSTRAINT "signing_tokens_remote_ttl_ck" CHECK ("signing_tokens"."mode" <> 'remote' or ("signing_tokens"."ttl_hours" between 1 and 720 and "signing_tokens"."sent_at" is not null)),
	CONSTRAINT "signing_tokens_counts_ck" CHECK ("signing_tokens"."view_count" >= 0 and "signing_tokens"."otp_send_count" >= 0 and "signing_tokens"."otp_attempts" >= 0 and "signing_tokens"."renewal_request_count" >= 0),
	CONSTRAINT "signing_tokens_revoked_ck" CHECK (("signing_tokens"."revoked_at" is null) = ("signing_tokens"."revoked_reason" is null)),
	CONSTRAINT "signing_tokens_used_ck" CHECK (("signing_tokens"."used_at" is null) = ("signing_tokens"."consumed_for" is null) and ("signing_tokens"."used_at" is null or "signing_tokens"."mode" <> 'preview')),
	CONSTRAINT "signing_tokens_locked_ck" CHECK ("signing_tokens"."locked_at" is null or "signing_tokens"."revoked_reason" = 'locked'),
	CONSTRAINT "signing_tokens_otp_ck" CHECK (("signing_tokens"."otp_hash" is null) = ("signing_tokens"."otp_expires_at" is null) and ("signing_tokens"."otp_hash" is null or "signing_tokens"."otp_channel" is not null)),
	CONSTRAINT "signing_tokens_mode_enum" CHECK ("signing_tokens"."mode" in ('remote', 'handover', 'preview')),
	CONSTRAINT "signing_tokens_channel_enum" CHECK ("signing_tokens"."channel" in ('email', 'sms', 'email_and_sms', 'in_person')),
	CONSTRAINT "signing_tokens_source_enum" CHECK ("signing_tokens"."source" in ('company_admin', 'field_app')),
	CONSTRAINT "signing_tokens_otp_channel_enum" CHECK ("signing_tokens"."otp_channel" in ('email', 'sms')),
	CONSTRAINT "signing_tokens_consumed_for_enum" CHECK ("signing_tokens"."consumed_for" in ('signature', 'decline')),
	CONSTRAINT "signing_tokens_revoked_reason_enum" CHECK ("signing_tokens"."revoked_reason" in ('resend', 'used', 'request_closed', 'material_change', 'cancelled', 'locked', 'delivery_failed'))
);
--> statement-breakpoint
CREATE TABLE "stc_estimate_components" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"estimate_id" uuid NOT NULL,
	"component" text NOT NULL,
	"status" text NOT NULL,
	"quantity" integer,
	"unrounded_quantity" numeric(14, 4),
	"rounding" jsonb,
	"rule_version_id" uuid,
	"rule_set_code" text,
	"rule_version_no" integer,
	"rule_label" text,
	"rule_effective_from" date,
	"rule_parameters_hash" text,
	"rule_is_illustrative" boolean DEFAULT false NOT NULL,
	"reference_source_name" text,
	"inputs" jsonb NOT NULL,
	"trace" jsonb,
	"unavailable_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stc_estimate_components_status_ck" CHECK (("stc_estimate_components"."status" = 'ok' and "stc_estimate_components"."quantity" >= 0 and "stc_estimate_components"."rule_label" is not null) or ("stc_estimate_components"."status" = 'unavailable' and "stc_estimate_components"."quantity" is null and "stc_estimate_components"."unavailable_reason" is not null)),
	CONSTRAINT "stc_estimate_components_hash_ck" CHECK ("stc_estimate_components"."rule_parameters_hash" is null or "stc_estimate_components"."rule_parameters_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "stc_estimate_components_component_enum" CHECK ("stc_estimate_components"."component" in ('pv', 'battery')),
	CONSTRAINT "stc_estimate_components_status_enum" CHECK ("stc_estimate_components"."status" in ('ok', 'unavailable'))
);
--> statement-breakpoint
CREATE TABLE "stc_estimates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"job_id" uuid,
	"job_version" integer,
	"kind" text NOT NULL,
	"calculator_mode" text,
	"snapshot_no" integer,
	"status" text NOT NULL,
	"basis" text NOT NULL,
	"pv_rule_version_id" uuid,
	"battery_rule_version_id" uuid,
	"pv_rule_label" text,
	"battery_rule_label" text,
	"inputs" jsonb NOT NULL,
	"pv_stcs" integer,
	"battery_stcs" integer,
	"total_stcs" integer,
	"unavailable_reason" text,
	"reference_rate_cents" integer,
	"external_value_cents" integer,
	"reference_source" text,
	"installation_price_incl_gst_cents" integer,
	"external_values_updated_by" uuid,
	"external_values_updated_at" timestamp with time zone,
	"plan_version_id" uuid,
	"pv_rate_cents" integer,
	"battery_rate_cents" integer,
	"fee_cents" integer,
	"previous_estimate_id" uuid,
	"comparison" jsonb,
	"reason" text,
	"reconciliation_reason" text,
	"reconciliation_source" text,
	"second_reviewer_id" uuid,
	"second_reviewed_at" timestamp with time zone,
	"rejection_reason" text,
	"calculated_by" uuid,
	"calculated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"invalidated_at" timestamp with time zone,
	"invalidated_reason" text,
	"invalidated_by_material_change_id" uuid,
	"superseded_at" timestamp with time zone,
	"superseded_by_estimate_id" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "stc_estimates_kind_ck" CHECK (("stc_estimates"."kind" = 'job' and "stc_estimates"."job_id" is not null and "stc_estimates"."job_version" >= 1 and "stc_estimates"."snapshot_no" >= 1 and "stc_estimates"."calculator_mode" is null) or ("stc_estimates"."kind" = 'calculator' and "stc_estimates"."job_id" is null and "stc_estimates"."job_version" is null and "stc_estimates"."snapshot_no" is null and "stc_estimates"."calculator_mode" is not null)),
	CONSTRAINT "stc_estimates_unavailable_ck" CHECK (("stc_estimates"."status" <> 'unavailable' or ("stc_estimates"."total_stcs" is null and "stc_estimates"."unavailable_reason" is not null)) and ("stc_estimates"."status" not in ('current', 'pending_review') or "stc_estimates"."total_stcs" is not null)),
	CONSTRAINT "stc_estimates_quantities_ck" CHECK (("stc_estimates"."pv_stcs" is null or "stc_estimates"."pv_stcs" >= 0) and ("stc_estimates"."battery_stcs" is null or "stc_estimates"."battery_stcs" >= 0) and ("stc_estimates"."total_stcs" is null or "stc_estimates"."total_stcs" = coalesce("stc_estimates"."pv_stcs", 0) + coalesce("stc_estimates"."battery_stcs", 0))),
	CONSTRAINT "stc_estimates_external_ck" CHECK (("stc_estimates"."reference_rate_cents" is null or ("stc_estimates"."reference_rate_cents" >= 0 and "stc_estimates"."reference_source" is not null)) and ("stc_estimates"."installation_price_incl_gst_cents" is null or "stc_estimates"."installation_price_incl_gst_cents" >= 0) and ("stc_estimates"."external_value_cents" is null or ("stc_estimates"."reference_rate_cents" is not null and "stc_estimates"."total_stcs" is not null and "stc_estimates"."external_value_cents" = "stc_estimates"."total_stcs"::bigint * "stc_estimates"."reference_rate_cents"))),
	CONSTRAINT "stc_estimates_fee_ck" CHECK (("stc_estimates"."pv_rate_cents" is null or "stc_estimates"."pv_rate_cents" >= 0) and ("stc_estimates"."battery_rate_cents" is null or "stc_estimates"."battery_rate_cents" >= 0) and ("stc_estimates"."fee_cents" is null or "stc_estimates"."fee_cents" >= 0) and ("stc_estimates"."kind" = 'calculator' or ("stc_estimates"."plan_version_id" is null and "stc_estimates"."fee_cents" is null))),
	CONSTRAINT "stc_estimates_reconciliation_ck" CHECK ("stc_estimates"."basis" <> 'manual_reconciliation' or ("stc_estimates"."kind" = 'job' and "stc_estimates"."reconciliation_reason" is not null and char_length(btrim("stc_estimates"."reconciliation_reason")) between 10 and 1000 and "stc_estimates"."reconciliation_source" is not null and char_length(btrim("stc_estimates"."reconciliation_source")) between 1 and 200 and ("stc_estimates"."status" <> 'current' or "stc_estimates"."second_reviewed_at" is not null))),
	CONSTRAINT "stc_estimates_review_state_ck" CHECK ("stc_estimates"."status" not in ('pending_review', 'rejected') or "stc_estimates"."basis" = 'manual_reconciliation'),
	CONSTRAINT "stc_estimates_pending_ck" CHECK ("stc_estimates"."status" <> 'pending_review' or ("stc_estimates"."second_reviewer_id" is null and "stc_estimates"."second_reviewed_at" is null)),
	CONSTRAINT "stc_estimates_rejected_ck" CHECK ("stc_estimates"."status" <> 'rejected' or ("stc_estimates"."second_reviewed_at" is not null and "stc_estimates"."rejection_reason" is not null and char_length("stc_estimates"."rejection_reason") <= 1000)),
	CONSTRAINT "stc_estimates_second_reviewer_ck" CHECK (("stc_estimates"."second_reviewer_id" is null) = ("stc_estimates"."second_reviewed_at" is null) and ("stc_estimates"."second_reviewer_id" is null or ("stc_estimates"."calculated_by" is not null and "stc_estimates"."second_reviewer_id" <> "stc_estimates"."calculated_by"))),
	CONSTRAINT "stc_estimates_basis_ck" CHECK (("stc_estimates"."basis" = 'entered_quantities') = ("stc_estimates"."calculator_mode" is not distinct from 'quantities')),
	CONSTRAINT "stc_estimates_invalidated_ck" CHECK ("stc_estimates"."status" <> 'invalidated' or ("stc_estimates"."invalidated_at" is not null and "stc_estimates"."invalidated_reason" is not null)),
	CONSTRAINT "stc_estimates_superseded_ck" CHECK ("stc_estimates"."status" <> 'superseded' or "stc_estimates"."superseded_at" is not null),
	CONSTRAINT "stc_estimates_kind_enum" CHECK ("stc_estimates"."kind" in ('job', 'calculator')),
	CONSTRAINT "stc_estimates_calculator_mode_enum" CHECK ("stc_estimates"."calculator_mode" in ('rules', 'quantities')),
	CONSTRAINT "stc_estimates_status_enum" CHECK ("stc_estimates"."status" in ('current', 'invalidated', 'superseded', 'unavailable', 'pending_review', 'rejected')),
	CONSTRAINT "stc_estimates_basis_enum" CHECK ("stc_estimates"."basis" in ('verified_rule', 'example_only', 'manual_reconciliation', 'entered_quantities'))
);
--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"seq" bigint GENERATED ALWAYS AS IDENTITY (sequence name "audit_logs_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"company_id" uuid,
	"actor_user_id" uuid,
	"actor_membership_id" uuid,
	"actor_type" text NOT NULL,
	"actor_label" text,
	"action" text NOT NULL,
	"module" text,
	"entity_type" text NOT NULL,
	"entity_id" text,
	"job_id" uuid,
	"summary" text,
	"reference_display" text,
	"result" text,
	"before" jsonb,
	"after" jsonb,
	"reason" text,
	"source" text,
	"correlation_id" text,
	"request_id" text,
	"support_grant_id" uuid,
	"device_id" uuid,
	"ip" text,
	"user_agent" text,
	"prev_hash" text,
	"hash" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "audit_logs_hash_ck" CHECK (("audit_logs"."hash" is null or "audit_logs"."hash" ~ '^[0-9a-f]{64}$') and ("audit_logs"."prev_hash" is null or "audit_logs"."prev_hash" ~ '^[0-9a-f]{64}$')),
	CONSTRAINT "audit_logs_actor_type_enum" CHECK ("audit_logs"."actor_type" in ('user', 'system', 'support', 'signer', 'provider')),
	CONSTRAINT "audit_logs_module_enum" CHECK ("audit_logs"."module" in ('companies', 'users', 'plans', 'stc_rules', 'equipment', 'tasks', 'checklist_templates', 'ledger', 'payments', 'communications', 'notifications', 'support', 'integrations', 'settings', 'security', 'reports', 'jobs', 'field_capture', 'corrections', 'reviews', 'signatures', 'documents', 'estimates', 'billing', 'exports', 'assignments', 'team', 'governance')),
	CONSTRAINT "audit_logs_result_enum" CHECK ("audit_logs"."result" in ('processed', 'published', 'approved', 'saved', 'sent', 'draft', 'pending', 'failed', 'rejected', 'denied', 'closed', 'revoked', 'expired')),
	CONSTRAINT "audit_logs_source_enum" CHECK ("audit_logs"."source" in ('super_admin_web', 'company_admin_web', 'field_app', 'signing_page', 'api', 'worker', 'provider_webhook'))
);
--> statement-breakpoint
CREATE TABLE "data_exports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid,
	"kind" text NOT NULL,
	"filters" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"requested_by" uuid NOT NULL,
	"membership_id" uuid,
	"idempotency_key" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"file_name" text,
	"row_count" integer,
	"storage_key" text,
	"sha256" text,
	"byte_size" bigint,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"failed_at" timestamp with time zone,
	"error_code" text,
	"expires_at" timestamp with time zone,
	"download_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "data_exports_ready_ck" CHECK ("data_exports"."status" <> 'ready' or ("data_exports"."storage_key" is not null and "data_exports"."sha256" is not null and "data_exports"."completed_at" is not null and "data_exports"."expires_at" is not null and "data_exports"."row_count" is not null)),
	CONSTRAINT "data_exports_member_ck" CHECK (("data_exports"."company_id" is null) = ("data_exports"."membership_id" is null)),
	CONSTRAINT "data_exports_failed_ck" CHECK ("data_exports"."status" <> 'failed' or ("data_exports"."failed_at" is not null and "data_exports"."error_code" is not null)),
	CONSTRAINT "data_exports_hash_ck" CHECK ("data_exports"."sha256" is null or "data_exports"."sha256" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "data_exports_counts_ck" CHECK ("data_exports"."download_count" >= 0 and ("data_exports"."row_count" is null or "data_exports"."row_count" >= 0) and ("data_exports"."byte_size" is null or "data_exports"."byte_size" > 0) and "data_exports"."attempts" >= 0),
	CONSTRAINT "data_exports_kind_enum" CHECK ("data_exports"."kind" in ('activity', 'operations_report', 'installations_report', 'audit_events', 'notification_messages', 'platform_report', 'billing_invoices', 'credit_ledger', 'jobs_list', 'location_access')),
	CONSTRAINT "data_exports_status_enum" CHECK ("data_exports"."status" in ('queued', 'building', 'ready', 'failed', 'expired'))
);
--> statement-breakpoint
CREATE TABLE "file_access_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid,
	"user_id" uuid,
	"membership_id" uuid,
	"actor_type" text NOT NULL,
	"resource_type" text NOT NULL,
	"resource_id" uuid NOT NULL,
	"job_id" uuid,
	"action" text NOT NULL,
	"outcome" text DEFAULT 'allowed' NOT NULL,
	"purpose" text,
	"support_grant_id" uuid,
	"signing_token_id" uuid,
	"device_id" uuid,
	"signed_url_expires_at" timestamp with time zone,
	"correlation_id" text,
	"ip" text,
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "file_access_log_support_ck" CHECK ("file_access_log"."actor_type" <> 'support' or "file_access_log"."support_grant_id" is not null),
	CONSTRAINT "file_access_log_actor_type_enum" CHECK ("file_access_log"."actor_type" in ('user', 'support', 'signer', 'system')),
	CONSTRAINT "file_access_log_resource_type_enum" CHECK ("file_access_log"."resource_type" in ('evidence_original', 'evidence_preview', 'evidence_export', 'document', 'declaration', 'signature', 'signed_record', 'report_export', 'report_preview', 'invoice', 'data_export', 'credential_file', 'catalogue_import')),
	CONSTRAINT "file_access_log_action_enum" CHECK ("file_access_log"."action" in ('view', 'download', 'signed_url', 'preview')),
	CONSTRAINT "file_access_log_outcome_enum" CHECK ("file_access_log"."outcome" in ('allowed', 'denied'))
);
--> statement-breakpoint
CREATE TABLE "file_scans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"source_type" text NOT NULL,
	"source_id" uuid NOT NULL,
	"sha256" text NOT NULL,
	"engine" text NOT NULL,
	"engine_version" text,
	"verdict" text NOT NULL,
	"detail" text,
	"trigger" text DEFAULT 'upload' NOT NULL,
	"requested_by" uuid,
	"duration_ms" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "file_scans_hash_ck" CHECK ("file_scans"."sha256" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "file_scans_detail_ck" CHECK (("file_scans"."detail" is null or char_length("file_scans"."detail") <= 500) and ("file_scans"."duration_ms" is null or "file_scans"."duration_ms" >= 0)),
	CONSTRAINT "file_scans_source_type_enum" CHECK ("file_scans"."source_type" in ('job_document', 'credential_upload')),
	CONSTRAINT "file_scans_engine_enum" CHECK ("file_scans"."engine" in ('builtin', 'clamd')),
	CONSTRAINT "file_scans_verdict_enum" CHECK ("file_scans"."verdict" in ('clean', 'infected', 'unavailable')),
	CONSTRAINT "file_scans_trigger_enum" CHECK ("file_scans"."trigger" in ('upload', 'rescan', 'retry'))
);
--> statement-breakpoint
CREATE TABLE "integration_health_checks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"provider" text NOT NULL,
	"ok" boolean NOT NULL,
	"latency_ms" integer,
	"error_code" text,
	"message" text,
	"trigger" text DEFAULT 'schedule' NOT NULL,
	"checked_by" uuid,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "integration_health_checks_values_ck" CHECK (("integration_health_checks"."latency_ms" is null or "integration_health_checks"."latency_ms" >= 0) and ("integration_health_checks"."ok" or "integration_health_checks"."error_code" is not null) and ("integration_health_checks"."message" is null or char_length("integration_health_checks"."message") <= 500)),
	CONSTRAINT "integration_health_checks_kind_enum" CHECK ("integration_health_checks"."kind" in ('payments', 'email', 'sms', 'push', 'maps', 'geocoding', 'storage', 'antivirus', 'equipment_data')),
	CONSTRAINT "integration_health_checks_trigger_enum" CHECK ("integration_health_checks"."trigger" in ('schedule', 'manual'))
);
--> statement-breakpoint
CREATE TABLE "job_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"status" text NOT NULL,
	"trigger" text DEFAULT 'schedule' NOT NULL,
	"triggered_by" uuid,
	"worker_id" text,
	"scheduled_for" timestamp with time zone,
	"items_processed" integer DEFAULT 0 NOT NULL,
	"items_failed" integer DEFAULT 0 NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"summary" jsonb,
	"error" text,
	CONSTRAINT "job_runs_counts_ck" CHECK ("job_runs"."items_processed" >= 0 and "job_runs"."items_failed" >= 0),
	CONSTRAINT "job_runs_finished_ck" CHECK (("job_runs"."status" = 'running') = ("job_runs"."finished_at" is null) and ("job_runs"."status" <> 'failed' or "job_runs"."error" is not null)),
	CONSTRAINT "job_runs_status_enum" CHECK ("job_runs"."status" in ('running', 'succeeded', 'failed')),
	CONSTRAINT "job_runs_trigger_enum" CHECK ("job_runs"."trigger" in ('schedule', 'manual', 'startup'))
);
--> statement-breakpoint
CREATE TABLE "job_types" (
	"code" text PRIMARY KEY NOT NULL,
	"label" text NOT NULL,
	"description" text NOT NULL,
	"icon" text NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"restricted" boolean DEFAULT false NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "job_types_restricted_ck" CHECK (not ("job_types"."restricted" and "job_types"."enabled")),
	CONSTRAINT "job_types_code_enum" CHECK ("job_types"."code" in ('PV', 'PVB', 'BAT', 'SWH', 'PRC'))
);
--> statement-breakpoint
CREATE TABLE "location_access_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"actor_type" text NOT NULL,
	"user_id" uuid,
	"membership_id" uuid,
	"device_id" uuid,
	"support_grant_id" uuid,
	"job_id" uuid,
	"subject_type" text NOT NULL,
	"subject_id" uuid,
	"item_count" integer DEFAULT 1 NOT NULL,
	"data_kinds" text[] NOT NULL,
	"purpose" text NOT NULL,
	"source" text,
	"endpoint" text,
	"correlation_id" text,
	"ip" text,
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "location_access_log_kinds_ck" CHECK (cardinality("location_access_log"."data_kinds") >= 1 and "location_access_log"."data_kinds" <@ array['coordinates', 'map', 'distance']::text[]),
	CONSTRAINT "location_access_log_count_ck" CHECK ("location_access_log"."item_count" >= 0 and ("location_access_log"."subject_id" is null or "location_access_log"."item_count" = 1)),
	CONSTRAINT "location_access_log_purpose_ck" CHECK (char_length("location_access_log"."purpose") between 1 and 120),
	CONSTRAINT "location_access_log_support_ck" CHECK ("location_access_log"."actor_type" <> 'support' or "location_access_log"."support_grant_id" is not null),
	CONSTRAINT "location_access_log_user_ck" CHECK ("location_access_log"."actor_type" not in ('user', 'support') or "location_access_log"."user_id" is not null),
	CONSTRAINT "location_access_log_actor_type_enum" CHECK ("location_access_log"."actor_type" in ('user', 'support', 'signer', 'system')),
	CONSTRAINT "location_access_log_subject_type_enum" CHECK ("location_access_log"."subject_type" in ('job', 'site', 'site_pin_history', 'evidence_asset', 'capture_event', 'field_check_in', 'site_review_request', 'job_visit', 'signature')),
	CONSTRAINT "location_access_log_source_enum" CHECK ("location_access_log"."source" in ('super_admin_web', 'company_admin_web', 'field_app', 'signing_page', 'api', 'worker', 'provider_webhook'))
);
--> statement-breakpoint
CREATE TABLE "message_deliveries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reference" text NOT NULL,
	"company_id" uuid,
	"channel" text NOT NULL,
	"trigger_key" text,
	"template_key" text NOT NULL,
	"template_version_id" uuid,
	"recipient_type" text NOT NULL,
	"recipient_user_id" uuid,
	"recipient_hash" text NOT NULL,
	"recipient_masked" text NOT NULL,
	"notification_id" uuid,
	"signing_token_id" uuid,
	"provider" text NOT NULL,
	"provider_message_id" text,
	"status" text DEFAULT 'queued' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"max_attempts" integer DEFAULT 5 NOT NULL,
	"next_attempt_at" timestamp with time zone,
	"last_error_code" text,
	"last_error" text,
	"subject" text,
	"related_entity_type" text,
	"related_entity_id" uuid,
	"job_id" uuid,
	"is_test" boolean DEFAULT false NOT NULL,
	"dedupe_key" text,
	"manual_retry_count" integer DEFAULT 0 NOT NULL,
	"last_manual_retry_by" uuid,
	"last_manual_retry_at" timestamp with time zone,
	"correlation_id" text,
	"queued_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone,
	"delivered_at" timestamp with time zone,
	"failed_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"cancel_reason" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "message_deliveries_hash_ck" CHECK ("message_deliveries"."recipient_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "message_deliveries_attempts_ck" CHECK ("message_deliveries"."attempts" between 0 and "message_deliveries"."max_attempts" + "message_deliveries"."manual_retry_count" and "message_deliveries"."max_attempts" >= 1 and "message_deliveries"."manual_retry_count" >= 0),
	CONSTRAINT "message_deliveries_retry_ck" CHECK ("message_deliveries"."status" <> 'retry' or "message_deliveries"."next_attempt_at" is not null),
	CONSTRAINT "message_deliveries_sent_ck" CHECK ("message_deliveries"."status" not in ('sent', 'delivered') or "message_deliveries"."sent_at" is not null),
	CONSTRAINT "message_deliveries_delivered_ck" CHECK ("message_deliveries"."status" <> 'delivered' or "message_deliveries"."delivered_at" is not null),
	CONSTRAINT "message_deliveries_failed_ck" CHECK ("message_deliveries"."status" not in ('failed', 'bounced') or ("message_deliveries"."failed_at" is not null and "message_deliveries"."last_error_code" is not null)),
	CONSTRAINT "message_deliveries_cancelled_ck" CHECK ("message_deliveries"."status" <> 'cancelled' or ("message_deliveries"."cancelled_at" is not null and "message_deliveries"."cancel_reason" is not null)),
	CONSTRAINT "message_deliveries_customer_ck" CHECK ("message_deliveries"."recipient_type" = 'customer' or "message_deliveries"."signing_token_id" is null),
	CONSTRAINT "message_deliveries_channel_enum" CHECK ("message_deliveries"."channel" in ('email', 'sms', 'push')),
	CONSTRAINT "message_deliveries_recipient_type_enum" CHECK ("message_deliveries"."recipient_type" in ('platform_user', 'company_user', 'field_user', 'customer', 'external')),
	CONSTRAINT "message_deliveries_status_enum" CHECK ("message_deliveries"."status" in ('queued', 'sending', 'sent', 'delivered', 'retry', 'failed', 'bounced', 'cancelled'))
);
--> statement-breakpoint
CREATE TABLE "message_template_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"template_id" uuid NOT NULL,
	"version_no" integer NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"sms_text" text,
	"push_text" text,
	"cta_label" text,
	"change_note" text,
	"based_on_version_id" uuid,
	"author_id" uuid,
	"published_by" uuid,
	"published_at" timestamp with time zone,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "message_template_versions_lengths_ck" CHECK ("message_template_versions"."version_no" >= 1 and char_length("message_template_versions"."title") between 1 and 120 and char_length("message_template_versions"."body") between 1 and 1000 and ("message_template_versions"."sms_text" is null or char_length("message_template_versions"."sms_text") <= 320) and ("message_template_versions"."push_text" is null or char_length("message_template_versions"."push_text") <= 178) and ("message_template_versions"."cta_label" is null or char_length("message_template_versions"."cta_label") <= 24) and ("message_template_versions"."change_note" is null or char_length("message_template_versions"."change_note") <= 500)),
	CONSTRAINT "message_template_versions_published_ck" CHECK ("message_template_versions"."status" = 'draft' or ("message_template_versions"."published_at" is not null and "message_template_versions"."published_by" is not null and "message_template_versions"."change_note" is not null)),
	CONSTRAINT "message_template_versions_archived_ck" CHECK ("message_template_versions"."status" <> 'archived' or "message_template_versions"."archived_at" is not null),
	CONSTRAINT "message_template_versions_status_enum" CHECK ("message_template_versions"."status" in ('draft', 'published', 'archived'))
);
--> statement-breakpoint
CREATE TABLE "message_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"audience" text NOT NULL,
	"allowed_variables" text[] DEFAULT array[]::text[] NOT NULL,
	"sample_values" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"allows_signing_link" boolean DEFAULT false NOT NULL,
	"has_cta" boolean DEFAULT false NOT NULL,
	"uses_personal_data" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "message_templates_key_uq" UNIQUE("key"),
	CONSTRAINT "message_templates_key_ck" CHECK ("message_templates"."key" ~ '^[a-z][a-z0-9_.]*$'),
	CONSTRAINT "message_templates_signing_link_ck" CHECK (not "message_templates"."allows_signing_link" or "message_templates"."audience" = 'customer'),
	CONSTRAINT "message_templates_audience_enum" CHECK ("message_templates"."audience" in ('company_staff', 'field_staff', 'customer', 'platform_staff'))
);
--> statement-breakpoint
CREATE TABLE "notification_policies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"event_key" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"channels" text[] NOT NULL,
	"lead_time_minutes" integer,
	"locked" boolean DEFAULT false NOT NULL,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "notification_policies_channels_ck" CHECK (cardinality("notification_policies"."channels") >= 1 or not "notification_policies"."enabled"),
	CONSTRAINT "notification_policies_locked_ck" CHECK (not "notification_policies"."locked" or "notification_policies"."enabled"),
	CONSTRAINT "notification_policies_lead_time_ck" CHECK ("notification_policies"."lead_time_minutes" is null or "notification_policies"."lead_time_minutes" in (15, 30, 60, 120, 1440))
);
--> statement-breakpoint
CREATE TABLE "notification_rules" (
	"trigger_key" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"audience" text NOT NULL,
	"category" text NOT NULL,
	"channels" text[] NOT NULL,
	"supported_channels" text[] NOT NULL,
	"timing" text DEFAULT 'immediate' NOT NULL,
	"timing_hours" integer,
	"remind_every_hours" integer,
	"max_reminders" smallint,
	"days_before" integer[],
	"enabled" boolean DEFAULT true NOT NULL,
	"locked" boolean DEFAULT false NOT NULL,
	"company_configurable" boolean DEFAULT false NOT NULL,
	"template_key" text NOT NULL,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "notification_rules_key_ck" CHECK ("notification_rules"."trigger_key" ~ '^[a-z][a-z0-9_]*$'),
	CONSTRAINT "notification_rules_channels_ck" CHECK (cardinality("notification_rules"."channels") >= 1 and "notification_rules"."channels" <@ "notification_rules"."supported_channels"),
	CONSTRAINT "notification_rules_locked_ck" CHECK (not "notification_rules"."locked" or "notification_rules"."enabled"),
	CONSTRAINT "notification_rules_timing_ck" CHECK (("notification_rules"."timing" <> 'before_due' or "notification_rules"."timing_hours" between 1 and 48) and ("notification_rules"."timing" <> 'reminder_until_done' or ("notification_rules"."remind_every_hours" between 1 and 72 and "notification_rules"."max_reminders" between 0 and 5)) and ("notification_rules"."timing" <> 'before_expiry' or cardinality("notification_rules"."days_before") >= 1)),
	CONSTRAINT "notification_rules_audience_enum" CHECK ("notification_rules"."audience" in ('company_staff', 'field_staff', 'customer', 'platform_staff')),
	CONSTRAINT "notification_rules_category_enum" CHECK ("notification_rules"."category" in ('job', 'signature', 'billing', 'support', 'team', 'security', 'system', 'approvals', 'payments', 'delivery', 'companies', 'catalogue', 'templates')),
	CONSTRAINT "notification_rules_timing_enum" CHECK ("notification_rules"."timing" in ('immediate', 'after_professionals_sign', 'before_due', 'reminder_until_done', 'before_expiry'))
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid,
	"user_id" uuid NOT NULL,
	"type" text NOT NULL,
	"category" text DEFAULT 'system' NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"severity" text DEFAULT 'info' NOT NULL,
	"icon" text,
	"reference" text,
	"link" text,
	"entity_type" text,
	"entity_id" uuid,
	"job_id" uuid,
	"requires_action" text DEFAULT 'none' NOT NULL,
	"action_state" text DEFAULT 'none' NOT NULL,
	"action_state_changed_at" timestamp with time zone,
	"audience_permission" text,
	"dedupe_key" text,
	"read_at" timestamp with time zone,
	"resolved_at" timestamp with time zone,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notifications_platform_permission_ck" CHECK ("notifications"."audience_permission" is null or ("notifications"."company_id" is null and "notifications"."audience_permission" like 'platform.%')),
	CONSTRAINT "notifications_category_enum" CHECK ("notifications"."category" in ('job', 'signature', 'billing', 'support', 'team', 'security', 'system', 'approvals', 'payments', 'delivery', 'companies', 'catalogue', 'templates')),
	CONSTRAINT "notifications_severity_enum" CHECK ("notifications"."severity" in ('info', 'success', 'warning', 'critical', 'neutral')),
	CONSTRAINT "notifications_requires_action_enum" CHECK ("notifications"."requires_action" in ('none', 'approval', 'response')),
	CONSTRAINT "notifications_action_state_enum" CHECK ("notifications"."action_state" in ('none', 'review', 'flagged', 'received', 'resend', 'pending', 'resolved', 'open', 'retry', 'active', 'granted', 'declined', 'closed', 'failed', 'refunded', 'outage', 'new', 'ready', 'expiring'))
);
--> statement-breakpoint
CREATE TABLE "outbox_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"topic" text NOT NULL,
	"payload" jsonb NOT NULL,
	"company_id" uuid,
	"dedupe_key" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"max_attempts" integer DEFAULT 8 NOT NULL,
	"available_at" timestamp with time zone DEFAULT now() NOT NULL,
	"locked_at" timestamp with time zone,
	"locked_by" text,
	"last_error" text,
	"last_error_at" timestamp with time zone,
	"correlation_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone,
	"failed_at" timestamp with time zone,
	CONSTRAINT "outbox_events_attempts_ck" CHECK ("outbox_events"."attempts" >= 0 and "outbox_events"."max_attempts" >= 1),
	CONSTRAINT "outbox_events_status_enum" CHECK ("outbox_events"."status" in ('pending', 'processing', 'done', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "pilot_measure_baselines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"measure" text NOT NULL,
	"dimension" text,
	"company_id" uuid,
	"period_start" date NOT NULL,
	"period_end" date NOT NULL,
	"value" numeric(14, 4) NOT NULL,
	"unit" text NOT NULL,
	"sample_size" integer,
	"source" text NOT NULL,
	"note" text,
	"status" text DEFAULT 'proposed' NOT NULL,
	"recorded_by" uuid NOT NULL,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"decision_note" text,
	"superseded_by_id" uuid,
	"superseded_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "pilot_measure_baselines_period_ck" CHECK ("pilot_measure_baselines"."period_end" >= "pilot_measure_baselines"."period_start"),
	CONSTRAINT "pilot_measure_baselines_values_ck" CHECK ("pilot_measure_baselines"."value" >= 0 and ("pilot_measure_baselines"."sample_size" is null or "pilot_measure_baselines"."sample_size" >= 0) and char_length("pilot_measure_baselines"."source") between 3 and 500 and ("pilot_measure_baselines"."note" is null or char_length("pilot_measure_baselines"."note") <= 500) and ("pilot_measure_baselines"."dimension" is null or char_length("pilot_measure_baselines"."dimension") between 1 and 80) and ("pilot_measure_baselines"."decision_note" is null or char_length("pilot_measure_baselines"."decision_note") <= 500)),
	CONSTRAINT "pilot_measure_baselines_second_person_ck" CHECK ("pilot_measure_baselines"."decided_by" is null or "pilot_measure_baselines"."decided_by" <> "pilot_measure_baselines"."recorded_by"),
	CONSTRAINT "pilot_measure_baselines_decision_ck" CHECK (("pilot_measure_baselines"."status" = 'proposed' or ("pilot_measure_baselines"."decided_by" is not null and "pilot_measure_baselines"."decided_at" is not null)) and ("pilot_measure_baselines"."status" <> 'rejected' or "pilot_measure_baselines"."decision_note" is not null) and ("pilot_measure_baselines"."status" <> 'superseded' or "pilot_measure_baselines"."superseded_at" is not null)),
	CONSTRAINT "pilot_measure_baselines_measure_enum" CHECK ("pilot_measure_baselines"."measure" in ('first_pass_approval_rate', 'incomplete_serial_sets_per_job', 'returns_by_reason', 'median_assignment_to_export_hours', 'upload_retries', 'paid_units', 'duplicate_charges')),
	CONSTRAINT "pilot_measure_baselines_unit_enum" CHECK ("pilot_measure_baselines"."unit" in ('percent', 'ratio', 'count', 'per_job', 'hours', 'units')),
	CONSTRAINT "pilot_measure_baselines_status_enum" CHECK ("pilot_measure_baselines"."status" in ('proposed', 'approved', 'rejected', 'superseded'))
);
--> statement-breakpoint
CREATE TABLE "platform_settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"value_type" text NOT NULL,
	"category" text NOT NULL,
	"description" text,
	"unit" text,
	"locked" boolean DEFAULT false NOT NULL,
	"requires_step_up" boolean DEFAULT false NOT NULL,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "platform_settings_key_ck" CHECK ("platform_settings"."key" ~ '^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*)+$'),
	CONSTRAINT "platform_settings_type_ck" CHECK (jsonb_typeof("platform_settings"."value") = 'null' or case "platform_settings"."value_type"
        when 'string' then jsonb_typeof("platform_settings"."value") = 'string'
        when 'integer' then jsonb_typeof("platform_settings"."value") = 'number' and "platform_settings"."value"::text ~ '^-?[0-9]+$'
        when 'number' then jsonb_typeof("platform_settings"."value") = 'number'
        when 'boolean' then jsonb_typeof("platform_settings"."value") = 'boolean'
        when 'string_array' then jsonb_typeof("platform_settings"."value") = 'array'
        when 'integer_array' then jsonb_typeof("platform_settings"."value") = 'array'
        else jsonb_typeof("platform_settings"."value") = 'object' end),
	CONSTRAINT "platform_settings_value_type_enum" CHECK ("platform_settings"."value_type" in ('string', 'integer', 'number', 'boolean', 'string_array', 'integer_array', 'object')),
	CONSTRAINT "platform_settings_category_enum" CHECK ("platform_settings"."category" in ('localisation', 'security', 'support', 'companies', 'catalogue', 'templates', 'stc_rules', 'billing', 'field', 'signing', 'documents', 'notifications', 'communications', 'reports', 'integrations', 'retention', 'team', 'jobs', 'evidence', 'governance'))
);
--> statement-breakpoint
CREATE TABLE "quarantined_files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"source_type" text NOT NULL,
	"source_id" uuid NOT NULL,
	"job_id" uuid,
	"file_name" text NOT NULL,
	"byte_size" bigint NOT NULL,
	"sha256" text NOT NULL,
	"original_key" text NOT NULL,
	"quarantine_key" text NOT NULL,
	"scan_id" uuid NOT NULL,
	"signature_name" text,
	"status" text DEFAULT 'quarantined' NOT NULL,
	"quarantined_at" timestamp with time zone DEFAULT now() NOT NULL,
	"release_scan_id" uuid,
	"resolved_by" uuid,
	"resolved_at" timestamp with time zone,
	"resolution_note" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "quarantined_files_hash_ck" CHECK ("quarantined_files"."sha256" ~ '^[0-9a-f]{64}$' and "quarantined_files"."byte_size" > 0 and "quarantined_files"."original_key" <> "quarantined_files"."quarantine_key"),
	CONSTRAINT "quarantined_files_resolution_ck" CHECK (("quarantined_files"."status" = 'quarantined') = ("quarantined_files"."resolved_at" is null) and ("quarantined_files"."status" <> 'released' or "quarantined_files"."release_scan_id" is not null) and ("quarantined_files"."status" <> 'deleted' or ("quarantined_files"."resolved_by" is not null and char_length(btrim("quarantined_files"."resolution_note")) >= 3))),
	CONSTRAINT "quarantined_files_source_type_enum" CHECK ("quarantined_files"."source_type" in ('job_document', 'credential_upload')),
	CONSTRAINT "quarantined_files_status_enum" CHECK ("quarantined_files"."status" in ('quarantined', 'released', 'deleted'))
);
--> statement-breakpoint
CREATE TABLE "reference_counters" (
	"name" text PRIMARY KEY NOT NULL,
	"prefix" text NOT NULL,
	"next_value" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reference_counters_value_ck" CHECK ("reference_counters"."next_value" >= 1)
);
--> statement-breakpoint
CREATE TABLE "release_readiness_decisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"item_id" uuid NOT NULL,
	"submission_no" integer NOT NULL,
	"decision" text NOT NULL,
	"requested_by" uuid NOT NULL,
	"decided_by" uuid NOT NULL,
	"approver_name" text NOT NULL,
	"approver_role" text NOT NULL,
	"evidence_reference" text,
	"comment" text,
	"decided_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "release_readiness_decisions_second_person_ck" CHECK ("release_readiness_decisions"."decided_by" <> "release_readiness_decisions"."requested_by"),
	CONSTRAINT "release_readiness_decisions_round_ck" CHECK ("release_readiness_decisions"."submission_no" >= 1),
	CONSTRAINT "release_readiness_decisions_content_ck" CHECK (char_length("release_readiness_decisions"."approver_name") between 2 and 120
        and ("release_readiness_decisions"."decision" = 'review_again' or ("release_readiness_decisions"."evidence_reference" is not null and char_length("release_readiness_decisions"."evidence_reference") between 3 and 500))
        and ("release_readiness_decisions"."decision" = 'approved' or "release_readiness_decisions"."comment" is not null)
        and ("release_readiness_decisions"."comment" is null or char_length("release_readiness_decisions"."comment") <= 2000)),
	CONSTRAINT "release_readiness_decisions_decision_enum" CHECK ("release_readiness_decisions"."decision" in ('approved', 'approved_with_changes', 'review_again')),
	CONSTRAINT "release_readiness_decisions_approver_role_enum" CHECK ("release_readiness_decisions"."approver_role" in ('business_owner', 'business_lead', 'compliance_adviser', 'compliance_lead', 'finance', 'operations', 'scheme_specialist', 'privacy_it'))
);
--> statement-breakpoint
CREATE TABLE "release_readiness_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reference" text NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"gate" text,
	"subject_type" text,
	"subject_id" uuid,
	"subject_key" text,
	"subject_label" text,
	"document_reference" text,
	"required_approver_role" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"submission_no" integer DEFAULT 0 NOT NULL,
	"created_by" uuid NOT NULL,
	"requested_by" uuid,
	"requested_at" timestamp with time zone,
	"approval_decision_id" uuid,
	"approved_at" timestamp with time zone,
	"withdrawn_by" uuid,
	"withdrawn_at" timestamp with time zone,
	"revoked_by" uuid,
	"revoked_at" timestamp with time zone,
	"revoked_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "release_readiness_items_reference_ck" CHECK ("release_readiness_items"."reference" ~ '^[A-Z]{2,5}-[0-9]{1,8}$'),
	CONSTRAINT "release_readiness_items_text_ck" CHECK (char_length("release_readiness_items"."title") between 3 and 160 and ("release_readiness_items"."description" is null or char_length("release_readiness_items"."description") <= 2000) and ("release_readiness_items"."document_reference" is null or char_length("release_readiness_items"."document_reference") <= 300) and ("release_readiness_items"."subject_label" is null or char_length("release_readiness_items"."subject_label") <= 120)),
	CONSTRAINT "release_readiness_items_subject_ck" CHECK (("release_readiness_items"."subject_id" is null and "release_readiness_items"."subject_key" is null) or "release_readiness_items"."subject_type" is not null),
	CONSTRAINT "release_readiness_items_state_ck" CHECK ("release_readiness_items"."submission_no" >= 0
        and ("release_readiness_items"."status" = 'draft' or "release_readiness_items"."status" = 'withdrawn' or ("release_readiness_items"."submission_no" >= 1 and "release_readiness_items"."requested_by" is not null and "release_readiness_items"."requested_at" is not null))
        and ("release_readiness_items"."status" <> 'approved' or ("release_readiness_items"."approval_decision_id" is not null and "release_readiness_items"."approved_at" is not null))
        and ("release_readiness_items"."status" <> 'withdrawn' or ("release_readiness_items"."withdrawn_at" is not null and "release_readiness_items"."withdrawn_by" is not null))
        and ("release_readiness_items"."status" <> 'revoked' or ("release_readiness_items"."revoked_at" is not null and "release_readiness_items"."revoked_by" is not null and "release_readiness_items"."revoked_reason" is not null and "release_readiness_items"."approved_at" is not null))),
	CONSTRAINT "release_readiness_items_kind_enum" CHECK ("release_readiness_items"."kind" in ('checklist_version', 'task_matrix', 'stc_rule_version', 'calculation_tests', 'terms_of_use', 'evidence_pack', 'billing_trigger', 'pricing_table', 'tax_policy', 'invoice_issuer', 'minimum_charge', 'refund_policy', 'credit_policy', 'payment_gateway', 'sandbox_reconciliation', 'location_tolerances', 'battery_evidence', 'exception_list', 'work_classification', 'product_data_licence', 'pilot_baseline', 'service_area', 'client_signoff', 'other')),
	CONSTRAINT "release_readiness_items_gate_enum" CHECK ("release_readiness_items"."gate" in ('live_use', 'live_payments', 'first_company_activation', 'rule_publication', 'template_publication', 'terms_publication', 'tax_policy', 'billing_trigger_alternatives', 'service_area_blocking', 'real_product_selection')),
	CONSTRAINT "release_readiness_items_required_approver_role_enum" CHECK ("release_readiness_items"."required_approver_role" in ('business_owner', 'business_lead', 'compliance_adviser', 'compliance_lead', 'finance', 'operations', 'scheme_specialist', 'privacy_it')),
	CONSTRAINT "release_readiness_items_status_enum" CHECK ("release_readiness_items"."status" in ('draft', 'pending_approval', 'approved', 'returned', 'withdrawn', 'revoked'))
);
--> statement-breakpoint
CREATE TABLE "reminder_dispatches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"trigger_key" text NOT NULL,
	"subject_type" text NOT NULL,
	"subject_id" uuid NOT NULL,
	"job_id" uuid,
	"recipient_user_id" uuid,
	"occurrence" text NOT NULL,
	"sequence_no" integer DEFAULT 1 NOT NULL,
	"sent_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reminder_dispatches_sequence_ck" CHECK ("reminder_dispatches"."sequence_no" >= 1 and char_length("reminder_dispatches"."occurrence") between 1 and 200 and "reminder_dispatches"."subject_type" ~ '^[a-z][a-z_]*$')
);
--> statement-breakpoint
CREATE TABLE "terms_acceptances" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"terms_document_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"company_id" uuid,
	"membership_id" uuid,
	"device_id" uuid,
	"surface" text NOT NULL,
	"body_sha256" text NOT NULL,
	"client_recorded_at" timestamp with time zone,
	"client_request_id" text,
	"ip" text,
	"user_agent" text,
	"accepted_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "terms_acceptances_hash_ck" CHECK ("terms_acceptances"."body_sha256" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "terms_acceptances_context_ck" CHECK (("terms_acceptances"."surface" = 'platform' and "terms_acceptances"."company_id" is null and "terms_acceptances"."membership_id" is null) or ("terms_acceptances"."surface" <> 'platform' and "terms_acceptances"."company_id" is not null and "terms_acceptances"."membership_id" is not null)),
	CONSTRAINT "terms_acceptances_surface_enum" CHECK ("terms_acceptances"."surface" in ('platform', 'company', 'field'))
);
--> statement-breakpoint
CREATE TABLE "terms_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text DEFAULT 'terms_of_use' NOT NULL,
	"audience" text DEFAULT 'all' NOT NULL,
	"version_no" integer NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"body_sha256" text,
	"change_note" text,
	"based_on_version_id" uuid,
	"requires_reacceptance" boolean DEFAULT true NOT NULL,
	"effective_from" timestamp with time zone,
	"created_by" uuid NOT NULL,
	"published_by" uuid,
	"published_at" timestamp with time zone,
	"superseded_at" timestamp with time zone,
	"retired_by" uuid,
	"retired_at" timestamp with time zone,
	"retired_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "terms_documents_text_ck" CHECK ("terms_documents"."version_no" >= 1 and char_length("terms_documents"."title") between 2 and 160 and char_length("terms_documents"."body") between 1 and 100000 and ("terms_documents"."change_note" is null or char_length("terms_documents"."change_note") <= 500)),
	CONSTRAINT "terms_documents_hash_ck" CHECK ("terms_documents"."body_sha256" is null or "terms_documents"."body_sha256" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "terms_documents_published_ck" CHECK ("terms_documents"."status" = 'draft' or ("terms_documents"."status" = 'retired' and "terms_documents"."published_at" is null) or ("terms_documents"."published_at" is not null and "terms_documents"."published_by" is not null and "terms_documents"."body_sha256" is not null and "terms_documents"."change_note" is not null and "terms_documents"."effective_from" is not null)),
	CONSTRAINT "terms_documents_superseded_ck" CHECK ("terms_documents"."status" <> 'superseded' or "terms_documents"."superseded_at" is not null),
	CONSTRAINT "terms_documents_retired_ck" CHECK ("terms_documents"."status" <> 'retired' or ("terms_documents"."retired_at" is not null and "terms_documents"."retired_reason" is not null)),
	CONSTRAINT "terms_documents_customer_audience_ck" CHECK ("terms_documents"."audience" <> 'customers' or "terms_documents"."kind" = 'privacy_notice'),
	CONSTRAINT "terms_documents_kind_enum" CHECK ("terms_documents"."kind" in ('terms_of_use', 'privacy_notice')),
	CONSTRAINT "terms_documents_audience_enum" CHECK ("terms_documents"."audience" in ('all', 'platform_staff', 'company_users', 'field_users', 'customers')),
	CONSTRAINT "terms_documents_status_enum" CHECK ("terms_documents"."status" in ('draft', 'published', 'superseded', 'retired'))
);
--> statement-breakpoint
CREATE TABLE "lawful_access_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"reference" text NOT NULL,
	"customer_id" uuid,
	"job_id" uuid,
	"recipient_organisation" text NOT NULL,
	"stated_authority" text NOT NULL,
	"categories" text[] NOT NULL,
	"purpose" text NOT NULL,
	"disclosed_on" date NOT NULL,
	"recorded_by" uuid NOT NULL,
	"authorised_by" uuid NOT NULL,
	"corrects_entry_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lawful_access_log_subject_ck" CHECK (num_nonnulls("lawful_access_log"."customer_id", "lawful_access_log"."job_id") >= 1),
	CONSTRAINT "lawful_access_log_people_ck" CHECK ("lawful_access_log"."authorised_by" <> "lawful_access_log"."recorded_by"),
	CONSTRAINT "lawful_access_log_categories_ck" CHECK (cardinality("lawful_access_log"."categories") >= 1),
	CONSTRAINT "lawful_access_log_text_ck" CHECK (char_length(btrim("lawful_access_log"."recipient_organisation")) between 2 and 200 and char_length(btrim("lawful_access_log"."stated_authority")) between 2 and 300 and char_length(btrim("lawful_access_log"."purpose")) between 3 and 1000)
);
--> statement-breakpoint
CREATE TABLE "legal_holds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"reference" text NOT NULL,
	"customer_id" uuid,
	"job_id" uuid,
	"reason" text NOT NULL,
	"external_reference" text,
	"placed_by" uuid NOT NULL,
	"placed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"released_by" uuid,
	"released_at" timestamp with time zone,
	"release_reason" text,
	"row_version" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "legal_holds_subject_ck" CHECK (num_nonnulls("legal_holds"."customer_id", "legal_holds"."job_id") = 1),
	CONSTRAINT "legal_holds_reason_ck" CHECK (char_length(btrim("legal_holds"."reason")) between 3 and 1000 and ("legal_holds"."external_reference" is null or char_length("legal_holds"."external_reference") <= 120)),
	CONSTRAINT "legal_holds_release_ck" CHECK (("legal_holds"."released_at" is null) = ("legal_holds"."released_by" is null) and ("legal_holds"."released_at" is null or char_length(btrim("legal_holds"."release_reason")) between 3 and 1000))
);
--> statement-breakpoint
CREATE TABLE "privacy_request_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"request_id" uuid NOT NULL,
	"type" text NOT NULL,
	"actor_user_id" uuid,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "privacy_request_events_note_ck" CHECK ("privacy_request_events"."note" is null or char_length("privacy_request_events"."note") <= 1000),
	CONSTRAINT "privacy_request_events_type_enum" CHECK ("privacy_request_events"."type" in ('recorded', 'identity_verified', 'submitted', 'approved', 'rejected', 'withdrawn', 'completed', 'package_created', 'package_downloaded', 'package_expired', 'blocked_by_hold'))
);
--> statement-breakpoint
CREATE TABLE "privacy_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"reference" text NOT NULL,
	"kind" text NOT NULL,
	"source" text DEFAULT 'customer' NOT NULL,
	"customer_id" uuid NOT NULL,
	"status" text DEFAULT 'received' NOT NULL,
	"received_at" timestamp with time zone NOT NULL,
	"received_channel" text NOT NULL,
	"due_at" timestamp with time zone,
	"details" text,
	"correction" jsonb,
	"identity_check" text,
	"identity_verified_at" timestamp with time zone,
	"identity_verified_by" uuid,
	"recorded_by" uuid,
	"submitted_at" timestamp with time zone,
	"submitted_by" uuid,
	"approved_by" uuid,
	"approved_at" timestamp with time zone,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"decision_note" text,
	"completed_at" timestamp with time zone,
	"completed_by" uuid,
	"outcome" jsonb,
	"package_storage_key" text,
	"package_sha256" text,
	"package_byte_size" bigint,
	"package_expires_at" timestamp with time zone,
	"package_download_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "privacy_requests_source_ck" CHECK (("privacy_requests"."source" = 'retention') = ("privacy_requests"."recorded_by" is null)),
	CONSTRAINT "privacy_requests_correction_ck" CHECK (("privacy_requests"."kind" = 'correction') = ("privacy_requests"."correction" is not null) and ("privacy_requests"."correction" is null or jsonb_typeof("privacy_requests"."correction") = 'object')),
	CONSTRAINT "privacy_requests_identity_ck" CHECK (("privacy_requests"."identity_verified_at" is null) = ("privacy_requests"."identity_verified_by" is null) and ("privacy_requests"."identity_verified_at" is null or char_length(btrim("privacy_requests"."identity_check")) between 3 and 500)),
	CONSTRAINT "privacy_requests_submitted_ck" CHECK ("privacy_requests"."status" in ('received', 'withdrawn') or "privacy_requests"."source" = 'retention' or ("privacy_requests"."submitted_at" is not null and "privacy_requests"."submitted_by" is not null and "privacy_requests"."identity_verified_at" is not null)),
	CONSTRAINT "privacy_requests_approved_ck" CHECK (("privacy_requests"."approved_at" is null) = ("privacy_requests"."approved_by" is null) and ("privacy_requests"."status" not in ('approved', 'completed') or "privacy_requests"."approved_by" is not null) and ("privacy_requests"."approved_by" is null or ("privacy_requests"."approved_by" is distinct from "privacy_requests"."recorded_by" and "privacy_requests"."approved_by" is distinct from "privacy_requests"."submitted_by"))),
	CONSTRAINT "privacy_requests_rejected_ck" CHECK ("privacy_requests"."status" not in ('rejected', 'withdrawn') or ("privacy_requests"."decided_by" is not null and "privacy_requests"."decided_at" is not null and char_length(btrim("privacy_requests"."decision_note")) >= 3)),
	CONSTRAINT "privacy_requests_completed_ck" CHECK (("privacy_requests"."status" = 'completed') = ("privacy_requests"."completed_at" is not null) and ("privacy_requests"."status" <> 'completed' or "privacy_requests"."outcome" is not null)),
	CONSTRAINT "privacy_requests_package_ck" CHECK (("privacy_requests"."package_storage_key" is null or ("privacy_requests"."kind" = 'access' and "privacy_requests"."package_sha256" is not null and "privacy_requests"."package_expires_at" is not null)) and ("privacy_requests"."package_sha256" is null or "privacy_requests"."package_sha256" ~ '^[0-9a-f]{64}$') and ("privacy_requests"."package_byte_size" is null or "privacy_requests"."package_byte_size" > 0) and "privacy_requests"."package_download_count" >= 0),
	CONSTRAINT "privacy_requests_text_ck" CHECK (("privacy_requests"."details" is null or char_length("privacy_requests"."details") <= 2000) and ("privacy_requests"."decision_note" is null or char_length("privacy_requests"."decision_note") <= 1000)),
	CONSTRAINT "privacy_requests_kind_enum" CHECK ("privacy_requests"."kind" in ('access', 'correction', 'deletion', 'deidentification')),
	CONSTRAINT "privacy_requests_source_enum" CHECK ("privacy_requests"."source" in ('customer', 'representative', 'retention')),
	CONSTRAINT "privacy_requests_status_enum" CHECK ("privacy_requests"."status" in ('received', 'awaiting_approval', 'approved', 'completed', 'rejected', 'withdrawn')),
	CONSTRAINT "privacy_requests_received_channel_enum" CHECK ("privacy_requests"."received_channel" in ('email', 'phone', 'post', 'in_person', 'system'))
);
--> statement-breakpoint
CREATE TABLE "idempotency_keys" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"scope" text NOT NULL,
	"key" text NOT NULL,
	"company_id" uuid,
	"user_id" uuid,
	"signing_token_id" uuid,
	"method" text NOT NULL,
	"path" text NOT NULL,
	"request_hash" text NOT NULL,
	"status" text DEFAULT 'in_progress' NOT NULL,
	"response_status" integer,
	"response_body" jsonb,
	"locked_until" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "idempotency_keys_hash_ck" CHECK ("idempotency_keys"."request_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "idempotency_keys_key_ck" CHECK (char_length("idempotency_keys"."key") between 1 and 255),
	CONSTRAINT "idempotency_keys_completed_ck" CHECK (("idempotency_keys"."status" = 'completed') = ("idempotency_keys"."completed_at" is not null) and ("idempotency_keys"."status" <> 'completed' or "idempotency_keys"."response_status" between 100 and 599)),
	CONSTRAINT "idempotency_keys_principal_ck" CHECK ("idempotency_keys"."user_id" is not null or "idempotency_keys"."signing_token_id" is not null),
	CONSTRAINT "idempotency_keys_status_enum" CHECK ("idempotency_keys"."status" in ('in_progress', 'completed'))
);
--> statement-breakpoint
ALTER TABLE "auth_throttles" ADD CONSTRAINT "auth_throttles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_tokens" ADD CONSTRAINT "auth_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_tokens" ADD CONSTRAINT "auth_tokens_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_tokens" ADD CONSTRAINT "auth_tokens_membership_id_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."memberships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_tokens" ADD CONSTRAINT "auth_tokens_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_tokens" ADD CONSTRAINT "auth_tokens_accepted_device_id_devices_id_fk" FOREIGN KEY ("accepted_device_id") REFERENCES "public"."devices"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "companies" ADD CONSTRAINT "companies_primary_admin_user_id_users_id_fk" FOREIGN KEY ("primary_admin_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "companies" ADD CONSTRAINT "companies_recovery_contact_user_id_users_id_fk" FOREIGN KEY ("recovery_contact_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "company_partners" ADD CONSTRAINT "company_partners_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "company_status_history" ADD CONSTRAINT "company_status_history_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consent_records" ADD CONSTRAINT "consent_records_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consent_records" ADD CONSTRAINT "consent_records_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consent_records" ADD CONSTRAINT "consent_records_membership_id_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."memberships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consent_records" ADD CONSTRAINT "consent_records_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credentials" ADD CONSTRAINT "credentials_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credentials" ADD CONSTRAINT "credentials_membership_id_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."memberships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credentials" ADD CONSTRAINT "credentials_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credentials" ADD CONSTRAINT "credentials_superseded_by_id_credentials_id_fk" FOREIGN KEY ("superseded_by_id") REFERENCES "public"."credentials"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_membership_id_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."memberships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership_roles" ADD CONSTRAINT "membership_roles_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership_roles" ADD CONSTRAINT "membership_roles_membership_id_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."memberships"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership_roles" ADD CONSTRAINT "membership_roles_role_id_roles_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."roles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mfa_enrolments" ADD CONSTRAINT "mfa_enrolments_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mfa_enrolments" ADD CONSTRAINT "mfa_enrolments_auth_token_id_auth_tokens_id_fk" FOREIGN KEY ("auth_token_id") REFERENCES "public"."auth_tokens"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mfa_recovery_codes" ADD CONSTRAINT "mfa_recovery_codes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mfa_recovery_codes" ADD CONSTRAINT "mfa_recovery_codes_enrolment_id_mfa_enrolments_id_fk" FOREIGN KEY ("enrolment_id") REFERENCES "public"."mfa_enrolments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_memberships" ADD CONSTRAINT "platform_memberships_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_memberships" ADD CONSTRAINT "platform_memberships_role_id_roles_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."roles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_role_id_roles_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."roles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "roles" ADD CONSTRAINT "roles_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_refresh_rotations" ADD CONSTRAINT "session_refresh_rotations_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_membership_id_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."memberships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "support_access_events" ADD CONSTRAINT "support_access_events_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "support_access_events" ADD CONSTRAINT "support_access_events_support_grant_id_support_grants_id_fk" FOREIGN KEY ("support_grant_id") REFERENCES "public"."support_grants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "support_access_events" ADD CONSTRAINT "support_access_events_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "support_grants" ADD CONSTRAINT "support_grants_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "support_grants" ADD CONSTRAINT "support_grants_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_events" ADD CONSTRAINT "billing_events_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_events" ADD CONSTRAINT "billing_events_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_events" ADD CONSTRAINT "billing_events_previous_event_id_billing_events_id_fk" FOREIGN KEY ("previous_event_id") REFERENCES "public"."billing_events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_events" ADD CONSTRAINT "billing_events_current_quote_id_fee_quotes_id_fk" FOREIGN KEY ("current_quote_id") REFERENCES "public"."fee_quotes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_events" ADD CONSTRAINT "billing_events_plan_version_id_plan_versions_id_fk" FOREIGN KEY ("plan_version_id") REFERENCES "public"."plan_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_events" ADD CONSTRAINT "billing_events_paid_payment_id_payments_id_fk" FOREIGN KEY ("paid_payment_id") REFERENCES "public"."payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "company_credit_balances" ADD CONSTRAINT "company_credit_balances_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "company_subscriptions" ADD CONSTRAINT "company_subscriptions_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "company_subscriptions" ADD CONSTRAINT "company_subscriptions_plan_id_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."plans"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "company_subscriptions" ADD CONSTRAINT "company_subscriptions_plan_version_id_plan_versions_id_fk" FOREIGN KEY ("plan_version_id") REFERENCES "public"."plan_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "company_subscriptions" ADD CONSTRAINT "company_subscriptions_previous_subscription_id_company_subscriptions_id_fk" FOREIGN KEY ("previous_subscription_id") REFERENCES "public"."company_subscriptions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_adjustments" ADD CONSTRAINT "credit_adjustments_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_adjustments" ADD CONSTRAINT "credit_adjustments_related_job_id_jobs_id_fk" FOREIGN KEY ("related_job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_adjustments" ADD CONSTRAINT "credit_adjustments_related_payment_id_payments_id_fk" FOREIGN KEY ("related_payment_id") REFERENCES "public"."payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_adjustments" ADD CONSTRAINT "credit_adjustments_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_adjustments" ADD CONSTRAINT "credit_adjustments_second_reviewer_id_users_id_fk" FOREIGN KEY ("second_reviewer_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_adjustments" ADD CONSTRAINT "credit_adjustments_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_adjustments" ADD CONSTRAINT "credit_adjustments_ledger_entry_id_credit_ledger_entries_id_fk" FOREIGN KEY ("ledger_entry_id") REFERENCES "public"."credit_ledger_entries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_ledger_entries" ADD CONSTRAINT "credit_ledger_entries_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_ledger_entries" ADD CONSTRAINT "credit_ledger_entries_plan_version_id_plan_versions_id_fk" FOREIGN KEY ("plan_version_id") REFERENCES "public"."plan_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_ledger_entries" ADD CONSTRAINT "credit_ledger_entries_subscription_id_company_subscriptions_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "public"."company_subscriptions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_ledger_entries" ADD CONSTRAINT "credit_ledger_entries_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_ledger_entries" ADD CONSTRAINT "credit_ledger_entries_billing_event_id_billing_events_id_fk" FOREIGN KEY ("billing_event_id") REFERENCES "public"."billing_events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_ledger_entries" ADD CONSTRAINT "credit_ledger_entries_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_ledger_entries" ADD CONSTRAINT "credit_ledger_entries_reservation_id_credit_reservations_id_fk" FOREIGN KEY ("reservation_id") REFERENCES "public"."credit_reservations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_ledger_entries" ADD CONSTRAINT "credit_ledger_entries_adjustment_id_credit_adjustments_id_fk" FOREIGN KEY ("adjustment_id") REFERENCES "public"."credit_adjustments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_ledger_entries" ADD CONSTRAINT "credit_ledger_entries_credit_purchase_id_credit_purchases_id_fk" FOREIGN KEY ("credit_purchase_id") REFERENCES "public"."credit_purchases"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_ledger_entries" ADD CONSTRAINT "credit_ledger_entries_refund_id_refunds_id_fk" FOREIGN KEY ("refund_id") REFERENCES "public"."refunds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_ledger_entries" ADD CONSTRAINT "credit_ledger_entries_reverses_entry_id_credit_ledger_entries_id_fk" FOREIGN KEY ("reverses_entry_id") REFERENCES "public"."credit_ledger_entries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_purchases" ADD CONSTRAINT "credit_purchases_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_purchases" ADD CONSTRAINT "credit_purchases_plan_version_id_plan_versions_id_fk" FOREIGN KEY ("plan_version_id") REFERENCES "public"."plan_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_purchases" ADD CONSTRAINT "credit_purchases_subscription_id_company_subscriptions_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "public"."company_subscriptions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_reservations" ADD CONSTRAINT "credit_reservations_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_reservations" ADD CONSTRAINT "credit_reservations_billing_event_id_billing_events_id_fk" FOREIGN KEY ("billing_event_id") REFERENCES "public"."billing_events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_reservations" ADD CONSTRAINT "credit_reservations_quote_id_fee_quotes_id_fk" FOREIGN KEY ("quote_id") REFERENCES "public"."fee_quotes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_reservations" ADD CONSTRAINT "credit_reservations_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_quotes" ADD CONSTRAINT "fee_quotes_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_quotes" ADD CONSTRAINT "fee_quotes_billing_event_id_billing_events_id_fk" FOREIGN KEY ("billing_event_id") REFERENCES "public"."billing_events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_quotes" ADD CONSTRAINT "fee_quotes_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_quotes" ADD CONSTRAINT "fee_quotes_estimate_id_stc_estimates_id_fk" FOREIGN KEY ("estimate_id") REFERENCES "public"."stc_estimates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_quotes" ADD CONSTRAINT "fee_quotes_pv_rule_version_id_stc_rule_versions_id_fk" FOREIGN KEY ("pv_rule_version_id") REFERENCES "public"."stc_rule_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_quotes" ADD CONSTRAINT "fee_quotes_battery_rule_version_id_stc_rule_versions_id_fk" FOREIGN KEY ("battery_rule_version_id") REFERENCES "public"."stc_rule_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_quotes" ADD CONSTRAINT "fee_quotes_plan_version_id_plan_versions_id_fk" FOREIGN KEY ("plan_version_id") REFERENCES "public"."plan_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_quotes" ADD CONSTRAINT "fee_quotes_subscription_id_company_subscriptions_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "public"."company_subscriptions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_lines" ADD CONSTRAINT "invoice_lines_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_lines" ADD CONSTRAINT "invoice_lines_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_billing_event_id_billing_events_id_fk" FOREIGN KEY ("billing_event_id") REFERENCES "public"."billing_events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_credit_purchase_id_credit_purchases_id_fk" FOREIGN KEY ("credit_purchase_id") REFERENCES "public"."credit_purchases"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_subscription_id_company_subscriptions_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "public"."company_subscriptions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_refund_id_refunds_id_fk" FOREIGN KEY ("refund_id") REFERENCES "public"."refunds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_original_invoice_id_invoices_id_fk" FOREIGN KEY ("original_invoice_id") REFERENCES "public"."invoices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_webhook_events" ADD CONSTRAINT "payment_webhook_events_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_webhook_events" ADD CONSTRAINT "payment_webhook_events_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_webhook_events" ADD CONSTRAINT "payment_webhook_events_refund_id_refunds_id_fk" FOREIGN KEY ("refund_id") REFERENCES "public"."refunds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_billing_event_id_billing_events_id_fk" FOREIGN KEY ("billing_event_id") REFERENCES "public"."billing_events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_quote_id_fee_quotes_id_fk" FOREIGN KEY ("quote_id") REFERENCES "public"."fee_quotes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_credit_purchase_id_credit_purchases_id_fk" FOREIGN KEY ("credit_purchase_id") REFERENCES "public"."credit_purchases"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_plan_version_id_plan_versions_id_fk" FOREIGN KEY ("plan_version_id") REFERENCES "public"."plan_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plan_versions" ADD CONSTRAINT "plan_versions_plan_id_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."plans"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plan_versions" ADD CONSTRAINT "plan_versions_based_on_version_id_plan_versions_id_fk" FOREIGN KEY ("based_on_version_id") REFERENCES "public"."plan_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reconciliation_items" ADD CONSTRAINT "reconciliation_items_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reconciliation_items" ADD CONSTRAINT "reconciliation_items_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reconciliation_items" ADD CONSTRAINT "reconciliation_items_refund_id_refunds_id_fk" FOREIGN KEY ("refund_id") REFERENCES "public"."refunds"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reconciliation_items" ADD CONSTRAINT "reconciliation_items_billing_event_id_billing_events_id_fk" FOREIGN KEY ("billing_event_id") REFERENCES "public"."billing_events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reconciliation_items" ADD CONSTRAINT "reconciliation_items_webhook_event_id_payment_webhook_events_id_fk" FOREIGN KEY ("webhook_event_id") REFERENCES "public"."payment_webhook_events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reconciliation_items" ADD CONSTRAINT "reconciliation_items_run_id_reconciliation_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."reconciliation_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reconciliation_items" ADD CONSTRAINT "reconciliation_items_resolved_by_users_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reconciliation_items" ADD CONSTRAINT "reconciliation_items_second_reviewer_id_users_id_fk" FOREIGN KEY ("second_reviewer_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_approver_id_users_id_fk" FOREIGN KEY ("approver_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalogue_import_changes" ADD CONSTRAINT "catalogue_import_changes_import_id_catalogue_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "public"."catalogue_imports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalogue_import_changes" ADD CONSTRAINT "catalogue_import_changes_row_id_catalogue_import_rows_id_fk" FOREIGN KEY ("row_id") REFERENCES "public"."catalogue_import_rows"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalogue_import_changes" ADD CONSTRAINT "catalogue_import_changes_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalogue_import_rows" ADD CONSTRAINT "catalogue_import_rows_import_id_catalogue_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "public"."catalogue_imports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalogue_import_rows" ADD CONSTRAINT "catalogue_import_rows_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalogue_imports" ADD CONSTRAINT "catalogue_imports_supersedes_import_id_catalogue_imports_id_fk" FOREIGN KEY ("supersedes_import_id") REFERENCES "public"."catalogue_imports"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "declaration_templates" ADD CONSTRAINT "declaration_templates_based_on_version_id_declaration_templates_id_fk" FOREIGN KEY ("based_on_version_id") REFERENCES "public"."declaration_templates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "master_approvals" ADD CONSTRAINT "master_approvals_template_version_id_template_versions_id_fk" FOREIGN KEY ("template_version_id") REFERENCES "public"."template_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "master_approvals" ADD CONSTRAINT "master_approvals_declaration_template_id_declaration_templates_id_fk" FOREIGN KEY ("declaration_template_id") REFERENCES "public"."declaration_templates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "master_approvals" ADD CONSTRAINT "master_approvals_stc_rule_version_id_stc_rule_versions_id_fk" FOREIGN KEY ("stc_rule_version_id") REFERENCES "public"."stc_rule_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "master_approvals" ADD CONSTRAINT "master_approvals_reviewer_id_users_id_fk" FOREIGN KEY ("reviewer_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "model_requests" ADD CONSTRAINT "model_requests_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "model_requests" ADD CONSTRAINT "model_requests_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "model_requests" ADD CONSTRAINT "model_requests_target_product_id_products_id_fk" FOREIGN KEY ("target_product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "model_requests" ADD CONSTRAINT "model_requests_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_data_licences" ADD CONSTRAINT "product_data_licences_recorded_by_users_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_data_licences" ADD CONSTRAINT "product_data_licences_activated_by_users_id_fk" FOREIGN KEY ("activated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_data_licences" ADD CONSTRAINT "product_data_licences_revoked_by_users_id_fk" FOREIGN KEY ("revoked_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_verifications" ADD CONSTRAINT "product_verifications_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_verifications" ADD CONSTRAINT "product_verifications_product_version_id_product_versions_id_fk" FOREIGN KEY ("product_version_id") REFERENCES "public"."product_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_versions" ADD CONSTRAINT "product_versions_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_versions" ADD CONSTRAINT "product_versions_import_id_catalogue_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "public"."catalogue_imports"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_versions" ADD CONSTRAINT "product_versions_import_row_id_catalogue_import_rows_id_fk" FOREIGN KEY ("import_row_id") REFERENCES "public"."catalogue_import_rows"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_current_version_id_product_versions_id_fk" FOREIGN KEY ("current_version_id") REFERENCES "public"."product_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stc_rule_test_cases" ADD CONSTRAINT "stc_rule_test_cases_rule_version_id_stc_rule_versions_id_fk" FOREIGN KEY ("rule_version_id") REFERENCES "public"."stc_rule_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stc_rule_test_cases" ADD CONSTRAINT "stc_rule_test_cases_reference_source_id_stc_reference_sources_id_fk" FOREIGN KEY ("reference_source_id") REFERENCES "public"."stc_reference_sources"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stc_rule_test_cases" ADD CONSTRAINT "stc_rule_test_cases_last_run_id_stc_rule_test_runs_id_fk" FOREIGN KEY ("last_run_id") REFERENCES "public"."stc_rule_test_runs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stc_rule_test_runs" ADD CONSTRAINT "stc_rule_test_runs_rule_version_id_stc_rule_versions_id_fk" FOREIGN KEY ("rule_version_id") REFERENCES "public"."stc_rule_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stc_rule_versions" ADD CONSTRAINT "stc_rule_versions_rule_set_id_stc_rule_sets_id_fk" FOREIGN KEY ("rule_set_id") REFERENCES "public"."stc_rule_sets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stc_rule_versions" ADD CONSTRAINT "stc_rule_versions_closed_by_version_id_stc_rule_versions_id_fk" FOREIGN KEY ("closed_by_version_id") REFERENCES "public"."stc_rule_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stc_rule_versions" ADD CONSTRAINT "stc_rule_versions_reference_source_id_stc_reference_sources_id_fk" FOREIGN KEY ("reference_source_id") REFERENCES "public"."stc_reference_sources"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stc_rule_versions" ADD CONSTRAINT "stc_rule_versions_based_on_version_id_stc_rule_versions_id_fk" FOREIGN KEY ("based_on_version_id") REFERENCES "public"."stc_rule_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_assignment_groups" ADD CONSTRAINT "task_assignment_groups_template_version_id_template_versions_id_fk" FOREIGN KEY ("template_version_id") REFERENCES "public"."template_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_definitions" ADD CONSTRAINT "task_definitions_template_version_id_template_versions_id_fk" FOREIGN KEY ("template_version_id") REFERENCES "public"."template_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_definitions" ADD CONSTRAINT "task_definitions_library_item_fk" FOREIGN KEY ("library_item_id","code") REFERENCES "public"."task_library_items"("id","code") ON DELETE no action ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "task_definitions" ADD CONSTRAINT "task_definitions_assignment_group_fk" FOREIGN KEY ("template_version_id","assignment_group_code") REFERENCES "public"."task_assignment_groups"("template_version_id","code") ON DELETE no action ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "task_dependencies" ADD CONSTRAINT "task_dependencies_definition_id_task_definitions_id_fk" FOREIGN KEY ("definition_id") REFERENCES "public"."task_definitions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_dependencies" ADD CONSTRAINT "task_dependencies_depends_on_id_task_definitions_id_fk" FOREIGN KEY ("depends_on_id") REFERENCES "public"."task_definitions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_dependencies" ADD CONSTRAINT "task_dependencies_definition_version_fk" FOREIGN KEY ("template_version_id","definition_id") REFERENCES "public"."task_definitions"("template_version_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_dependencies" ADD CONSTRAINT "task_dependencies_depends_on_version_fk" FOREIGN KEY ("template_version_id","depends_on_id") REFERENCES "public"."task_definitions"("template_version_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_library_items" ADD CONSTRAINT "task_library_items_first_published_version_id_template_versions_id_fk" FOREIGN KEY ("first_published_version_id") REFERENCES "public"."template_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_templates" ADD CONSTRAINT "task_templates_current_published_version_id_template_versions_id_fk" FOREIGN KEY ("current_published_version_id") REFERENCES "public"."template_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "template_versions" ADD CONSTRAINT "template_versions_template_id_task_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."task_templates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "template_versions" ADD CONSTRAINT "template_versions_based_on_version_id_template_versions_id_fk" FOREIGN KEY ("based_on_version_id") REFERENCES "public"."template_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "template_versions" ADD CONSTRAINT "template_versions_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "template_versions" ADD CONSTRAINT "template_versions_approver_id_users_id_fk" FOREIGN KEY ("approver_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_check_ins" ADD CONSTRAINT "field_check_ins_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_check_ins" ADD CONSTRAINT "field_check_ins_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_check_ins" ADD CONSTRAINT "field_check_ins_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_check_ins" ADD CONSTRAINT "field_check_ins_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_check_ins" ADD CONSTRAINT "field_check_ins_membership_id_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."memberships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_check_ins" ADD CONSTRAINT "field_check_ins_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_check_ins" ADD CONSTRAINT "field_check_ins_site_review_request_id_site_review_requests_id_fk" FOREIGN KEY ("site_review_request_id") REFERENCES "public"."site_review_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_check_ins" ADD CONSTRAINT "field_check_ins_site_pin_fk" FOREIGN KEY ("site_id","site_pin_history_id") REFERENCES "public"."site_pin_history"("site_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_check_ins" ADD CONSTRAINT "field_check_ins_task_fk" FOREIGN KEY ("job_id","job_task_id") REFERENCES "public"."job_tasks"("job_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_check_ins" ADD CONSTRAINT "field_check_ins_visit_fk" FOREIGN KEY ("job_id","visit_id") REFERENCES "public"."job_visits"("job_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_submissions" ADD CONSTRAINT "field_submissions_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_submissions" ADD CONSTRAINT "field_submissions_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_submissions" ADD CONSTRAINT "field_submissions_submitted_by_users_id_fk" FOREIGN KEY ("submitted_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_submissions" ADD CONSTRAINT "field_submissions_submitted_by_membership_id_memberships_id_fk" FOREIGN KEY ("submitted_by_membership_id") REFERENCES "public"."memberships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_submissions" ADD CONSTRAINT "field_submissions_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_submissions" ADD CONSTRAINT "field_submissions_reviewer_membership_id_memberships_id_fk" FOREIGN KEY ("reviewer_membership_id") REFERENCES "public"."memberships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_submissions" ADD CONSTRAINT "field_submissions_superseded_by_id_field_submissions_id_fk" FOREIGN KEY ("superseded_by_id") REFERENCES "public"."field_submissions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_assignment_groups" ADD CONSTRAINT "job_assignment_groups_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_assignment_groups" ADD CONSTRAINT "job_assignment_groups_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_assignment_groups" ADD CONSTRAINT "job_assignment_groups_template_version_id_template_versions_id_fk" FOREIGN KEY ("template_version_id") REFERENCES "public"."template_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_assignment_groups" ADD CONSTRAINT "job_assignment_groups_assignee_membership_id_memberships_id_fk" FOREIGN KEY ("assignee_membership_id") REFERENCES "public"."memberships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_assignment_groups" ADD CONSTRAINT "job_assignment_groups_group_fk" FOREIGN KEY ("template_version_id","group_code") REFERENCES "public"."task_assignment_groups"("template_version_id","code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_duplicate_warnings" ADD CONSTRAINT "job_duplicate_warnings_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_duplicate_warnings" ADD CONSTRAINT "job_duplicate_warnings_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_duplicate_warnings" ADD CONSTRAINT "job_duplicate_warnings_duplicate_job_id_jobs_id_fk" FOREIGN KEY ("duplicate_job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_equipment" ADD CONSTRAINT "job_equipment_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_equipment" ADD CONSTRAINT "job_equipment_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_equipment" ADD CONSTRAINT "job_equipment_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_equipment" ADD CONSTRAINT "job_equipment_product_version_id_product_versions_id_fk" FOREIGN KEY ("product_version_id") REFERENCES "public"."product_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_external_status_events" ADD CONSTRAINT "job_external_status_events_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_external_status_events" ADD CONSTRAINT "job_external_status_events_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_material_changes" ADD CONSTRAINT "job_material_changes_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_material_changes" ADD CONSTRAINT "job_material_changes_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_number_sequences" ADD CONSTRAINT "job_number_sequences_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_package_downloads" ADD CONSTRAINT "job_package_downloads_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_package_downloads" ADD CONSTRAINT "job_package_downloads_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_package_downloads" ADD CONSTRAINT "job_package_downloads_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_package_downloads" ADD CONSTRAINT "job_package_downloads_membership_id_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."memberships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_reassignment_items" ADD CONSTRAINT "job_reassignment_items_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_reassignment_items" ADD CONSTRAINT "job_reassignment_items_reassignment_id_job_reassignments_id_fk" FOREIGN KEY ("reassignment_id") REFERENCES "public"."job_reassignments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_reassignment_items" ADD CONSTRAINT "job_reassignment_items_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_reassignment_items" ADD CONSTRAINT "job_reassignment_items_job_task_id_job_tasks_id_fk" FOREIGN KEY ("job_task_id") REFERENCES "public"."job_tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_reassignment_items" ADD CONSTRAINT "job_reassignment_items_from_membership_id_memberships_id_fk" FOREIGN KEY ("from_membership_id") REFERENCES "public"."memberships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_reassignment_items" ADD CONSTRAINT "job_reassignment_items_to_membership_id_memberships_id_fk" FOREIGN KEY ("to_membership_id") REFERENCES "public"."memberships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_reassignments" ADD CONSTRAINT "job_reassignments_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_reassignments" ADD CONSTRAINT "job_reassignments_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_state_history" ADD CONSTRAINT "job_state_history_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_state_history" ADD CONSTRAINT "job_state_history_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_task_slots" ADD CONSTRAINT "job_task_slots_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_task_slots" ADD CONSTRAINT "job_task_slots_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_task_slots" ADD CONSTRAINT "job_task_slots_subject_membership_id_memberships_id_fk" FOREIGN KEY ("subject_membership_id") REFERENCES "public"."memberships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_task_slots" ADD CONSTRAINT "job_task_slots_task_fk" FOREIGN KEY ("job_id","job_task_id") REFERENCES "public"."job_tasks"("job_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_task_slots" ADD CONSTRAINT "job_task_slots_job_equipment_fk" FOREIGN KEY ("job_id","job_equipment_id") REFERENCES "public"."job_equipment"("job_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_tasks" ADD CONSTRAINT "job_tasks_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_tasks" ADD CONSTRAINT "job_tasks_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_tasks" ADD CONSTRAINT "job_tasks_task_definition_id_task_definitions_id_fk" FOREIGN KEY ("task_definition_id") REFERENCES "public"."task_definitions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_tasks" ADD CONSTRAINT "job_tasks_template_version_id_template_versions_id_fk" FOREIGN KEY ("template_version_id") REFERENCES "public"."template_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_tasks" ADD CONSTRAINT "job_tasks_subject_membership_id_memberships_id_fk" FOREIGN KEY ("subject_membership_id") REFERENCES "public"."memberships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_tasks" ADD CONSTRAINT "job_tasks_assignee_membership_id_memberships_id_fk" FOREIGN KEY ("assignee_membership_id") REFERENCES "public"."memberships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_tasks" ADD CONSTRAINT "job_tasks_definition_version_fk" FOREIGN KEY ("template_version_id","task_definition_id") REFERENCES "public"."task_definitions"("template_version_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_tasks" ADD CONSTRAINT "job_tasks_group_fk" FOREIGN KEY ("template_version_id","assignment_group_code") REFERENCES "public"."task_assignment_groups"("template_version_id","code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_tasks" ADD CONSTRAINT "job_tasks_job_equipment_fk" FOREIGN KEY ("job_id","job_equipment_id") REFERENCES "public"."job_equipment"("job_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_team" ADD CONSTRAINT "job_team_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_team" ADD CONSTRAINT "job_team_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_team" ADD CONSTRAINT "job_team_membership_id_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."memberships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_team" ADD CONSTRAINT "job_team_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_team" ADD CONSTRAINT "job_team_credential_id_credentials_id_fk" FOREIGN KEY ("credential_id") REFERENCES "public"."credentials"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_template_migrations" ADD CONSTRAINT "job_template_migrations_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_template_migrations" ADD CONSTRAINT "job_template_migrations_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_template_migrations" ADD CONSTRAINT "job_template_migrations_from_template_version_id_template_versions_id_fk" FOREIGN KEY ("from_template_version_id") REFERENCES "public"."template_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_template_migrations" ADD CONSTRAINT "job_template_migrations_to_template_version_id_template_versions_id_fk" FOREIGN KEY ("to_template_version_id") REFERENCES "public"."template_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_template_migrations" ADD CONSTRAINT "job_template_migrations_material_change_id_job_material_changes_id_fk" FOREIGN KEY ("material_change_id") REFERENCES "public"."job_material_changes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_visit_members" ADD CONSTRAINT "job_visit_members_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_visit_members" ADD CONSTRAINT "job_visit_members_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_visit_members" ADD CONSTRAINT "job_visit_members_membership_id_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."memberships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_visit_members" ADD CONSTRAINT "job_visit_members_job_team_id_job_team_id_fk" FOREIGN KEY ("job_team_id") REFERENCES "public"."job_team"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_visit_members" ADD CONSTRAINT "job_visit_members_visit_fk" FOREIGN KEY ("job_id","visit_id") REFERENCES "public"."job_visits"("job_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_visits" ADD CONSTRAINT "job_visits_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_visits" ADD CONSTRAINT "job_visits_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_partner_id_company_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."company_partners"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_retailer_id_company_partners_id_fk" FOREIGN KEY ("retailer_id") REFERENCES "public"."company_partners"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_account_manager_membership_id_memberships_id_fk" FOREIGN KEY ("account_manager_membership_id") REFERENCES "public"."memberships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_reviewer_membership_id_memberships_id_fk" FOREIGN KEY ("reviewer_membership_id") REFERENCES "public"."memberships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_deeming_rule_version_id_stc_rule_versions_id_fk" FOREIGN KEY ("deeming_rule_version_id") REFERENCES "public"."stc_rule_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_template_version_id_template_versions_id_fk" FOREIGN KEY ("template_version_id") REFERENCES "public"."template_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_latest_field_submission_id_field_submissions_id_fk" FOREIGN KEY ("latest_field_submission_id") REFERENCES "public"."field_submissions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_customer_site_fk" FOREIGN KEY ("customer_id","site_id") REFERENCES "public"."sites"("customer_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_pin_history" ADD CONSTRAINT "site_pin_history_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_pin_history" ADD CONSTRAINT "site_pin_history_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_pin_history" ADD CONSTRAINT "site_pin_history_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_pin_history" ADD CONSTRAINT "site_pin_history_site_review_request_id_site_review_requests_id_fk" FOREIGN KEY ("site_review_request_id") REFERENCES "public"."site_review_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_pin_history" ADD CONSTRAINT "site_pin_history_changed_by_membership_id_memberships_id_fk" FOREIGN KEY ("changed_by_membership_id") REFERENCES "public"."memberships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_review_requests" ADD CONSTRAINT "site_review_requests_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_review_requests" ADD CONSTRAINT "site_review_requests_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_review_requests" ADD CONSTRAINT "site_review_requests_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_review_requests" ADD CONSTRAINT "site_review_requests_raised_by_users_id_fk" FOREIGN KEY ("raised_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_review_requests" ADD CONSTRAINT "site_review_requests_membership_id_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."memberships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_review_requests" ADD CONSTRAINT "site_review_requests_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_review_requests" ADD CONSTRAINT "site_review_requests_check_in_id_field_check_ins_id_fk" FOREIGN KEY ("check_in_id") REFERENCES "public"."field_check_ins"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_review_requests" ADD CONSTRAINT "site_review_requests_site_pin_fk" FOREIGN KEY ("site_id","site_pin_history_id") REFERENCES "public"."site_pin_history"("site_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sites" ADD CONSTRAINT "sites_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sites" ADD CONSTRAINT "sites_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sites" ADD CONSTRAINT "sites_current_pin_fk" FOREIGN KEY ("id","current_pin_history_id") REFERENCES "public"."site_pin_history"("site_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "capture_events" ADD CONSTRAINT "capture_events_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "capture_events" ADD CONSTRAINT "capture_events_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "capture_events" ADD CONSTRAINT "capture_events_attempt_id_task_attempts_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."task_attempts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "capture_events" ADD CONSTRAINT "capture_events_membership_id_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."memberships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "capture_events" ADD CONSTRAINT "capture_events_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "capture_events" ADD CONSTRAINT "capture_events_job_task_fk" FOREIGN KEY ("job_id","job_task_id") REFERENCES "public"."job_tasks"("job_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "capture_events" ADD CONSTRAINT "capture_events_slot_fk" FOREIGN KEY ("job_task_id","slot_no") REFERENCES "public"."job_task_slots"("job_task_id","slot_no") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_assets" ADD CONSTRAINT "evidence_assets_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_assets" ADD CONSTRAINT "evidence_assets_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_assets" ADD CONSTRAINT "evidence_assets_recovery_grant_id_evidence_recovery_grants_id_fk" FOREIGN KEY ("recovery_grant_id") REFERENCES "public"."evidence_recovery_grants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_assets" ADD CONSTRAINT "evidence_assets_upload_session_id_upload_sessions_id_fk" FOREIGN KEY ("upload_session_id") REFERENCES "public"."upload_sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_assets" ADD CONSTRAINT "evidence_assets_membership_id_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."memberships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_assets" ADD CONSTRAINT "evidence_assets_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_assets" ADD CONSTRAINT "evidence_assets_site_pin_history_id_site_pin_history_id_fk" FOREIGN KEY ("site_pin_history_id") REFERENCES "public"."site_pin_history"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_assets" ADD CONSTRAINT "evidence_assets_captured_template_version_id_template_versions_id_fk" FOREIGN KEY ("captured_template_version_id") REFERENCES "public"."template_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_assets" ADD CONSTRAINT "evidence_assets_site_review_request_id_site_review_requests_id_fk" FOREIGN KEY ("site_review_request_id") REFERENCES "public"."site_review_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_assets" ADD CONSTRAINT "evidence_assets_superseded_by_asset_id_evidence_assets_id_fk" FOREIGN KEY ("superseded_by_asset_id") REFERENCES "public"."evidence_assets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_assets" ADD CONSTRAINT "evidence_assets_job_task_fk" FOREIGN KEY ("job_id","job_task_id") REFERENCES "public"."job_tasks"("job_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_assets" ADD CONSTRAINT "evidence_assets_slot_fk" FOREIGN KEY ("job_task_id","slot_no") REFERENCES "public"."job_task_slots"("job_task_id","slot_no") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_assets" ADD CONSTRAINT "evidence_assets_attempt_task_fk" FOREIGN KEY ("attempt_id","job_task_id") REFERENCES "public"."task_attempts"("id","job_task_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_export_items" ADD CONSTRAINT "evidence_export_items_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_export_items" ADD CONSTRAINT "evidence_export_items_export_id_evidence_exports_id_fk" FOREIGN KEY ("export_id") REFERENCES "public"."evidence_exports"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_export_items" ADD CONSTRAINT "evidence_export_items_asset_id_evidence_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."evidence_assets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_exports" ADD CONSTRAINT "evidence_exports_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_exports" ADD CONSTRAINT "evidence_exports_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_recovery_grants" ADD CONSTRAINT "evidence_recovery_grants_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_recovery_grants" ADD CONSTRAINT "evidence_recovery_grants_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_recovery_grants" ADD CONSTRAINT "evidence_recovery_grants_membership_id_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."memberships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_recovery_grants" ADD CONSTRAINT "evidence_recovery_grants_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_recovery_grants" ADD CONSTRAINT "evidence_recovery_grants_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_recovery_grants" ADD CONSTRAINT "evidence_recovery_grants_granted_by_users_id_fk" FOREIGN KEY ("granted_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_recovery_grants" ADD CONSTRAINT "evidence_recovery_grants_granted_by_membership_id_memberships_id_fk" FOREIGN KEY ("granted_by_membership_id") REFERENCES "public"."memberships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_bulk_decisions" ADD CONSTRAINT "review_bulk_decisions_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_bulk_decisions" ADD CONSTRAINT "review_bulk_decisions_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_decisions" ADD CONSTRAINT "review_decisions_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_decisions" ADD CONSTRAINT "review_decisions_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_decisions" ADD CONSTRAINT "review_decisions_job_task_id_job_tasks_id_fk" FOREIGN KEY ("job_task_id") REFERENCES "public"."job_tasks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_decisions" ADD CONSTRAINT "review_decisions_attempt_id_task_attempts_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."task_attempts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_decisions" ADD CONSTRAINT "review_decisions_asset_id_evidence_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."evidence_assets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_decisions" ADD CONSTRAINT "review_decisions_serial_record_id_serial_records_id_fk" FOREIGN KEY ("serial_record_id") REFERENCES "public"."serial_records"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_decisions" ADD CONSTRAINT "review_decisions_document_id_job_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."job_documents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_decisions" ADD CONSTRAINT "review_decisions_issue_id_review_issues_id_fk" FOREIGN KEY ("issue_id") REFERENCES "public"."review_issues"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_decisions" ADD CONSTRAINT "review_decisions_bulk_decision_id_review_bulk_decisions_id_fk" FOREIGN KEY ("bulk_decision_id") REFERENCES "public"."review_bulk_decisions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_decisions" ADD CONSTRAINT "review_decisions_reviewer_membership_id_memberships_id_fk" FOREIGN KEY ("reviewer_membership_id") REFERENCES "public"."memberships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_issues" ADD CONSTRAINT "review_issues_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_issues" ADD CONSTRAINT "review_issues_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_issues" ADD CONSTRAINT "review_issues_asset_id_evidence_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."evidence_assets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_issues" ADD CONSTRAINT "review_issues_serial_record_id_serial_records_id_fk" FOREIGN KEY ("serial_record_id") REFERENCES "public"."serial_records"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_issues" ADD CONSTRAINT "review_issues_document_id_job_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."job_documents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_issues" ADD CONSTRAINT "review_issues_signature_request_id_signature_requests_id_fk" FOREIGN KEY ("signature_request_id") REFERENCES "public"."signature_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_issues" ADD CONSTRAINT "review_issues_site_review_request_id_site_review_requests_id_fk" FOREIGN KEY ("site_review_request_id") REFERENCES "public"."site_review_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_issues" ADD CONSTRAINT "review_issues_owner_membership_id_memberships_id_fk" FOREIGN KEY ("owner_membership_id") REFERENCES "public"."memberships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_issues" ADD CONSTRAINT "review_issues_reviewer_membership_id_memberships_id_fk" FOREIGN KEY ("reviewer_membership_id") REFERENCES "public"."memberships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_issues" ADD CONSTRAINT "review_issues_raised_by_membership_id_memberships_id_fk" FOREIGN KEY ("raised_by_membership_id") REFERENCES "public"."memberships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_issues" ADD CONSTRAINT "review_issues_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_issues" ADD CONSTRAINT "review_issues_resubmitted_document_id_job_documents_id_fk" FOREIGN KEY ("resubmitted_document_id") REFERENCES "public"."job_documents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_issues" ADD CONSTRAINT "review_issues_escalated_from_issue_id_review_issues_id_fk" FOREIGN KEY ("escalated_from_issue_id") REFERENCES "public"."review_issues"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_issues" ADD CONSTRAINT "review_issues_job_task_fk" FOREIGN KEY ("job_id","job_task_id") REFERENCES "public"."job_tasks"("job_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_issues" ADD CONSTRAINT "review_issues_attempt_task_fk" FOREIGN KEY ("attempt_id","job_task_id") REFERENCES "public"."task_attempts"("id","job_task_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_issues" ADD CONSTRAINT "review_issues_resubmitted_attempt_task_fk" FOREIGN KEY ("resubmitted_attempt_id","job_task_id") REFERENCES "public"."task_attempts"("id","job_task_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_queue_items" ADD CONSTRAINT "review_queue_items_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_queue_items" ADD CONSTRAINT "review_queue_items_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_queue_items" ADD CONSTRAINT "review_queue_items_job_task_id_job_tasks_id_fk" FOREIGN KEY ("job_task_id") REFERENCES "public"."job_tasks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_queue_items" ADD CONSTRAINT "review_queue_items_reviewer_membership_id_memberships_id_fk" FOREIGN KEY ("reviewer_membership_id") REFERENCES "public"."memberships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "serial_records" ADD CONSTRAINT "serial_records_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "serial_records" ADD CONSTRAINT "serial_records_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "serial_records" ADD CONSTRAINT "serial_records_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "serial_records" ADD CONSTRAINT "serial_records_frame_asset_id_evidence_assets_id_fk" FOREIGN KEY ("frame_asset_id") REFERENCES "public"."evidence_assets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "serial_records" ADD CONSTRAINT "serial_records_label_asset_id_evidence_assets_id_fk" FOREIGN KEY ("label_asset_id") REFERENCES "public"."evidence_assets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "serial_records" ADD CONSTRAINT "serial_records_product_version_id_product_versions_id_fk" FOREIGN KEY ("product_version_id") REFERENCES "public"."product_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "serial_records" ADD CONSTRAINT "serial_records_membership_id_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."memberships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "serial_records" ADD CONSTRAINT "serial_records_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "serial_records" ADD CONSTRAINT "serial_records_superseded_by_id_serial_records_id_fk" FOREIGN KEY ("superseded_by_id") REFERENCES "public"."serial_records"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "serial_records" ADD CONSTRAINT "serial_records_duplicate_of_fk" FOREIGN KEY ("company_id","duplicate_of_id") REFERENCES "public"."serial_records"("company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "serial_records" ADD CONSTRAINT "serial_records_attempt_task_fk" FOREIGN KEY ("attempt_id","job_task_id") REFERENCES "public"."task_attempts"("id","job_task_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "serial_records" ADD CONSTRAINT "serial_records_job_task_fk" FOREIGN KEY ("job_id","job_task_id") REFERENCES "public"."job_tasks"("job_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "serial_records" ADD CONSTRAINT "serial_records_job_equipment_fk" FOREIGN KEY ("job_id","job_equipment_id") REFERENCES "public"."job_equipment"("job_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "serial_records" ADD CONSTRAINT "serial_records_slot_fk" FOREIGN KEY ("job_task_id","slot_no") REFERENCES "public"."job_task_slots"("job_task_id","slot_no") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_attempt_items" ADD CONSTRAINT "task_attempt_items_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_attempt_items" ADD CONSTRAINT "task_attempt_items_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_attempt_items" ADD CONSTRAINT "task_attempt_items_asset_id_evidence_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."evidence_assets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_attempt_items" ADD CONSTRAINT "task_attempt_items_serial_record_id_serial_records_id_fk" FOREIGN KEY ("serial_record_id") REFERENCES "public"."serial_records"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_attempt_items" ADD CONSTRAINT "task_attempt_items_carried_from_attempt_id_task_attempts_id_fk" FOREIGN KEY ("carried_from_attempt_id") REFERENCES "public"."task_attempts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_attempt_items" ADD CONSTRAINT "task_attempt_items_job_task_fk" FOREIGN KEY ("job_id","job_task_id") REFERENCES "public"."job_tasks"("job_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_attempt_items" ADD CONSTRAINT "task_attempt_items_attempt_task_fk" FOREIGN KEY ("attempt_id","job_task_id") REFERENCES "public"."task_attempts"("id","job_task_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_attempt_items" ADD CONSTRAINT "task_attempt_items_slot_fk" FOREIGN KEY ("job_task_id","slot_no") REFERENCES "public"."job_task_slots"("job_task_id","slot_no") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_attempts" ADD CONSTRAINT "task_attempts_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_attempts" ADD CONSTRAINT "task_attempts_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_attempts" ADD CONSTRAINT "task_attempts_membership_id_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."memberships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_attempts" ADD CONSTRAINT "task_attempts_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_attempts" ADD CONSTRAINT "task_attempts_correction_of_attempt_id_task_attempts_id_fk" FOREIGN KEY ("correction_of_attempt_id") REFERENCES "public"."task_attempts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_attempts" ADD CONSTRAINT "task_attempts_reviewer_membership_id_memberships_id_fk" FOREIGN KEY ("reviewer_membership_id") REFERENCES "public"."memberships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_attempts" ADD CONSTRAINT "task_attempts_captured_template_version_id_template_versions_id_fk" FOREIGN KEY ("captured_template_version_id") REFERENCES "public"."template_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_attempts" ADD CONSTRAINT "task_attempts_superseded_by_attempt_id_task_attempts_id_fk" FOREIGN KEY ("superseded_by_attempt_id") REFERENCES "public"."task_attempts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_attempts" ADD CONSTRAINT "task_attempts_job_task_fk" FOREIGN KEY ("job_id","job_task_id") REFERENCES "public"."job_tasks"("job_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_attempts" ADD CONSTRAINT "task_attempts_issue_task_fk" FOREIGN KEY ("issue_id","job_task_id") REFERENCES "public"."review_issues"("id","job_task_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "upload_session_parts" ADD CONSTRAINT "upload_session_parts_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "upload_session_parts" ADD CONSTRAINT "upload_session_parts_upload_session_id_upload_sessions_id_fk" FOREIGN KEY ("upload_session_id") REFERENCES "public"."upload_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "upload_sessions" ADD CONSTRAINT "upload_sessions_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "upload_sessions" ADD CONSTRAINT "upload_sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "upload_sessions" ADD CONSTRAINT "upload_sessions_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "upload_sessions" ADD CONSTRAINT "upload_sessions_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "upload_sessions" ADD CONSTRAINT "upload_sessions_recovery_grant_id_evidence_recovery_grants_id_fk" FOREIGN KEY ("recovery_grant_id") REFERENCES "public"."evidence_recovery_grants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "upload_sessions" ADD CONSTRAINT "upload_sessions_job_task_fk" FOREIGN KEY ("job_id","job_task_id") REFERENCES "public"."job_tasks"("job_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_declarations" ADD CONSTRAINT "job_declarations_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_declarations" ADD CONSTRAINT "job_declarations_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_declarations" ADD CONSTRAINT "job_declarations_declaration_template_id_declaration_templates_id_fk" FOREIGN KEY ("declaration_template_id") REFERENCES "public"."declaration_templates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_declarations" ADD CONSTRAINT "job_declarations_superseded_by_material_change_id_job_material_changes_id_fk" FOREIGN KEY ("superseded_by_material_change_id") REFERENCES "public"."job_material_changes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_documents" ADD CONSTRAINT "job_documents_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_documents" ADD CONSTRAINT "job_documents_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_documents" ADD CONSTRAINT "job_documents_supersedes_document_id_job_documents_id_fk" FOREIGN KEY ("supersedes_document_id") REFERENCES "public"."job_documents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_documents" ADD CONSTRAINT "job_documents_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_documents" ADD CONSTRAINT "job_documents_job_task_id_job_tasks_id_fk" FOREIGN KEY ("job_task_id") REFERENCES "public"."job_tasks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_documents" ADD CONSTRAINT "job_documents_submitted_by_user_id_users_id_fk" FOREIGN KEY ("submitted_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_documents" ADD CONSTRAINT "job_documents_superseded_by_document_id_job_documents_id_fk" FOREIGN KEY ("superseded_by_document_id") REFERENCES "public"."job_documents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_exports" ADD CONSTRAINT "report_exports_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_exports" ADD CONSTRAINT "report_exports_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_exports" ADD CONSTRAINT "report_exports_billing_event_id_billing_events_id_fk" FOREIGN KEY ("billing_event_id") REFERENCES "public"."billing_events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_exports" ADD CONSTRAINT "report_exports_estimate_id_stc_estimates_id_fk" FOREIGN KEY ("estimate_id") REFERENCES "public"."stc_estimates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_exports" ADD CONSTRAINT "report_exports_superseded_by_report_id_report_exports_id_fk" FOREIGN KEY ("superseded_by_report_id") REFERENCES "public"."report_exports"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_exports" ADD CONSTRAINT "report_exports_superseded_by_material_change_id_job_material_changes_id_fk" FOREIGN KEY ("superseded_by_material_change_id") REFERENCES "public"."job_material_changes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signature_order_exceptions" ADD CONSTRAINT "signature_order_exceptions_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signature_order_exceptions" ADD CONSTRAINT "signature_order_exceptions_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signature_order_exceptions" ADD CONSTRAINT "signature_order_exceptions_signature_request_id_signature_requests_id_fk" FOREIGN KEY ("signature_request_id") REFERENCES "public"."signature_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signature_order_exceptions" ADD CONSTRAINT "signature_order_exceptions_requested_by_membership_id_memberships_id_fk" FOREIGN KEY ("requested_by_membership_id") REFERENCES "public"."memberships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signature_order_exceptions" ADD CONSTRAINT "signature_order_exceptions_decided_by_membership_id_memberships_id_fk" FOREIGN KEY ("decided_by_membership_id") REFERENCES "public"."memberships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signature_order_exceptions" ADD CONSTRAINT "signature_order_exceptions_revoked_by_material_change_id_job_material_changes_id_fk" FOREIGN KEY ("revoked_by_material_change_id") REFERENCES "public"."job_material_changes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signature_requests" ADD CONSTRAINT "signature_requests_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signature_requests" ADD CONSTRAINT "signature_requests_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signature_requests" ADD CONSTRAINT "signature_requests_job_declaration_id_job_declarations_id_fk" FOREIGN KEY ("job_declaration_id") REFERENCES "public"."job_declarations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signature_requests" ADD CONSTRAINT "signature_requests_signer_user_id_users_id_fk" FOREIGN KEY ("signer_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signature_requests" ADD CONSTRAINT "signature_requests_signer_membership_id_memberships_id_fk" FOREIGN KEY ("signer_membership_id") REFERENCES "public"."memberships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signature_requests" ADD CONSTRAINT "signature_requests_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signature_requests" ADD CONSTRAINT "signature_requests_declaration_template_id_declaration_templates_id_fk" FOREIGN KEY ("declaration_template_id") REFERENCES "public"."declaration_templates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signature_requests" ADD CONSTRAINT "signature_requests_invalidated_by_material_change_id_job_material_changes_id_fk" FOREIGN KEY ("invalidated_by_material_change_id") REFERENCES "public"."job_material_changes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signature_requests" ADD CONSTRAINT "signature_requests_superseded_by_request_id_signature_requests_id_fk" FOREIGN KEY ("superseded_by_request_id") REFERENCES "public"."signature_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signature_requests" ADD CONSTRAINT "signature_requests_order_exception_id_signature_order_exceptions_id_fk" FOREIGN KEY ("order_exception_id") REFERENCES "public"."signature_order_exceptions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signatures" ADD CONSTRAINT "signatures_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signatures" ADD CONSTRAINT "signatures_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signatures" ADD CONSTRAINT "signatures_signature_request_id_signature_requests_id_fk" FOREIGN KEY ("signature_request_id") REFERENCES "public"."signature_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signatures" ADD CONSTRAINT "signatures_job_declaration_id_job_declarations_id_fk" FOREIGN KEY ("job_declaration_id") REFERENCES "public"."job_declarations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signatures" ADD CONSTRAINT "signatures_signer_user_id_users_id_fk" FOREIGN KEY ("signer_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signatures" ADD CONSTRAINT "signatures_signer_membership_id_memberships_id_fk" FOREIGN KEY ("signer_membership_id") REFERENCES "public"."memberships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signatures" ADD CONSTRAINT "signatures_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signatures" ADD CONSTRAINT "signatures_signing_token_id_signing_tokens_id_fk" FOREIGN KEY ("signing_token_id") REFERENCES "public"."signing_tokens"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signatures" ADD CONSTRAINT "signatures_witness_user_id_users_id_fk" FOREIGN KEY ("witness_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signatures" ADD CONSTRAINT "signatures_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signatures" ADD CONSTRAINT "signatures_invalidated_by_material_change_id_job_material_changes_id_fk" FOREIGN KEY ("invalidated_by_material_change_id") REFERENCES "public"."job_material_changes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signing_renewal_requests" ADD CONSTRAINT "signing_renewal_requests_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signing_renewal_requests" ADD CONSTRAINT "signing_renewal_requests_signing_token_id_signing_tokens_id_fk" FOREIGN KEY ("signing_token_id") REFERENCES "public"."signing_tokens"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signing_renewal_requests" ADD CONSTRAINT "signing_renewal_requests_signature_request_id_signature_requests_id_fk" FOREIGN KEY ("signature_request_id") REFERENCES "public"."signature_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signing_renewal_requests" ADD CONSTRAINT "signing_renewal_requests_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signing_tokens" ADD CONSTRAINT "signing_tokens_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signing_tokens" ADD CONSTRAINT "signing_tokens_signature_request_id_signature_requests_id_fk" FOREIGN KEY ("signature_request_id") REFERENCES "public"."signature_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signing_tokens" ADD CONSTRAINT "signing_tokens_witness_user_id_users_id_fk" FOREIGN KEY ("witness_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signing_tokens" ADD CONSTRAINT "signing_tokens_handover_device_id_devices_id_fk" FOREIGN KEY ("handover_device_id") REFERENCES "public"."devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stc_estimate_components" ADD CONSTRAINT "stc_estimate_components_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stc_estimate_components" ADD CONSTRAINT "stc_estimate_components_estimate_id_stc_estimates_id_fk" FOREIGN KEY ("estimate_id") REFERENCES "public"."stc_estimates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stc_estimate_components" ADD CONSTRAINT "stc_estimate_components_rule_version_id_stc_rule_versions_id_fk" FOREIGN KEY ("rule_version_id") REFERENCES "public"."stc_rule_versions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stc_estimates" ADD CONSTRAINT "stc_estimates_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stc_estimates" ADD CONSTRAINT "stc_estimates_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stc_estimates" ADD CONSTRAINT "stc_estimates_pv_rule_version_id_stc_rule_versions_id_fk" FOREIGN KEY ("pv_rule_version_id") REFERENCES "public"."stc_rule_versions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stc_estimates" ADD CONSTRAINT "stc_estimates_battery_rule_version_id_stc_rule_versions_id_fk" FOREIGN KEY ("battery_rule_version_id") REFERENCES "public"."stc_rule_versions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stc_estimates" ADD CONSTRAINT "stc_estimates_plan_version_id_plan_versions_id_fk" FOREIGN KEY ("plan_version_id") REFERENCES "public"."plan_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stc_estimates" ADD CONSTRAINT "stc_estimates_previous_estimate_id_stc_estimates_id_fk" FOREIGN KEY ("previous_estimate_id") REFERENCES "public"."stc_estimates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stc_estimates" ADD CONSTRAINT "stc_estimates_invalidated_by_material_change_id_job_material_changes_id_fk" FOREIGN KEY ("invalidated_by_material_change_id") REFERENCES "public"."job_material_changes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stc_estimates" ADD CONSTRAINT "stc_estimates_superseded_by_estimate_id_stc_estimates_id_fk" FOREIGN KEY ("superseded_by_estimate_id") REFERENCES "public"."stc_estimates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_support_grant_id_support_grants_id_fk" FOREIGN KEY ("support_grant_id") REFERENCES "public"."support_grants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "data_exports" ADD CONSTRAINT "data_exports_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "data_exports" ADD CONSTRAINT "data_exports_membership_id_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."memberships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "file_access_log" ADD CONSTRAINT "file_access_log_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "file_access_log" ADD CONSTRAINT "file_access_log_membership_id_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."memberships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "file_access_log" ADD CONSTRAINT "file_access_log_support_grant_id_support_grants_id_fk" FOREIGN KEY ("support_grant_id") REFERENCES "public"."support_grants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "file_access_log" ADD CONSTRAINT "file_access_log_signing_token_id_signing_tokens_id_fk" FOREIGN KEY ("signing_token_id") REFERENCES "public"."signing_tokens"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "file_access_log" ADD CONSTRAINT "file_access_log_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "file_scans" ADD CONSTRAINT "file_scans_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "location_access_log" ADD CONSTRAINT "location_access_log_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "location_access_log" ADD CONSTRAINT "location_access_log_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "location_access_log" ADD CONSTRAINT "location_access_log_membership_id_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."memberships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "location_access_log" ADD CONSTRAINT "location_access_log_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "location_access_log" ADD CONSTRAINT "location_access_log_support_grant_id_support_grants_id_fk" FOREIGN KEY ("support_grant_id") REFERENCES "public"."support_grants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "location_access_log" ADD CONSTRAINT "location_access_log_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_deliveries" ADD CONSTRAINT "message_deliveries_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_deliveries" ADD CONSTRAINT "message_deliveries_trigger_key_notification_rules_trigger_key_fk" FOREIGN KEY ("trigger_key") REFERENCES "public"."notification_rules"("trigger_key") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_deliveries" ADD CONSTRAINT "message_deliveries_template_version_id_message_template_versions_id_fk" FOREIGN KEY ("template_version_id") REFERENCES "public"."message_template_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_deliveries" ADD CONSTRAINT "message_deliveries_recipient_user_id_users_id_fk" FOREIGN KEY ("recipient_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_deliveries" ADD CONSTRAINT "message_deliveries_notification_id_notifications_id_fk" FOREIGN KEY ("notification_id") REFERENCES "public"."notifications"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_deliveries" ADD CONSTRAINT "message_deliveries_signing_token_id_signing_tokens_id_fk" FOREIGN KEY ("signing_token_id") REFERENCES "public"."signing_tokens"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_deliveries" ADD CONSTRAINT "message_deliveries_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_template_versions" ADD CONSTRAINT "message_template_versions_template_id_message_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."message_templates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_template_versions" ADD CONSTRAINT "message_template_versions_based_on_version_id_message_template_versions_id_fk" FOREIGN KEY ("based_on_version_id") REFERENCES "public"."message_template_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_template_versions" ADD CONSTRAINT "message_template_versions_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_policies" ADD CONSTRAINT "notification_policies_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_policies" ADD CONSTRAINT "notification_policies_event_key_notification_rules_trigger_key_fk" FOREIGN KEY ("event_key") REFERENCES "public"."notification_rules"("trigger_key") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_rules" ADD CONSTRAINT "notification_rules_template_key_message_templates_key_fk" FOREIGN KEY ("template_key") REFERENCES "public"."message_templates"("key") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pilot_measure_baselines" ADD CONSTRAINT "pilot_measure_baselines_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pilot_measure_baselines" ADD CONSTRAINT "pilot_measure_baselines_recorded_by_users_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pilot_measure_baselines" ADD CONSTRAINT "pilot_measure_baselines_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pilot_measure_baselines" ADD CONSTRAINT "pilot_measure_baselines_superseded_by_id_pilot_measure_baselines_id_fk" FOREIGN KEY ("superseded_by_id") REFERENCES "public"."pilot_measure_baselines"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quarantined_files" ADD CONSTRAINT "quarantined_files_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quarantined_files" ADD CONSTRAINT "quarantined_files_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quarantined_files" ADD CONSTRAINT "quarantined_files_scan_id_file_scans_id_fk" FOREIGN KEY ("scan_id") REFERENCES "public"."file_scans"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quarantined_files" ADD CONSTRAINT "quarantined_files_release_scan_id_file_scans_id_fk" FOREIGN KEY ("release_scan_id") REFERENCES "public"."file_scans"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "release_readiness_decisions" ADD CONSTRAINT "release_readiness_decisions_item_id_release_readiness_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."release_readiness_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "release_readiness_decisions" ADD CONSTRAINT "release_readiness_decisions_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "release_readiness_decisions" ADD CONSTRAINT "release_readiness_decisions_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "release_readiness_items" ADD CONSTRAINT "release_readiness_items_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "release_readiness_items" ADD CONSTRAINT "release_readiness_items_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "release_readiness_items" ADD CONSTRAINT "release_readiness_items_approval_decision_id_release_readiness_decisions_id_fk" FOREIGN KEY ("approval_decision_id") REFERENCES "public"."release_readiness_decisions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reminder_dispatches" ADD CONSTRAINT "reminder_dispatches_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reminder_dispatches" ADD CONSTRAINT "reminder_dispatches_trigger_key_notification_rules_trigger_key_fk" FOREIGN KEY ("trigger_key") REFERENCES "public"."notification_rules"("trigger_key") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reminder_dispatches" ADD CONSTRAINT "reminder_dispatches_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reminder_dispatches" ADD CONSTRAINT "reminder_dispatches_recipient_user_id_users_id_fk" FOREIGN KEY ("recipient_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "terms_acceptances" ADD CONSTRAINT "terms_acceptances_terms_document_id_terms_documents_id_fk" FOREIGN KEY ("terms_document_id") REFERENCES "public"."terms_documents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "terms_acceptances" ADD CONSTRAINT "terms_acceptances_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "terms_acceptances" ADD CONSTRAINT "terms_acceptances_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "terms_acceptances" ADD CONSTRAINT "terms_acceptances_membership_id_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."memberships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "terms_acceptances" ADD CONSTRAINT "terms_acceptances_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "terms_documents" ADD CONSTRAINT "terms_documents_based_on_version_id_terms_documents_id_fk" FOREIGN KEY ("based_on_version_id") REFERENCES "public"."terms_documents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "terms_documents" ADD CONSTRAINT "terms_documents_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "terms_documents" ADD CONSTRAINT "terms_documents_published_by_users_id_fk" FOREIGN KEY ("published_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lawful_access_log" ADD CONSTRAINT "lawful_access_log_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lawful_access_log" ADD CONSTRAINT "lawful_access_log_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lawful_access_log" ADD CONSTRAINT "lawful_access_log_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lawful_access_log" ADD CONSTRAINT "lawful_access_log_corrects_entry_id_lawful_access_log_id_fk" FOREIGN KEY ("corrects_entry_id") REFERENCES "public"."lawful_access_log"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "legal_holds" ADD CONSTRAINT "legal_holds_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "legal_holds" ADD CONSTRAINT "legal_holds_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "legal_holds" ADD CONSTRAINT "legal_holds_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "privacy_request_events" ADD CONSTRAINT "privacy_request_events_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "privacy_request_events" ADD CONSTRAINT "privacy_request_events_request_id_privacy_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."privacy_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "privacy_requests" ADD CONSTRAINT "privacy_requests_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "privacy_requests" ADD CONSTRAINT "privacy_requests_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "auth_throttles_user_idx" ON "auth_throttles" USING btree ("user_id") WHERE "auth_throttles"."user_id" is not null;--> statement-breakpoint
CREATE INDEX "auth_throttles_last_attempt_idx" ON "auth_throttles" USING btree ("last_attempt_at");--> statement-breakpoint
CREATE INDEX "auth_tokens_session_idx" ON "auth_tokens" USING btree ("session_id") WHERE "auth_tokens"."session_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "auth_tokens_hash_uq" ON "auth_tokens" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "auth_tokens_user_idx" ON "auth_tokens" USING btree ("user_id","purpose");--> statement-breakpoint
CREATE INDEX "auth_tokens_company_idx" ON "auth_tokens" USING btree ("company_id","purpose","created_at");--> statement-breakpoint
CREATE INDEX "auth_tokens_membership_idx" ON "auth_tokens" USING btree ("membership_id","created_at");--> statement-breakpoint
CREATE INDEX "auth_tokens_open_expiry_idx" ON "auth_tokens" USING btree ("expires_at") WHERE "auth_tokens"."used_at" is null and "auth_tokens"."revoked_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "auth_tokens_open_invitation_uq" ON "auth_tokens" USING btree ("membership_id") WHERE "auth_tokens"."purpose" = 'invitation' and "auth_tokens"."used_at" is null and "auth_tokens"."revoked_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "auth_tokens_open_per_user_uq" ON "auth_tokens" USING btree ("user_id","purpose") WHERE "auth_tokens"."purpose" in ('platform_invitation', 'password_reset', 'mfa_enrolment', 'recovery_email_verification', 'email_change') and "auth_tokens"."used_at" is null and "auth_tokens"."revoked_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "companies_code_uq" ON "companies" USING btree ("code");--> statement-breakpoint
CREATE UNIQUE INDEX "companies_abn_uq" ON "companies" USING btree ("abn") WHERE "companies"."abn" is not null and "companies"."status" <> 'archived';--> statement-breakpoint
CREATE UNIQUE INDEX "companies_trading_name_uq" ON "companies" USING btree (lower("trading_name")) WHERE "companies"."status" <> 'archived';--> statement-breakpoint
CREATE INDEX "companies_status_idx" ON "companies" USING btree ("status");--> statement-breakpoint
CREATE INDEX "companies_ends_on_idx" ON "companies" USING btree ("ends_on");--> statement-breakpoint
CREATE UNIQUE INDEX "company_partners_name_uq" ON "company_partners" USING btree ("company_id","kind",lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "company_partners_default_uq" ON "company_partners" USING btree ("company_id","kind") WHERE "company_partners"."is_default";--> statement-breakpoint
CREATE INDEX "company_partners_company_idx" ON "company_partners" USING btree ("company_id","kind","status");--> statement-breakpoint
CREATE INDEX "company_status_history_company_idx" ON "company_status_history" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE INDEX "consent_records_company_idx" ON "consent_records" USING btree ("company_id","recorded_at");--> statement-breakpoint
CREATE INDEX "consent_records_user_idx" ON "consent_records" USING btree ("user_id","type","recorded_at");--> statement-breakpoint
CREATE UNIQUE INDEX "consent_records_client_request_uq" ON "consent_records" USING btree ("user_id","client_request_id") WHERE "consent_records"."client_request_id" is not null;--> statement-breakpoint
CREATE INDEX "credentials_user_idx" ON "credentials" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "credentials_membership_idx" ON "credentials" USING btree ("membership_id");--> statement-breakpoint
CREATE INDEX "credentials_company_expiry_idx" ON "credentials" USING btree ("company_id","expires_on");--> statement-breakpoint
CREATE INDEX "credentials_company_status_idx" ON "credentials" USING btree ("company_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "credentials_current_number_uq" ON "credentials" USING btree ("membership_id","type",lower("number")) WHERE "credentials"."superseded_by_id" is null and "credentials"."status" <> 'revoked';--> statement-breakpoint
CREATE UNIQUE INDEX "devices_installation_uq" ON "devices" USING btree ("membership_id","installation_id") WHERE "devices"."revoked_at" is null;--> statement-breakpoint
CREATE INDEX "devices_user_idx" ON "devices" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "devices_company_idx" ON "devices" USING btree ("company_id","last_seen_at");--> statement-breakpoint
CREATE INDEX "devices_push_token_idx" ON "devices" USING btree ("push_token") WHERE "devices"."push_token" is not null and "devices"."revoked_at" is null;--> statement-breakpoint
CREATE INDEX "membership_roles_role_idx" ON "membership_roles" USING btree ("role_id");--> statement-breakpoint
CREATE INDEX "membership_roles_company_idx" ON "membership_roles" USING btree ("company_id","role_id");--> statement-breakpoint
CREATE UNIQUE INDEX "memberships_company_user_uq" ON "memberships" USING btree ("company_id","user_id");--> statement-breakpoint
CREATE INDEX "memberships_user_idx" ON "memberships" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "memberships_company_status_idx" ON "memberships" USING btree ("company_id","status");--> statement-breakpoint
CREATE INDEX "mfa_enrolments_user_idx" ON "mfa_enrolments" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "mfa_enrolments_one_active_uq" ON "mfa_enrolments" USING btree ("user_id") WHERE "mfa_enrolments"."status" = 'active';--> statement-breakpoint
CREATE UNIQUE INDEX "mfa_enrolments_one_pending_uq" ON "mfa_enrolments" USING btree ("user_id") WHERE "mfa_enrolments"."status" = 'pending';--> statement-breakpoint
CREATE UNIQUE INDEX "mfa_enrolments_webauthn_uq" ON "mfa_enrolments" USING btree ("webauthn_credential_id") WHERE "mfa_enrolments"."webauthn_credential_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "mfa_recovery_codes_code_uq" ON "mfa_recovery_codes" USING btree ("enrolment_id","code_hash");--> statement-breakpoint
CREATE INDEX "mfa_recovery_codes_user_open_idx" ON "mfa_recovery_codes" USING btree ("user_id") WHERE "mfa_recovery_codes"."used_at" is null and "mfa_recovery_codes"."revoked_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "platform_memberships_user_uq" ON "platform_memberships" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "platform_memberships_status_idx" ON "platform_memberships" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "roles_system_code_uq" ON "roles" USING btree ("scope","code") WHERE "roles"."kind" = 'system';--> statement-breakpoint
CREATE UNIQUE INDEX "roles_custom_name_uq" ON "roles" USING btree ("company_id",lower("name")) WHERE "roles"."kind" = 'custom' and "roles"."archived_at" is null;--> statement-breakpoint
CREATE INDEX "roles_company_idx" ON "roles" USING btree ("company_id","kind");--> statement-breakpoint
CREATE INDEX "session_refresh_rotations_session_idx" ON "session_refresh_rotations" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "session_refresh_rotations_rotated_idx" ON "session_refresh_rotations" USING btree ("rotated_at");--> statement-breakpoint
CREATE UNIQUE INDEX "sessions_refresh_hash_uq" ON "sessions" USING btree ("refresh_token_hash");--> statement-breakpoint
CREATE INDEX "sessions_previous_refresh_hash_idx" ON "sessions" USING btree ("previous_refresh_token_hash") WHERE "sessions"."previous_refresh_token_hash" is not null;--> statement-breakpoint
CREATE INDEX "sessions_user_idx" ON "sessions" USING btree ("user_id","last_seen_at");--> statement-breakpoint
CREATE INDEX "sessions_membership_idx" ON "sessions" USING btree ("membership_id");--> statement-breakpoint
CREATE INDEX "sessions_family_idx" ON "sessions" USING btree ("family_id");--> statement-breakpoint
CREATE INDEX "sessions_company_active_idx" ON "sessions" USING btree ("company_id") WHERE "sessions"."revoked_at" is null;--> statement-breakpoint
CREATE INDEX "sessions_device_idx" ON "sessions" USING btree ("device_id") WHERE "sessions"."device_id" is not null;--> statement-breakpoint
CREATE INDEX "support_access_events_company_idx" ON "support_access_events" USING btree ("company_id","occurred_at");--> statement-breakpoint
CREATE INDEX "support_access_events_grant_idx" ON "support_access_events" USING btree ("support_grant_id","occurred_at");--> statement-breakpoint
CREATE UNIQUE INDEX "support_grants_reference_uq" ON "support_grants" USING btree ("reference");--> statement-breakpoint
CREATE INDEX "support_grants_company_idx" ON "support_grants" USING btree ("company_id","status");--> statement-breakpoint
CREATE INDEX "support_grants_requester_idx" ON "support_grants" USING btree ("requested_by","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "support_grants_open_uq" ON "support_grants" USING btree ("company_id","scope_type",coalesce("job_id", '00000000-0000-0000-0000-000000000000'::uuid)) WHERE "support_grants"."status" in ('pending', 'active');--> statement-breakpoint
CREATE INDEX "support_grants_lapse_idx" ON "support_grants" USING btree ("request_expires_at") WHERE "support_grants"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "support_grants_expiry_idx" ON "support_grants" USING btree ("expires_at") WHERE "support_grants"."status" = 'active';--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_lower_uq" ON "users" USING btree (lower("email"));--> statement-breakpoint
CREATE UNIQUE INDEX "users_mobile_uq" ON "users" USING btree ("mobile") WHERE "users"."mobile" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "billing_events_one_export_per_job_uq" ON "billing_events" USING btree ("job_id") WHERE "billing_events"."kind" = 'export' and "billing_events"."status" not in ('cancelled', 'superseded');--> statement-breakpoint
CREATE UNIQUE INDEX "billing_events_job_version_uq" ON "billing_events" USING btree ("job_id","job_version") WHERE "billing_events"."status" not in ('cancelled', 'superseded');--> statement-breakpoint
CREATE INDEX "billing_events_company_idx" ON "billing_events" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE INDEX "billing_events_company_status_idx" ON "billing_events" USING btree ("company_id","status");--> statement-breakpoint
CREATE INDEX "billing_events_company_paid_idx" ON "billing_events" USING btree ("company_id","paid_at");--> statement-breakpoint
CREATE INDEX "billing_events_job_idx" ON "billing_events" USING btree ("job_id","created_at");--> statement-breakpoint
CREATE INDEX "billing_events_plan_version_idx" ON "billing_events" USING btree ("plan_version_id","paid_at");--> statement-breakpoint
CREATE INDEX "company_subscriptions_company_idx" ON "company_subscriptions" USING btree ("company_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "company_subscriptions_one_active_uq" ON "company_subscriptions" USING btree ("company_id") WHERE "company_subscriptions"."status" = 'active';--> statement-breakpoint
CREATE INDEX "company_subscriptions_plan_idx" ON "company_subscriptions" USING btree ("plan_id","status");--> statement-breakpoint
CREATE INDEX "company_subscriptions_ending_idx" ON "company_subscriptions" USING btree ("status","ends_on");--> statement-breakpoint
CREATE UNIQUE INDEX "credit_adjustments_reference_uq" ON "credit_adjustments" USING btree ("reference");--> statement-breakpoint
CREATE INDEX "credit_adjustments_company_idx" ON "credit_adjustments" USING btree ("company_id","status","requested_at");--> statement-breakpoint
CREATE INDEX "credit_adjustments_reviewer_idx" ON "credit_adjustments" USING btree ("second_reviewer_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "credit_ledger_reference_uq" ON "credit_ledger_entries" USING btree ("reference");--> statement-breakpoint
CREATE UNIQUE INDEX "credit_ledger_idempotency_uq" ON "credit_ledger_entries" USING btree ("company_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "credit_ledger_company_idx" ON "credit_ledger_entries" USING btree ("company_id","seq");--> statement-breakpoint
CREATE INDEX "credit_ledger_company_created_idx" ON "credit_ledger_entries" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE INDEX "credit_ledger_job_idx" ON "credit_ledger_entries" USING btree ("job_id");--> statement-breakpoint
CREATE INDEX "credit_ledger_payment_idx" ON "credit_ledger_entries" USING btree ("payment_id");--> statement-breakpoint
CREATE INDEX "credit_ledger_reservation_idx" ON "credit_ledger_entries" USING btree ("reservation_id");--> statement-breakpoint
CREATE INDEX "credit_ledger_purchase_idx" ON "credit_ledger_entries" USING btree ("credit_purchase_id");--> statement-breakpoint
CREATE UNIQUE INDEX "credit_purchases_number_uq" ON "credit_purchases" USING btree ("number");--> statement-breakpoint
CREATE UNIQUE INDEX "credit_purchases_one_pending_uq" ON "credit_purchases" USING btree ("company_id") WHERE "credit_purchases"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "credit_purchases_company_idx" ON "credit_purchases" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE INDEX "credit_purchases_lots_idx" ON "credit_purchases" USING btree ("company_id","expires_on") WHERE "credit_purchases"."status" = 'paid' and "credit_purchases"."units_remaining" > 0;--> statement-breakpoint
CREATE UNIQUE INDEX "credit_reservations_reference_uq" ON "credit_reservations" USING btree ("reference");--> statement-breakpoint
CREATE UNIQUE INDEX "credit_reservations_one_held_uq" ON "credit_reservations" USING btree ("billing_event_id") WHERE "credit_reservations"."status" = 'held';--> statement-breakpoint
CREATE INDEX "credit_reservations_company_idx" ON "credit_reservations" USING btree ("company_id","status");--> statement-breakpoint
CREATE INDEX "credit_reservations_expiry_idx" ON "credit_reservations" USING btree ("expires_at") WHERE "credit_reservations"."status" = 'held';--> statement-breakpoint
CREATE INDEX "credit_reservations_payment_idx" ON "credit_reservations" USING btree ("payment_id");--> statement-breakpoint
CREATE INDEX "fee_quotes_job_idx" ON "fee_quotes" USING btree ("job_id");--> statement-breakpoint
CREATE UNIQUE INDEX "fee_quotes_number_uq" ON "fee_quotes" USING btree ("number");--> statement-breakpoint
CREATE UNIQUE INDEX "fee_quotes_one_active_uq" ON "fee_quotes" USING btree ("billing_event_id") WHERE "fee_quotes"."status" = 'active';--> statement-breakpoint
CREATE INDEX "fee_quotes_event_idx" ON "fee_quotes" USING btree ("billing_event_id");--> statement-breakpoint
CREATE INDEX "fee_quotes_company_idx" ON "fee_quotes" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "integration_settings_kind_mode_uq" ON "integration_settings" USING btree ("kind","mode");--> statement-breakpoint
CREATE UNIQUE INDEX "integration_settings_one_active_uq" ON "integration_settings" USING btree ("kind") WHERE "integration_settings"."is_active";--> statement-breakpoint
CREATE UNIQUE INDEX "invoice_lines_no_uq" ON "invoice_lines" USING btree ("invoice_id","line_no");--> statement-breakpoint
CREATE INDEX "invoice_lines_company_idx" ON "invoice_lines" USING btree ("company_id","invoice_id");--> statement-breakpoint
CREATE INDEX "invoices_job_idx" ON "invoices" USING btree ("job_id") WHERE "invoices"."job_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "invoices_number_uq" ON "invoices" USING btree ("number");--> statement-breakpoint
CREATE UNIQUE INDEX "invoices_one_receipt_per_payment_uq" ON "invoices" USING btree ("payment_id") WHERE "invoices"."payment_id" is not null and "invoices"."kind" <> 'credit_note' and "invoices"."status" <> 'void';--> statement-breakpoint
CREATE UNIQUE INDEX "invoices_one_fee_receipt_per_event_uq" ON "invoices" USING btree ("billing_event_id") WHERE "invoices"."kind" = 'service_fee' and "invoices"."status" <> 'void';--> statement-breakpoint
CREATE UNIQUE INDEX "invoices_one_per_credit_purchase_uq" ON "invoices" USING btree ("credit_purchase_id") WHERE "invoices"."kind" = 'credit_purchase' and "invoices"."status" <> 'void';--> statement-breakpoint
CREATE UNIQUE INDEX "invoices_one_credit_note_per_refund_uq" ON "invoices" USING btree ("refund_id") WHERE "invoices"."kind" = 'credit_note' and "invoices"."status" <> 'void';--> statement-breakpoint
CREATE INDEX "invoices_company_idx" ON "invoices" USING btree ("company_id","issued_on");--> statement-breakpoint
CREATE INDEX "invoices_company_status_idx" ON "invoices" USING btree ("company_id","status","issued_on");--> statement-breakpoint
CREATE INDEX "invoices_original_idx" ON "invoices" USING btree ("original_invoice_id");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_webhook_events_provider_uq" ON "payment_webhook_events" USING btree ("provider","provider_event_id");--> statement-breakpoint
CREATE INDEX "payment_webhook_events_received_idx" ON "payment_webhook_events" USING btree ("received_at");--> statement-breakpoint
CREATE INDEX "payment_webhook_events_status_idx" ON "payment_webhook_events" USING btree ("status","received_at");--> statement-breakpoint
CREATE INDEX "payment_webhook_events_payment_idx" ON "payment_webhook_events" USING btree ("payment_id");--> statement-breakpoint
CREATE INDEX "payment_webhook_events_provider_payment_idx" ON "payment_webhook_events" USING btree ("provider","provider_payment_id");--> statement-breakpoint
CREATE UNIQUE INDEX "payments_reference_uq" ON "payments" USING btree ("reference");--> statement-breakpoint
CREATE UNIQUE INDEX "payments_provider_session_uq" ON "payments" USING btree ("provider","provider_session_id");--> statement-breakpoint
CREATE UNIQUE INDEX "payments_provider_payment_uq" ON "payments" USING btree ("provider","provider_payment_id");--> statement-breakpoint
CREATE UNIQUE INDEX "payments_idempotency_uq" ON "payments" USING btree ("company_id","idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "payments_one_open_per_event_uq" ON "payments" USING btree ("billing_event_id") WHERE "payments"."billing_event_id" is not null and "payments"."status" in ('created', 'pending');--> statement-breakpoint
CREATE UNIQUE INDEX "payments_one_open_per_purchase_uq" ON "payments" USING btree ("credit_purchase_id") WHERE "payments"."credit_purchase_id" is not null and "payments"."status" in ('created', 'pending');--> statement-breakpoint
CREATE INDEX "payments_company_idx" ON "payments" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE INDEX "payments_company_status_idx" ON "payments" USING btree ("company_id","purpose","status");--> statement-breakpoint
CREATE INDEX "payments_status_idx" ON "payments" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "payments_confirmed_idx" ON "payments" USING btree ("confirmed_at") WHERE "payments"."confirmed_at" is not null;--> statement-breakpoint
CREATE INDEX "payments_event_idx" ON "payments" USING btree ("billing_event_id");--> statement-breakpoint
CREATE INDEX "payments_job_idx" ON "payments" USING btree ("job_id");--> statement-breakpoint
CREATE UNIQUE INDEX "plan_versions_no_uq" ON "plan_versions" USING btree ("plan_id","version_no");--> statement-breakpoint
CREATE UNIQUE INDEX "plan_versions_one_draft_uq" ON "plan_versions" USING btree ("plan_id") WHERE "plan_versions"."status" = 'draft';--> statement-breakpoint
CREATE UNIQUE INDEX "plan_versions_one_active_uq" ON "plan_versions" USING btree ("plan_id") WHERE "plan_versions"."status" = 'active';--> statement-breakpoint
CREATE INDEX "plan_versions_plan_status_idx" ON "plan_versions" USING btree ("plan_id","status","effective_from");--> statement-breakpoint
CREATE INDEX "plan_versions_due_idx" ON "plan_versions" USING btree ("effective_from") WHERE "plan_versions"."status" = 'scheduled';--> statement-breakpoint
CREATE UNIQUE INDEX "plans_code_uq" ON "plans" USING btree ("code");--> statement-breakpoint
CREATE UNIQUE INDEX "plans_name_uq" ON "plans" USING btree (lower("name")) WHERE "plans"."status" <> 'archived';--> statement-breakpoint
CREATE UNIQUE INDEX "reconciliation_items_reference_uq" ON "reconciliation_items" USING btree ("reference");--> statement-breakpoint
CREATE UNIQUE INDEX "reconciliation_items_one_open_per_event_uq" ON "reconciliation_items" USING btree ("webhook_event_id") WHERE "reconciliation_items"."webhook_event_id" is not null and "reconciliation_items"."status" = 'open';--> statement-breakpoint
CREATE UNIQUE INDEX "reconciliation_items_one_open_per_payment_uq" ON "reconciliation_items" USING btree ("payment_id","reason") WHERE "reconciliation_items"."payment_id" is not null and "reconciliation_items"."status" = 'open';--> statement-breakpoint
CREATE INDEX "reconciliation_items_status_idx" ON "reconciliation_items" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "reconciliation_items_company_idx" ON "reconciliation_items" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE INDEX "reconciliation_items_run_idx" ON "reconciliation_items" USING btree ("run_id");--> statement-breakpoint
CREATE UNIQUE INDEX "reconciliation_runs_day_uq" ON "reconciliation_runs" USING btree ("provider","mode","run_date");--> statement-breakpoint
CREATE UNIQUE INDEX "refunds_reference_uq" ON "refunds" USING btree ("reference");--> statement-breakpoint
CREATE UNIQUE INDEX "refunds_one_open_per_payment_uq" ON "refunds" USING btree ("payment_id") WHERE "refunds"."status" in ('pending_approval', 'approved', 'processing');--> statement-breakpoint
CREATE UNIQUE INDEX "refunds_provider_refund_uq" ON "refunds" USING btree ("provider_refund_id") WHERE "refunds"."provider_refund_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "refunds_transaction_reference_uq" ON "refunds" USING btree ("transaction_reference") WHERE "refunds"."transaction_reference" is not null;--> statement-breakpoint
CREATE INDEX "refunds_company_idx" ON "refunds" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE INDEX "refunds_payment_idx" ON "refunds" USING btree ("payment_id");--> statement-breakpoint
CREATE INDEX "refunds_approver_idx" ON "refunds" USING btree ("approver_id","status");--> statement-breakpoint
CREATE INDEX "refunds_status_idx" ON "refunds" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "catalogue_import_changes_import_idx" ON "catalogue_import_changes" USING btree ("import_id","change_kind","product_label","column_name");--> statement-breakpoint
CREATE INDEX "catalogue_import_changes_row_idx" ON "catalogue_import_changes" USING btree ("row_id");--> statement-breakpoint
CREATE UNIQUE INDEX "catalogue_import_rows_no_uq" ON "catalogue_import_rows" USING btree ("import_id","row_no");--> statement-breakpoint
CREATE INDEX "catalogue_import_rows_action_idx" ON "catalogue_import_rows" USING btree ("import_id","action","row_no");--> statement-breakpoint
CREATE INDEX "catalogue_import_rows_candidate_idx" ON "catalogue_import_rows" USING btree ("import_id","candidate_key");--> statement-breakpoint
CREATE UNIQUE INDEX "catalogue_imports_reference_uq" ON "catalogue_imports" USING btree ("reference");--> statement-breakpoint
CREATE UNIQUE INDEX "catalogue_imports_committed_hash_uq" ON "catalogue_imports" USING btree ("source_hash") WHERE "catalogue_imports"."status" = 'committed';--> statement-breakpoint
CREATE UNIQUE INDEX "catalogue_imports_commit_key_uq" ON "catalogue_imports" USING btree ("commit_idempotency_key") WHERE "catalogue_imports"."commit_idempotency_key" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "catalogue_imports_supersedes_uq" ON "catalogue_imports" USING btree ("supersedes_import_id") WHERE "catalogue_imports"."supersedes_import_id" is not null;--> statement-breakpoint
CREATE INDEX "catalogue_imports_hash_idx" ON "catalogue_imports" USING btree ("source_hash");--> statement-breakpoint
CREATE INDEX "catalogue_imports_status_idx" ON "catalogue_imports" USING btree ("status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "declaration_templates_no_uq" ON "declaration_templates" USING btree ("role","version_no");--> statement-breakpoint
CREATE UNIQUE INDEX "declaration_templates_one_published_uq" ON "declaration_templates" USING btree ("role") WHERE "declaration_templates"."status" = 'published';--> statement-breakpoint
CREATE UNIQUE INDEX "declaration_templates_code_no_uq" ON "declaration_templates" USING btree ("code","version_no");--> statement-breakpoint
CREATE UNIQUE INDEX "declaration_templates_one_open_uq" ON "declaration_templates" USING btree ("role") WHERE "declaration_templates"."status" in ('draft', 'in_review');--> statement-breakpoint
CREATE UNIQUE INDEX "master_approvals_template_uq" ON "master_approvals" USING btree ("template_version_id","submission_no","reviewer_id") WHERE "master_approvals"."template_version_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "master_approvals_declaration_uq" ON "master_approvals" USING btree ("declaration_template_id","submission_no","reviewer_id") WHERE "master_approvals"."declaration_template_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "master_approvals_rule_uq" ON "master_approvals" USING btree ("stc_rule_version_id","submission_no","reviewer_id") WHERE "master_approvals"."stc_rule_version_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "model_requests_reference_uq" ON "model_requests" USING btree ("reference");--> statement-breakpoint
CREATE INDEX "model_requests_company_idx" ON "model_requests" USING btree ("company_id","status","created_at");--> statement-breakpoint
CREATE INDEX "model_requests_status_idx" ON "model_requests" USING btree ("status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "model_requests_idempotency_uq" ON "model_requests" USING btree ("company_id","idempotency_key") WHERE "model_requests"."idempotency_key" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "model_requests_open_uq" ON "model_requests" USING btree ("company_id","category",lower(btrim("brand")),lower(btrim("model")),lower(btrim(coalesce("variant", '')))) WHERE "model_requests"."kind" = 'missing' and "model_requests"."status" in ('open', 'in_review');--> statement-breakpoint
CREATE INDEX "product_data_licences_status_idx" ON "product_data_licences" USING btree ("status","starts_on","expires_on");--> statement-breakpoint
CREATE UNIQUE INDEX "product_data_licences_reference_uq" ON "product_data_licences" USING btree (lower("licence_reference"));--> statement-breakpoint
CREATE INDEX "product_verifications_product_idx" ON "product_verifications" USING btree ("product_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "product_versions_no_uq" ON "product_versions" USING btree ("product_id","version_no");--> statement-breakpoint
CREATE UNIQUE INDEX "product_versions_one_current_uq" ON "product_versions" USING btree ("product_id") WHERE "product_versions"."status" <> 'superseded';--> statement-breakpoint
CREATE INDEX "product_versions_import_idx" ON "product_versions" USING btree ("import_id");--> statement-breakpoint
CREATE UNIQUE INDEX "products_candidate_key_uq" ON "products" USING btree ("candidate_key");--> statement-breakpoint
CREATE UNIQUE INDEX "products_listing_uq" ON "products" USING btree ("listing_id") WHERE "products"."listing_id" is not null;--> statement-breakpoint
CREATE INDEX "products_search_idx" ON "products" USING btree ("category","status");--> statement-breakpoint
CREATE INDEX "products_manufacturer_idx" ON "products" USING btree (lower("manufacturer"));--> statement-breakpoint
CREATE INDEX "products_expires_idx" ON "products" USING btree ("expires_on");--> statement-breakpoint
CREATE UNIQUE INDEX "stc_reference_sources_name_uq" ON "stc_reference_sources" USING btree (lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "stc_rule_sets_code_uq" ON "stc_rule_sets" USING btree ("code");--> statement-breakpoint
CREATE INDEX "stc_rule_test_cases_version_idx" ON "stc_rule_test_cases" USING btree ("rule_version_id");--> statement-breakpoint
CREATE UNIQUE INDEX "stc_rule_test_cases_name_uq" ON "stc_rule_test_cases" USING btree ("rule_version_id","name");--> statement-breakpoint
CREATE INDEX "stc_rule_test_runs_version_idx" ON "stc_rule_test_runs" USING btree ("rule_version_id","started_at");--> statement-breakpoint
CREATE UNIQUE INDEX "stc_rule_versions_no_uq" ON "stc_rule_versions" USING btree ("rule_set_id","version_no");--> statement-breakpoint
CREATE INDEX "stc_rule_versions_lookup_idx" ON "stc_rule_versions" USING btree ("rule_set_id","status","effective_from");--> statement-breakpoint
CREATE UNIQUE INDEX "task_definitions_code_uq" ON "task_definitions" USING btree ("template_version_id","code");--> statement-breakpoint
CREATE INDEX "task_definitions_library_idx" ON "task_definitions" USING btree ("library_item_id");--> statement-breakpoint
CREATE INDEX "task_dependencies_version_idx" ON "task_dependencies" USING btree ("template_version_id");--> statement-breakpoint
CREATE INDEX "task_dependencies_depends_on_idx" ON "task_dependencies" USING btree ("depends_on_id");--> statement-breakpoint
CREATE UNIQUE INDEX "task_library_items_code_uq" ON "task_library_items" USING btree ("code");--> statement-breakpoint
CREATE UNIQUE INDEX "task_templates_code_uq" ON "task_templates" USING btree ("code");--> statement-breakpoint
CREATE UNIQUE INDEX "task_templates_job_type_uq" ON "task_templates" USING btree ("job_type") WHERE "task_templates"."status" = 'active';--> statement-breakpoint
CREATE UNIQUE INDEX "template_versions_no_uq" ON "template_versions" USING btree ("template_id","version_no");--> statement-breakpoint
CREATE UNIQUE INDEX "template_versions_one_published_uq" ON "template_versions" USING btree ("template_id") WHERE "template_versions"."status" = 'published';--> statement-breakpoint
CREATE UNIQUE INDEX "template_versions_one_open_uq" ON "template_versions" USING btree ("template_id") WHERE "template_versions"."status" in ('draft', 'in_review');--> statement-breakpoint
CREATE UNIQUE INDEX "template_versions_one_scheduled_uq" ON "template_versions" USING btree ("template_id") WHERE "template_versions"."status" = 'scheduled';--> statement-breakpoint
CREATE UNIQUE INDEX "template_versions_publish_key_uq" ON "template_versions" USING btree ("publish_idempotency_key") WHERE "template_versions"."publish_idempotency_key" is not null;--> statement-breakpoint
CREATE INDEX "template_versions_status_idx" ON "template_versions" USING btree ("status","effective_from");--> statement-breakpoint
CREATE INDEX "customers_company_idx" ON "customers" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE INDEX "customers_company_name_idx" ON "customers" USING btree ("company_id",lower("display_name"));--> statement-breakpoint
CREATE INDEX "customers_company_mobile_idx" ON "customers" USING btree ("company_id","mobile") WHERE "customers"."mobile" is not null;--> statement-breakpoint
CREATE INDEX "customers_company_phone_idx" ON "customers" USING btree ("company_id","phone") WHERE "customers"."phone" is not null;--> statement-breakpoint
CREATE INDEX "customers_company_email_idx" ON "customers" USING btree ("company_id","email") WHERE "customers"."email" is not null;--> statement-breakpoint
CREATE INDEX "field_check_ins_user_idx" ON "field_check_ins" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "field_check_ins_client_uq" ON "field_check_ins" USING btree ("company_id","client_check_in_id");--> statement-breakpoint
CREATE INDEX "field_check_ins_company_idx" ON "field_check_ins" USING btree ("company_id","server_received_at");--> statement-breakpoint
CREATE INDEX "field_check_ins_job_idx" ON "field_check_ins" USING btree ("job_id","server_received_at");--> statement-breakpoint
CREATE INDEX "field_check_ins_company_member_idx" ON "field_check_ins" USING btree ("company_id","membership_id","server_received_at");--> statement-breakpoint
CREATE UNIQUE INDEX "field_submissions_client_uq" ON "field_submissions" USING btree ("company_id","client_submission_id");--> statement-breakpoint
CREATE UNIQUE INDEX "field_submissions_active_uq" ON "field_submissions" USING btree ("job_id","material_version") WHERE "field_submissions"."status" = 'submitted';--> statement-breakpoint
CREATE INDEX "field_submissions_company_idx" ON "field_submissions" USING btree ("company_id","submitted_at");--> statement-breakpoint
CREATE INDEX "field_submissions_job_idx" ON "field_submissions" USING btree ("job_id","submitted_at");--> statement-breakpoint
CREATE UNIQUE INDEX "job_assignment_groups_job_code_uq" ON "job_assignment_groups" USING btree ("job_id","group_code");--> statement-breakpoint
CREATE INDEX "job_assignment_groups_company_assignee_idx" ON "job_assignment_groups" USING btree ("company_id","assignee_membership_id");--> statement-breakpoint
CREATE INDEX "job_duplicate_warnings_duplicate_job_idx" ON "job_duplicate_warnings" USING btree ("duplicate_job_id");--> statement-breakpoint
CREATE UNIQUE INDEX "job_duplicate_warnings_pair_uq" ON "job_duplicate_warnings" USING btree ("job_id","duplicate_job_id","kind");--> statement-breakpoint
CREATE INDEX "job_duplicate_warnings_company_idx" ON "job_duplicate_warnings" USING btree ("company_id","job_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "job_equipment_line_uq" ON "job_equipment" USING btree ("job_id","line_no");--> statement-breakpoint
CREATE INDEX "job_equipment_job_idx" ON "job_equipment" USING btree ("job_id");--> statement-breakpoint
CREATE INDEX "job_equipment_company_product_idx" ON "job_equipment" USING btree ("company_id","product_id");--> statement-breakpoint
CREATE UNIQUE INDEX "job_equipment_active_product_uq" ON "job_equipment" USING btree ("job_id","product_id") WHERE "job_equipment"."removed_at" is null;--> statement-breakpoint
CREATE INDEX "job_external_status_events_job_idx" ON "job_external_status_events" USING btree ("job_id","created_at");--> statement-breakpoint
CREATE INDEX "job_external_status_events_company_idx" ON "job_external_status_events" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE INDEX "job_material_changes_job_idx" ON "job_material_changes" USING btree ("job_id");--> statement-breakpoint
CREATE INDEX "job_material_changes_company_idx" ON "job_material_changes" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "job_material_changes_version_uq" ON "job_material_changes" USING btree ("job_id","to_version");--> statement-breakpoint
CREATE INDEX "job_package_downloads_company_idx" ON "job_package_downloads" USING btree ("company_id","downloaded_at");--> statement-breakpoint
CREATE INDEX "job_package_downloads_job_device_idx" ON "job_package_downloads" USING btree ("job_id","device_id","downloaded_at");--> statement-breakpoint
CREATE INDEX "job_reassignment_items_reassignment_idx" ON "job_reassignment_items" USING btree ("reassignment_id");--> statement-breakpoint
CREATE INDEX "job_reassignment_items_company_idx" ON "job_reassignment_items" USING btree ("company_id","job_id");--> statement-breakpoint
CREATE INDEX "job_reassignments_job_idx" ON "job_reassignments" USING btree ("job_id","created_at");--> statement-breakpoint
CREATE INDEX "job_reassignments_company_idx" ON "job_reassignments" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "job_reassignments_idempotency_uq" ON "job_reassignments" USING btree ("company_id","idempotency_key") WHERE "job_reassignments"."idempotency_key" is not null;--> statement-breakpoint
CREATE INDEX "job_state_history_job_idx" ON "job_state_history" USING btree ("job_id","created_at");--> statement-breakpoint
CREATE INDEX "job_state_history_company_idx" ON "job_state_history" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE INDEX "job_task_slots_company_job_idx" ON "job_task_slots" USING btree ("company_id","job_id");--> statement-breakpoint
CREATE INDEX "job_task_slots_job_equipment_idx" ON "job_task_slots" USING btree ("job_equipment_id","unit_no") WHERE "job_task_slots"."job_equipment_id" is not null;--> statement-breakpoint
CREATE INDEX "job_tasks_template_version_idx" ON "job_tasks" USING btree ("template_version_id");--> statement-breakpoint
CREATE INDEX "job_tasks_job_idx" ON "job_tasks" USING btree ("job_id","display_order");--> statement-breakpoint
CREATE INDEX "job_tasks_assignee_idx" ON "job_tasks" USING btree ("assignee_membership_id","status");--> statement-breakpoint
CREATE INDEX "job_tasks_company_assignee_idx" ON "job_tasks" USING btree ("company_id","assignee_membership_id","status");--> statement-breakpoint
CREATE INDEX "job_tasks_job_group_idx" ON "job_tasks" USING btree ("job_id","assignment_group_code") WHERE "job_tasks"."assignment_group_code" is not null;--> statement-breakpoint
CREATE INDEX "job_tasks_company_due_idx" ON "job_tasks" USING btree ("company_id","due_at") WHERE "job_tasks"."status" not in ('accepted', 'not_required');--> statement-breakpoint
CREATE INDEX "job_team_user_idx" ON "job_team" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "job_team_active_uq" ON "job_team" USING btree ("job_id","membership_id","job_role") WHERE "job_team"."removed_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "job_team_lead_uq" ON "job_team" USING btree ("job_id") WHERE "job_team"."is_primary" and "job_team"."removed_at" is null;--> statement-breakpoint
CREATE INDEX "job_team_membership_idx" ON "job_team" USING btree ("membership_id");--> statement-breakpoint
CREATE INDEX "job_team_company_member_idx" ON "job_team" USING btree ("company_id","membership_id","status");--> statement-breakpoint
CREATE INDEX "job_template_migrations_company_idx" ON "job_template_migrations" USING btree ("company_id","status","requested_at");--> statement-breakpoint
CREATE INDEX "job_template_migrations_job_idx" ON "job_template_migrations" USING btree ("job_id","requested_at");--> statement-breakpoint
CREATE UNIQUE INDEX "job_template_migrations_open_uq" ON "job_template_migrations" USING btree ("job_id") WHERE "job_template_migrations"."status" in ('proposed', 'approved');--> statement-breakpoint
CREATE UNIQUE INDEX "job_template_migrations_idempotency_uq" ON "job_template_migrations" USING btree ("company_id","idempotency_key") WHERE "job_template_migrations"."idempotency_key" is not null;--> statement-breakpoint
CREATE INDEX "job_visit_members_job_idx" ON "job_visit_members" USING btree ("job_id");--> statement-breakpoint
CREATE UNIQUE INDEX "job_visit_members_active_uq" ON "job_visit_members" USING btree ("visit_id","membership_id") WHERE "job_visit_members"."removed_at" is null;--> statement-breakpoint
CREATE INDEX "job_visit_members_company_member_idx" ON "job_visit_members" USING btree ("company_id","membership_id");--> statement-breakpoint
CREATE INDEX "job_visit_members_visit_idx" ON "job_visit_members" USING btree ("visit_id");--> statement-breakpoint
CREATE INDEX "job_visits_company_start_idx" ON "job_visits" USING btree ("company_id","starts_at");--> statement-breakpoint
CREATE INDEX "job_visits_company_job_idx" ON "job_visits" USING btree ("company_id","job_id");--> statement-breakpoint
CREATE UNIQUE INDEX "job_visits_job_no_uq" ON "job_visits" USING btree ("job_id","visit_no");--> statement-breakpoint
CREATE UNIQUE INDEX "job_visits_installation_uq" ON "job_visits" USING btree ("job_id") WHERE "job_visits"."visit_type" = 'installation' and "job_visits"."status" <> 'cancelled';--> statement-breakpoint
CREATE UNIQUE INDEX "jobs_number_uq" ON "jobs" USING btree ("company_id","job_number");--> statement-breakpoint
CREATE INDEX "jobs_company_external_status_idx" ON "jobs" USING btree ("company_id","external_status") WHERE "jobs"."external_status" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "jobs_sequence_uq" ON "jobs" USING btree ("company_id","job_sequence_no");--> statement-breakpoint
CREATE INDEX "jobs_company_status_idx" ON "jobs" USING btree ("company_id","status");--> statement-breakpoint
CREATE INDEX "jobs_company_installation_idx" ON "jobs" USING btree ("company_id","installation_date");--> statement-breakpoint
CREATE INDEX "jobs_company_status_installation_idx" ON "jobs" USING btree ("company_id","status","installation_date");--> statement-breakpoint
CREATE INDEX "jobs_company_reference_idx" ON "jobs" USING btree ("company_id",lower("reference"));--> statement-breakpoint
CREATE INDEX "jobs_company_site_date_idx" ON "jobs" USING btree ("company_id","site_id","installation_date");--> statement-breakpoint
CREATE INDEX "jobs_customer_idx" ON "jobs" USING btree ("customer_id","created_at");--> statement-breakpoint
CREATE INDEX "jobs_company_reviewer_idx" ON "jobs" USING btree ("company_id","reviewer_membership_id","status") WHERE "jobs"."reviewer_membership_id" is not null;--> statement-breakpoint
CREATE INDEX "jobs_company_account_manager_idx" ON "jobs" USING btree ("company_id","account_manager_membership_id") WHERE "jobs"."account_manager_membership_id" is not null;--> statement-breakpoint
CREATE INDEX "jobs_company_estimate_idx" ON "jobs" USING btree ("company_id","estimated_stcs");--> statement-breakpoint
CREATE INDEX "jobs_company_created_idx" ON "jobs" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE INDEX "jobs_company_partner_idx" ON "jobs" USING btree ("company_id","partner_id") WHERE "jobs"."partner_id" is not null;--> statement-breakpoint
CREATE INDEX "jobs_company_retailer_idx" ON "jobs" USING btree ("company_id","retailer_id") WHERE "jobs"."retailer_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "jobs_create_idempotency_uq" ON "jobs" USING btree ("company_id","create_idempotency_key") WHERE "jobs"."create_idempotency_key" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "jobs_assign_idempotency_uq" ON "jobs" USING btree ("company_id","assign_idempotency_key") WHERE "jobs"."assign_idempotency_key" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "site_pin_history_version_uq" ON "site_pin_history" USING btree ("site_id","version_no");--> statement-breakpoint
CREATE INDEX "site_pin_history_company_idx" ON "site_pin_history" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "site_review_requests_client_uq" ON "site_review_requests" USING btree ("company_id","client_request_id");--> statement-breakpoint
CREATE INDEX "site_review_requests_company_idx" ON "site_review_requests" USING btree ("company_id","server_received_at");--> statement-breakpoint
CREATE INDEX "site_review_requests_job_idx" ON "site_review_requests" USING btree ("job_id","server_received_at");--> statement-breakpoint
CREATE INDEX "site_review_requests_check_in_client_idx" ON "site_review_requests" USING btree ("company_id","check_in_client_id") WHERE "site_review_requests"."check_in_client_id" is not null;--> statement-breakpoint
CREATE INDEX "sites_customer_idx" ON "sites" USING btree ("customer_id");--> statement-breakpoint
CREATE INDEX "sites_company_postcode_idx" ON "sites" USING btree ("company_id","postcode");--> statement-breakpoint
CREATE INDEX "sites_company_suburb_idx" ON "sites" USING btree ("company_id",lower("suburb"));--> statement-breakpoint
CREATE INDEX "sites_company_customer_idx" ON "sites" USING btree ("company_id","customer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "capture_events_client_uq" ON "capture_events" USING btree ("company_id","client_asset_id","event_type");--> statement-breakpoint
CREATE INDEX "capture_events_task_idx" ON "capture_events" USING btree ("job_task_id","server_received_at");--> statement-breakpoint
CREATE UNIQUE INDEX "evidence_assets_idempotency_uq" ON "evidence_assets" USING btree ("company_id","idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "evidence_assets_reference_uq" ON "evidence_assets" USING btree ("company_id","reference");--> statement-breakpoint
CREATE UNIQUE INDEX "evidence_assets_slot_accepted_uq" ON "evidence_assets" USING btree ("job_task_id","slot_no","kind") WHERE "evidence_assets"."review_status" = 'accepted';--> statement-breakpoint
CREATE INDEX "evidence_assets_job_idx" ON "evidence_assets" USING btree ("job_id","created_at");--> statement-breakpoint
CREATE INDEX "evidence_assets_task_slot_idx" ON "evidence_assets" USING btree ("job_task_id","slot_no","server_received_at");--> statement-breakpoint
CREATE INDEX "evidence_assets_attempt_idx" ON "evidence_assets" USING btree ("attempt_id");--> statement-breakpoint
CREATE INDEX "evidence_assets_review_idx" ON "evidence_assets" USING btree ("company_id","review_status","server_received_at");--> statement-breakpoint
CREATE INDEX "evidence_assets_hash_idx" ON "evidence_assets" USING btree ("company_id","sha256");--> statement-breakpoint
CREATE INDEX "evidence_assets_upload_idx" ON "evidence_assets" USING btree ("upload_session_id") WHERE "evidence_assets"."upload_session_id" is not null;--> statement-breakpoint
CREATE INDEX "evidence_assets_recovery_grant_idx" ON "evidence_assets" USING btree ("recovery_grant_id") WHERE "evidence_assets"."recovery_grant_id" is not null;--> statement-breakpoint
CREATE INDEX "evidence_assets_restricted_idx" ON "evidence_assets" USING btree ("company_id","job_id") WHERE "evidence_assets"."restricted_reason" is not null and "evidence_assets"."restricted_released_at" is null;--> statement-breakpoint
CREATE INDEX "evidence_assets_site_review_idx" ON "evidence_assets" USING btree ("site_review_request_id") WHERE "evidence_assets"."site_review_request_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "evidence_export_items_uq" ON "evidence_export_items" USING btree ("export_id","asset_id");--> statement-breakpoint
CREATE INDEX "evidence_export_items_asset_idx" ON "evidence_export_items" USING btree ("company_id","asset_id");--> statement-breakpoint
CREATE UNIQUE INDEX "evidence_exports_idempotency_uq" ON "evidence_exports" USING btree ("company_id","idempotency_key") WHERE "evidence_exports"."idempotency_key" is not null;--> statement-breakpoint
CREATE INDEX "evidence_exports_company_idx" ON "evidence_exports" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE INDEX "evidence_exports_job_idx" ON "evidence_exports" USING btree ("job_id","created_at");--> statement-breakpoint
CREATE INDEX "evidence_exports_expiry_idx" ON "evidence_exports" USING btree ("expires_at") WHERE "evidence_exports"."status" = 'ready';--> statement-breakpoint
CREATE INDEX "evidence_recovery_grants_company_idx" ON "evidence_recovery_grants" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE INDEX "evidence_recovery_grants_device_idx" ON "evidence_recovery_grants" USING btree ("device_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "evidence_recovery_grants_active_uq" ON "evidence_recovery_grants" USING btree ("company_id","user_id","device_id") WHERE "evidence_recovery_grants"."status" = 'active';--> statement-breakpoint
CREATE UNIQUE INDEX "evidence_recovery_grants_idempotency_uq" ON "evidence_recovery_grants" USING btree ("company_id","idempotency_key") WHERE "evidence_recovery_grants"."idempotency_key" is not null;--> statement-breakpoint
CREATE INDEX "evidence_recovery_grants_expiry_idx" ON "evidence_recovery_grants" USING btree ("expires_at") WHERE "evidence_recovery_grants"."status" = 'active';--> statement-breakpoint
CREATE UNIQUE INDEX "review_bulk_decisions_idempotency_uq" ON "review_bulk_decisions" USING btree ("company_id","idempotency_key") WHERE "review_bulk_decisions"."idempotency_key" is not null;--> statement-breakpoint
CREATE INDEX "review_bulk_decisions_company_idx" ON "review_bulk_decisions" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE INDEX "review_bulk_decisions_job_idx" ON "review_bulk_decisions" USING btree ("job_id","created_at");--> statement-breakpoint
CREATE INDEX "review_decisions_job_task_idx" ON "review_decisions" USING btree ("job_task_id") WHERE "review_decisions"."job_task_id" is not null;--> statement-breakpoint
CREATE INDEX "review_decisions_job_idx" ON "review_decisions" USING btree ("job_id","created_at");--> statement-breakpoint
CREATE INDEX "review_decisions_company_idx" ON "review_decisions" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE INDEX "review_decisions_asset_idx" ON "review_decisions" USING btree ("asset_id","created_at") WHERE "review_decisions"."asset_id" is not null;--> statement-breakpoint
CREATE INDEX "review_decisions_serial_idx" ON "review_decisions" USING btree ("serial_record_id","created_at") WHERE "review_decisions"."serial_record_id" is not null;--> statement-breakpoint
CREATE INDEX "review_decisions_issue_idx" ON "review_decisions" USING btree ("issue_id","created_at") WHERE "review_decisions"."issue_id" is not null;--> statement-breakpoint
CREATE INDEX "review_decisions_bulk_idx" ON "review_decisions" USING btree ("bulk_decision_id") WHERE "review_decisions"."bulk_decision_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "review_decisions_idempotency_uq" ON "review_decisions" USING btree ("company_id","idempotency_key") WHERE "review_decisions"."idempotency_key" is not null;--> statement-breakpoint
CREATE INDEX "review_decisions_attempt_idx" ON "review_decisions" USING btree ("attempt_id","created_at") WHERE "review_decisions"."attempt_id" is not null;--> statement-breakpoint
CREATE INDEX "review_decisions_reviewer_idx" ON "review_decisions" USING btree ("company_id","reviewer_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "review_issues_reference_uq" ON "review_issues" USING btree ("company_id","reference");--> statement-breakpoint
CREATE UNIQUE INDEX "review_issues_idempotency_uq" ON "review_issues" USING btree ("company_id","idempotency_key") WHERE "review_issues"."idempotency_key" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "review_issues_active_hold_uq" ON "review_issues" USING btree ("job_task_id") WHERE "review_issues"."kind" = 'hold' and "review_issues"."status" in ('open', 'under_assessment');--> statement-breakpoint
CREATE UNIQUE INDEX "review_issues_site_review_uq" ON "review_issues" USING btree ("site_review_request_id") WHERE "review_issues"."site_review_request_id" is not null;--> statement-breakpoint
CREATE INDEX "review_issues_job_idx" ON "review_issues" USING btree ("job_id","status");--> statement-breakpoint
CREATE INDEX "review_issues_job_version_idx" ON "review_issues" USING btree ("job_id","job_version");--> statement-breakpoint
CREATE INDEX "review_issues_owner_idx" ON "review_issues" USING btree ("owner_membership_id","status");--> statement-breakpoint
CREATE INDEX "review_issues_company_status_idx" ON "review_issues" USING btree ("company_id","status","due_at");--> statement-breakpoint
CREATE INDEX "review_issues_task_idx" ON "review_issues" USING btree ("job_task_id","status") WHERE "review_issues"."job_task_id" is not null;--> statement-breakpoint
CREATE INDEX "review_issues_reviewer_idx" ON "review_issues" USING btree ("reviewer_membership_id","status") WHERE "review_issues"."reviewer_membership_id" is not null;--> statement-breakpoint
CREATE INDEX "review_issues_escalated_from_idx" ON "review_issues" USING btree ("escalated_from_issue_id") WHERE "review_issues"."escalated_from_issue_id" is not null;--> statement-breakpoint
CREATE INDEX "review_issues_due_idx" ON "review_issues" USING btree ("due_at") WHERE "review_issues"."status" in ('open', 'resubmitted', 'under_assessment') and "review_issues"."due_at" is not null;--> statement-breakpoint
CREATE INDEX "review_issues_signature_request_idx" ON "review_issues" USING btree ("signature_request_id") WHERE "review_issues"."signature_request_id" is not null;--> statement-breakpoint
CREATE INDEX "review_queue_items_job_task_idx" ON "review_queue_items" USING btree ("job_task_id") WHERE "review_queue_items"."job_task_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "review_queue_items_open_uq" ON "review_queue_items" USING btree ("source_type","source_id","item_type") WHERE "review_queue_items"."status" = 'open';--> statement-breakpoint
CREATE INDEX "review_queue_items_queue_idx" ON "review_queue_items" USING btree ("company_id","status","blocking","waiting_since");--> statement-breakpoint
CREATE INDEX "review_queue_items_reviewer_idx" ON "review_queue_items" USING btree ("reviewer_membership_id","status") WHERE "review_queue_items"."reviewer_membership_id" is not null;--> statement-breakpoint
CREATE INDEX "review_queue_items_job_idx" ON "review_queue_items" USING btree ("job_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "serial_records_job_serial_uq" ON "serial_records" USING btree ("job_id","product_id","normalized_serial") WHERE "serial_records"."status" in ('pending_review', 'accepted', 'returned', 'on_hold');--> statement-breakpoint
CREATE UNIQUE INDEX "serial_records_slot_uq" ON "serial_records" USING btree ("job_task_id","slot_no") WHERE "serial_records"."status" in ('pending_review', 'accepted', 'returned', 'on_hold');--> statement-breakpoint
CREATE UNIQUE INDEX "serial_records_idempotency_uq" ON "serial_records" USING btree ("company_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "serial_records_lookup_idx" ON "serial_records" USING btree ("company_id","product_id","normalized_serial");--> statement-breakpoint
CREATE INDEX "serial_records_product_serial_idx" ON "serial_records" USING btree ("product_id","normalized_serial") WHERE "serial_records"."status" in ('pending_review', 'accepted', 'returned', 'on_hold');--> statement-breakpoint
CREATE INDEX "serial_records_attempt_idx" ON "serial_records" USING btree ("attempt_id");--> statement-breakpoint
CREATE INDEX "serial_records_task_slot_idx" ON "serial_records" USING btree ("job_task_id","slot_no","server_received_at");--> statement-breakpoint
CREATE INDEX "serial_records_equipment_idx" ON "serial_records" USING btree ("job_equipment_id","status");--> statement-breakpoint
CREATE INDEX "serial_records_review_idx" ON "serial_records" USING btree ("company_id","status","server_received_at");--> statement-breakpoint
CREATE UNIQUE INDEX "task_attempt_items_asset_uq" ON "task_attempt_items" USING btree ("attempt_id","asset_id") WHERE "task_attempt_items"."asset_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "task_attempt_items_serial_uq" ON "task_attempt_items" USING btree ("attempt_id","serial_record_id") WHERE "task_attempt_items"."serial_record_id" is not null;--> statement-breakpoint
CREATE INDEX "task_attempt_items_company_idx" ON "task_attempt_items" USING btree ("company_id","job_id");--> statement-breakpoint
CREATE INDEX "task_attempt_items_attempt_idx" ON "task_attempt_items" USING btree ("attempt_id","slot_no");--> statement-breakpoint
CREATE UNIQUE INDEX "task_attempts_no_uq" ON "task_attempts" USING btree ("job_task_id","attempt_no");--> statement-breakpoint
CREATE UNIQUE INDEX "task_attempts_idempotency_uq" ON "task_attempts" USING btree ("company_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "task_attempts_job_idx" ON "task_attempts" USING btree ("job_id");--> statement-breakpoint
CREATE INDEX "task_attempts_review_idx" ON "task_attempts" USING btree ("company_id","status","received_at");--> statement-breakpoint
CREATE INDEX "task_attempts_issue_idx" ON "task_attempts" USING btree ("issue_id") WHERE "task_attempts"."issue_id" is not null;--> statement-breakpoint
CREATE INDEX "task_attempts_reviewer_idx" ON "task_attempts" USING btree ("reviewer_membership_id","status") WHERE "task_attempts"."reviewer_membership_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "upload_session_parts_no_uq" ON "upload_session_parts" USING btree ("upload_session_id","part_no");--> statement-breakpoint
CREATE INDEX "upload_session_parts_company_idx" ON "upload_session_parts" USING btree ("company_id","received_at");--> statement-breakpoint
CREATE INDEX "upload_sessions_user_idx" ON "upload_sessions" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "upload_sessions_idempotency_uq" ON "upload_sessions" USING btree ("company_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "upload_sessions_job_idx" ON "upload_sessions" USING btree ("job_id","created_at") WHERE "upload_sessions"."job_id" is not null;--> statement-breakpoint
CREATE INDEX "upload_sessions_expiry_idx" ON "upload_sessions" USING btree ("expires_at") WHERE "upload_sessions"."status" = 'open';--> statement-breakpoint
CREATE INDEX "upload_sessions_recovery_idx" ON "upload_sessions" USING btree ("recovery_grant_id") WHERE "upload_sessions"."recovery_grant_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "job_declarations_version_uq" ON "job_declarations" USING btree ("job_id","role","version_no");--> statement-breakpoint
CREATE UNIQUE INDEX "job_declarations_one_current_uq" ON "job_declarations" USING btree ("job_id","role") WHERE "job_declarations"."status" = 'current';--> statement-breakpoint
CREATE INDEX "job_declarations_company_idx" ON "job_declarations" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "job_documents_series_version_uq" ON "job_documents" USING btree ("series_id","version_no");--> statement-breakpoint
CREATE UNIQUE INDEX "job_documents_default_uq" ON "job_documents" USING btree ("job_id","doc_type") WHERE "job_documents"."is_default";--> statement-breakpoint
CREATE UNIQUE INDEX "job_documents_file_uq" ON "job_documents" USING btree ("job_id","sha256");--> statement-breakpoint
CREATE UNIQUE INDEX "job_documents_client_id_uq" ON "job_documents" USING btree ("company_id","client_document_id") WHERE "job_documents"."client_document_id" is not null;--> statement-breakpoint
CREATE INDEX "job_documents_company_idx" ON "job_documents" USING btree ("company_id","uploaded_at");--> statement-breakpoint
CREATE INDEX "job_documents_company_review_idx" ON "job_documents" USING btree ("company_id","doc_type","review_status");--> statement-breakpoint
CREATE INDEX "job_documents_job_idx" ON "job_documents" USING btree ("job_id","doc_type","uploaded_at");--> statement-breakpoint
CREATE INDEX "job_documents_scan_idx" ON "job_documents" USING btree ("scan_status","uploaded_at") WHERE "job_documents"."scan_status" in ('pending', 'failed');--> statement-breakpoint
CREATE UNIQUE INDEX "report_exports_version_uq" ON "report_exports" USING btree ("job_id","kind","version_no");--> statement-breakpoint
CREATE UNIQUE INDEX "report_exports_job_version_uq" ON "report_exports" USING btree ("job_id","job_version") WHERE "report_exports"."kind" = 'evidence_pack' and "report_exports"."status" <> 'superseded';--> statement-breakpoint
CREATE UNIQUE INDEX "report_exports_billing_event_uq" ON "report_exports" USING btree ("billing_event_id") WHERE "report_exports"."kind" = 'evidence_pack' and "report_exports"."status" <> 'superseded';--> statement-breakpoint
CREATE UNIQUE INDEX "report_exports_idempotency_uq" ON "report_exports" USING btree ("company_id","idempotency_key") WHERE "report_exports"."idempotency_key" is not null;--> statement-breakpoint
CREATE INDEX "report_exports_company_idx" ON "report_exports" USING btree ("company_id","requested_at");--> statement-breakpoint
CREATE INDEX "report_exports_job_idx" ON "report_exports" USING btree ("job_id","kind","version_no");--> statement-breakpoint
CREATE INDEX "report_exports_pending_idx" ON "report_exports" USING btree ("status","requested_at") WHERE "report_exports"."status" in ('queued', 'generating');--> statement-breakpoint
CREATE INDEX "signature_order_exceptions_job_idx" ON "signature_order_exceptions" USING btree ("job_id","requested_at");--> statement-breakpoint
CREATE INDEX "signature_order_exceptions_company_status_idx" ON "signature_order_exceptions" USING btree ("company_id","status","requested_at");--> statement-breakpoint
CREATE UNIQUE INDEX "signature_order_exceptions_open_uq" ON "signature_order_exceptions" USING btree ("signature_request_id") WHERE "signature_order_exceptions"."status" in ('pending', 'approved');--> statement-breakpoint
CREATE UNIQUE INDEX "signature_order_exceptions_idempotency_uq" ON "signature_order_exceptions" USING btree ("company_id","idempotency_key") WHERE "signature_order_exceptions"."idempotency_key" is not null;--> statement-breakpoint
CREATE INDEX "signature_requests_job_idx" ON "signature_requests" USING btree ("job_id","signer_role");--> statement-breakpoint
CREATE INDEX "signature_requests_company_status_idx" ON "signature_requests" USING btree ("company_id","status","expires_at");--> statement-breakpoint
CREATE INDEX "signature_requests_signer_idx" ON "signature_requests" USING btree ("company_id","signer_user_id","status") WHERE "signature_requests"."signer_user_id" is not null;--> statement-breakpoint
CREATE INDEX "signature_requests_declaration_idx" ON "signature_requests" USING btree ("job_declaration_id");--> statement-breakpoint
CREATE UNIQUE INDEX "signature_requests_signer_uq" ON "signature_requests" USING btree ("job_declaration_id",coalesce("signer_user_id", "customer_id")) WHERE "signature_requests"."status" not in ('invalidated', 'cancelled', 'not_required');--> statement-breakpoint
CREATE INDEX "signatures_job_declaration_idx" ON "signatures" USING btree ("job_declaration_id") WHERE "signatures"."job_declaration_id" is not null;--> statement-breakpoint
CREATE INDEX "signatures_job_idx" ON "signatures" USING btree ("job_id");--> statement-breakpoint
CREATE INDEX "signatures_company_idx" ON "signatures" USING btree ("company_id","signed_at");--> statement-breakpoint
CREATE UNIQUE INDEX "signatures_request_uq" ON "signatures" USING btree ("signature_request_id");--> statement-breakpoint
CREATE UNIQUE INDEX "signatures_client_id_uq" ON "signatures" USING btree ("company_id","client_signature_id") WHERE "signatures"."client_signature_id" is not null;--> statement-breakpoint
CREATE INDEX "signing_renewal_requests_company_idx" ON "signing_renewal_requests" USING btree ("company_id","requested_at");--> statement-breakpoint
CREATE INDEX "signing_renewal_requests_token_idx" ON "signing_renewal_requests" USING btree ("token_hash","requested_at");--> statement-breakpoint
CREATE INDEX "signing_renewal_requests_ip_idx" ON "signing_renewal_requests" USING btree ("ip_hash","requested_at") WHERE "signing_renewal_requests"."ip_hash" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "signing_tokens_hash_uq" ON "signing_tokens" USING btree ("token_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "signing_tokens_session_uq" ON "signing_tokens" USING btree ("session_hash") WHERE "signing_tokens"."session_hash" is not null;--> statement-breakpoint
CREATE INDEX "signing_tokens_request_idx" ON "signing_tokens" USING btree ("signature_request_id","created_at");--> statement-breakpoint
CREATE INDEX "signing_tokens_company_idx" ON "signing_tokens" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE INDEX "signing_tokens_expiry_idx" ON "signing_tokens" USING btree ("expires_at") WHERE "signing_tokens"."used_at" is null and "signing_tokens"."revoked_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "signing_tokens_one_live_uq" ON "signing_tokens" USING btree ("signature_request_id") WHERE "signing_tokens"."used_at" is null and "signing_tokens"."revoked_at" is null and "signing_tokens"."mode" <> 'preview';--> statement-breakpoint
CREATE UNIQUE INDEX "signing_tokens_idempotency_uq" ON "signing_tokens" USING btree ("company_id","idempotency_key") WHERE "signing_tokens"."idempotency_key" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "stc_estimate_components_uq" ON "stc_estimate_components" USING btree ("estimate_id","component");--> statement-breakpoint
CREATE INDEX "stc_estimate_components_company_idx" ON "stc_estimate_components" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE INDEX "stc_estimate_components_rule_idx" ON "stc_estimate_components" USING btree ("rule_version_id") WHERE "stc_estimate_components"."rule_version_id" is not null;--> statement-breakpoint
CREATE INDEX "stc_estimates_job_idx" ON "stc_estimates" USING btree ("job_id","calculated_at");--> statement-breakpoint
CREATE INDEX "stc_estimates_company_idx" ON "stc_estimates" USING btree ("company_id","calculated_at");--> statement-breakpoint
CREATE INDEX "stc_estimates_company_kind_idx" ON "stc_estimates" USING btree ("company_id","kind","status");--> statement-breakpoint
CREATE UNIQUE INDEX "stc_estimates_snapshot_uq" ON "stc_estimates" USING btree ("job_id","snapshot_no") WHERE "stc_estimates"."kind" = 'job';--> statement-breakpoint
CREATE UNIQUE INDEX "stc_estimates_one_live_uq" ON "stc_estimates" USING btree ("job_id") WHERE "stc_estimates"."kind" = 'job' and "stc_estimates"."status" not in ('superseded', 'pending_review', 'rejected');--> statement-breakpoint
CREATE UNIQUE INDEX "stc_estimates_one_pending_uq" ON "stc_estimates" USING btree ("job_id") WHERE "stc_estimates"."kind" = 'job' and "stc_estimates"."status" = 'pending_review';--> statement-breakpoint
CREATE UNIQUE INDEX "audit_logs_seq_uq" ON "audit_logs" USING btree ("seq");--> statement-breakpoint
CREATE INDEX "audit_logs_company_idx" ON "audit_logs" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE INDEX "audit_logs_support_grant_idx" ON "audit_logs" USING btree ("support_grant_id") WHERE "audit_logs"."support_grant_id" is not null;--> statement-breakpoint
CREATE INDEX "audit_logs_job_idx" ON "audit_logs" USING btree ("job_id","created_at");--> statement-breakpoint
CREATE INDEX "audit_logs_entity_idx" ON "audit_logs" USING btree ("entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "audit_logs_created_idx" ON "audit_logs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "audit_logs_module_idx" ON "audit_logs" USING btree ("module","created_at");--> statement-breakpoint
CREATE INDEX "audit_logs_actor_idx" ON "audit_logs" USING btree ("actor_user_id","created_at");--> statement-breakpoint
CREATE INDEX "audit_logs_correlation_idx" ON "audit_logs" USING btree ("correlation_id") WHERE "audit_logs"."correlation_id" is not null;--> statement-breakpoint
CREATE INDEX "audit_logs_reference_idx" ON "audit_logs" USING btree ("reference_display") WHERE "audit_logs"."reference_display" is not null;--> statement-breakpoint
CREATE INDEX "data_exports_company_idx" ON "data_exports" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE INDEX "data_exports_requester_idx" ON "data_exports" USING btree ("requested_by","created_at");--> statement-breakpoint
CREATE INDEX "data_exports_pending_idx" ON "data_exports" USING btree ("status","created_at") WHERE "data_exports"."status" in ('queued', 'building');--> statement-breakpoint
CREATE UNIQUE INDEX "data_exports_idempotency_uq" ON "data_exports" USING btree ("requested_by","idempotency_key") WHERE "data_exports"."idempotency_key" is not null;--> statement-breakpoint
CREATE INDEX "file_access_log_support_grant_idx" ON "file_access_log" USING btree ("support_grant_id") WHERE "file_access_log"."support_grant_id" is not null;--> statement-breakpoint
CREATE INDEX "file_access_log_company_idx" ON "file_access_log" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE INDEX "file_access_log_resource_idx" ON "file_access_log" USING btree ("resource_type","resource_id");--> statement-breakpoint
CREATE INDEX "file_access_log_job_idx" ON "file_access_log" USING btree ("job_id","created_at") WHERE "file_access_log"."job_id" is not null;--> statement-breakpoint
CREATE INDEX "file_scans_source_idx" ON "file_scans" USING btree ("source_type","source_id","created_at");--> statement-breakpoint
CREATE INDEX "file_scans_company_idx" ON "file_scans" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE INDEX "file_scans_verdict_idx" ON "file_scans" USING btree ("verdict","created_at");--> statement-breakpoint
CREATE INDEX "integration_health_checks_kind_idx" ON "integration_health_checks" USING btree ("kind","checked_at");--> statement-breakpoint
CREATE INDEX "job_runs_name_idx" ON "job_runs" USING btree ("name","started_at");--> statement-breakpoint
CREATE INDEX "job_runs_status_idx" ON "job_runs" USING btree ("status","started_at") WHERE "job_runs"."status" <> 'succeeded';--> statement-breakpoint
CREATE UNIQUE INDEX "job_types_label_uq" ON "job_types" USING btree (lower("label"));--> statement-breakpoint
CREATE INDEX "location_access_log_company_idx" ON "location_access_log" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE INDEX "location_access_log_job_idx" ON "location_access_log" USING btree ("job_id","created_at") WHERE "location_access_log"."job_id" is not null;--> statement-breakpoint
CREATE INDEX "location_access_log_subject_idx" ON "location_access_log" USING btree ("subject_type","subject_id") WHERE "location_access_log"."subject_id" is not null;--> statement-breakpoint
CREATE INDEX "location_access_log_support_grant_idx" ON "location_access_log" USING btree ("support_grant_id") WHERE "location_access_log"."support_grant_id" is not null;--> statement-breakpoint
CREATE INDEX "location_access_log_user_idx" ON "location_access_log" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "message_deliveries_reference_uq" ON "message_deliveries" USING btree ("reference");--> statement-breakpoint
CREATE UNIQUE INDEX "message_deliveries_dedupe_uq" ON "message_deliveries" USING btree ("dedupe_key") WHERE "message_deliveries"."dedupe_key" is not null;--> statement-breakpoint
CREATE INDEX "message_deliveries_provider_message_idx" ON "message_deliveries" USING btree ("provider","provider_message_id") WHERE "message_deliveries"."provider_message_id" is not null;--> statement-breakpoint
CREATE INDEX "message_deliveries_status_idx" ON "message_deliveries" USING btree ("status","queued_at");--> statement-breakpoint
CREATE INDEX "message_deliveries_due_idx" ON "message_deliveries" USING btree ("next_attempt_at") WHERE "message_deliveries"."status" in ('queued', 'retry');--> statement-breakpoint
CREATE INDEX "message_deliveries_company_idx" ON "message_deliveries" USING btree ("company_id","queued_at");--> statement-breakpoint
CREATE INDEX "message_deliveries_trigger_idx" ON "message_deliveries" USING btree ("trigger_key","queued_at");--> statement-breakpoint
CREATE INDEX "message_deliveries_related_idx" ON "message_deliveries" USING btree ("related_entity_type","related_entity_id") WHERE "message_deliveries"."related_entity_id" is not null;--> statement-breakpoint
CREATE INDEX "message_deliveries_token_idx" ON "message_deliveries" USING btree ("signing_token_id") WHERE "message_deliveries"."signing_token_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "message_template_versions_no_uq" ON "message_template_versions" USING btree ("template_id","version_no");--> statement-breakpoint
CREATE UNIQUE INDEX "message_template_versions_one_published_uq" ON "message_template_versions" USING btree ("template_id") WHERE "message_template_versions"."status" = 'published';--> statement-breakpoint
CREATE UNIQUE INDEX "message_template_versions_one_draft_uq" ON "message_template_versions" USING btree ("template_id") WHERE "message_template_versions"."status" = 'draft';--> statement-breakpoint
CREATE UNIQUE INDEX "notification_policies_event_uq" ON "notification_policies" USING btree ("company_id","event_key");--> statement-breakpoint
CREATE INDEX "notifications_user_idx" ON "notifications" USING btree ("user_id","read_at","created_at");--> statement-breakpoint
CREATE INDEX "notifications_user_category_idx" ON "notifications" USING btree ("user_id","company_id","category","created_at");--> statement-breakpoint
CREATE INDEX "notifications_unread_idx" ON "notifications" USING btree ("user_id","company_id","category") WHERE "notifications"."read_at" is null and "notifications"."archived_at" is null;--> statement-breakpoint
CREATE INDEX "notifications_company_idx" ON "notifications" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE INDEX "notifications_entity_idx" ON "notifications" USING btree ("entity_type","entity_id") WHERE "notifications"."entity_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "notifications_dedupe_uq" ON "notifications" USING btree ("user_id","dedupe_key") WHERE "notifications"."dedupe_key" is not null;--> statement-breakpoint
CREATE INDEX "outbox_events_pending_idx" ON "outbox_events" USING btree ("status","available_at");--> statement-breakpoint
CREATE INDEX "outbox_events_topic_idx" ON "outbox_events" USING btree ("topic","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "outbox_events_dedupe_uq" ON "outbox_events" USING btree ("dedupe_key") WHERE "outbox_events"."dedupe_key" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "pilot_measure_baselines_one_approved_uq" ON "pilot_measure_baselines" USING btree ("measure",coalesce("dimension", ''),coalesce("company_id", '00000000-0000-0000-0000-000000000000'::uuid)) WHERE "pilot_measure_baselines"."status" = 'approved';--> statement-breakpoint
CREATE INDEX "pilot_measure_baselines_company_idx" ON "pilot_measure_baselines" USING btree ("company_id","measure");--> statement-breakpoint
CREATE INDEX "pilot_measure_baselines_status_idx" ON "pilot_measure_baselines" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "platform_settings_category_idx" ON "platform_settings" USING btree ("category","key");--> statement-breakpoint
CREATE UNIQUE INDEX "quarantined_files_open_uq" ON "quarantined_files" USING btree ("source_type","source_id") WHERE "quarantined_files"."status" = 'quarantined';--> statement-breakpoint
CREATE INDEX "quarantined_files_company_idx" ON "quarantined_files" USING btree ("company_id","status","quarantined_at");--> statement-breakpoint
CREATE UNIQUE INDEX "release_readiness_decisions_round_uq" ON "release_readiness_decisions" USING btree ("item_id","submission_no");--> statement-breakpoint
CREATE INDEX "release_readiness_decisions_decider_idx" ON "release_readiness_decisions" USING btree ("decided_by","decided_at");--> statement-breakpoint
CREATE UNIQUE INDEX "release_readiness_items_reference_uq" ON "release_readiness_items" USING btree ("reference");--> statement-breakpoint
CREATE INDEX "release_readiness_items_gate_idx" ON "release_readiness_items" USING btree ("gate","status") WHERE "release_readiness_items"."gate" is not null;--> statement-breakpoint
CREATE INDEX "release_readiness_items_subject_idx" ON "release_readiness_items" USING btree ("subject_type","subject_id") WHERE "release_readiness_items"."subject_id" is not null;--> statement-breakpoint
CREATE INDEX "release_readiness_items_status_idx" ON "release_readiness_items" USING btree ("status","updated_at");--> statement-breakpoint
CREATE INDEX "release_readiness_items_kind_idx" ON "release_readiness_items" USING btree ("kind","status");--> statement-breakpoint
CREATE UNIQUE INDEX "reminder_dispatches_once_uq" ON "reminder_dispatches" USING btree ("trigger_key","subject_type","subject_id","occurrence","sequence_no",coalesce("recipient_user_id", '00000000-0000-0000-0000-000000000000'::uuid));--> statement-breakpoint
CREATE INDEX "reminder_dispatches_company_idx" ON "reminder_dispatches" USING btree ("company_id","sent_at");--> statement-breakpoint
CREATE INDEX "reminder_dispatches_subject_idx" ON "reminder_dispatches" USING btree ("subject_id","trigger_key","sent_at");--> statement-breakpoint
CREATE UNIQUE INDEX "terms_acceptances_user_document_uq" ON "terms_acceptances" USING btree ("user_id","terms_document_id");--> statement-breakpoint
CREATE UNIQUE INDEX "terms_acceptances_client_request_uq" ON "terms_acceptances" USING btree ("user_id","client_request_id") WHERE "terms_acceptances"."client_request_id" is not null;--> statement-breakpoint
CREATE INDEX "terms_acceptances_document_idx" ON "terms_acceptances" USING btree ("terms_document_id","accepted_at");--> statement-breakpoint
CREATE INDEX "terms_acceptances_company_idx" ON "terms_acceptances" USING btree ("company_id","accepted_at") WHERE "terms_acceptances"."company_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "terms_documents_no_uq" ON "terms_documents" USING btree ("kind","audience","version_no");--> statement-breakpoint
CREATE UNIQUE INDEX "terms_documents_one_published_uq" ON "terms_documents" USING btree ("kind","audience") WHERE "terms_documents"."status" = 'published';--> statement-breakpoint
CREATE UNIQUE INDEX "terms_documents_one_draft_uq" ON "terms_documents" USING btree ("kind","audience") WHERE "terms_documents"."status" = 'draft';--> statement-breakpoint
CREATE UNIQUE INDEX "lawful_access_log_reference_uq" ON "lawful_access_log" USING btree ("company_id","reference");--> statement-breakpoint
CREATE INDEX "lawful_access_log_company_idx" ON "lawful_access_log" USING btree ("company_id","disclosed_on");--> statement-breakpoint
CREATE UNIQUE INDEX "legal_holds_reference_uq" ON "legal_holds" USING btree ("company_id","reference");--> statement-breakpoint
CREATE INDEX "legal_holds_company_idx" ON "legal_holds" USING btree ("company_id","placed_at");--> statement-breakpoint
CREATE INDEX "legal_holds_customer_active_idx" ON "legal_holds" USING btree ("customer_id") WHERE "legal_holds"."released_at" is null;--> statement-breakpoint
CREATE INDEX "legal_holds_job_active_idx" ON "legal_holds" USING btree ("job_id") WHERE "legal_holds"."released_at" is null;--> statement-breakpoint
CREATE INDEX "privacy_request_events_request_idx" ON "privacy_request_events" USING btree ("request_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "privacy_requests_reference_uq" ON "privacy_requests" USING btree ("company_id","reference");--> statement-breakpoint
CREATE INDEX "privacy_requests_company_idx" ON "privacy_requests" USING btree ("company_id","status","received_at");--> statement-breakpoint
CREATE INDEX "privacy_requests_customer_idx" ON "privacy_requests" USING btree ("customer_id","received_at");--> statement-breakpoint
CREATE INDEX "privacy_requests_package_idx" ON "privacy_requests" USING btree ("package_expires_at") WHERE "privacy_requests"."package_storage_key" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "privacy_requests_open_uq" ON "privacy_requests" USING btree ("customer_id","kind") WHERE "privacy_requests"."status" in ('received', 'awaiting_approval', 'approved');--> statement-breakpoint
CREATE UNIQUE INDEX "idempotency_keys_scope_key_uq" ON "idempotency_keys" USING btree ("scope","key");--> statement-breakpoint
CREATE INDEX "idempotency_keys_expires_idx" ON "idempotency_keys" USING btree ("expires_at");