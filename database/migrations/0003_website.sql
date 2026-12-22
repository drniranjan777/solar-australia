CREATE TABLE "company_signups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"confirmed_at" timestamp with time zone,
	"created_company_id" uuid,
	"legal_name" text NOT NULL,
	"trading_name" text NOT NULL,
	"abn" text NOT NULL,
	"abn_verified" boolean DEFAULT false NOT NULL,
	"address_line" text NOT NULL,
	"suburb" text NOT NULL,
	"state" text NOT NULL,
	"postcode" text NOT NULL,
	"business_type" text NOT NULL,
	"jobs_per_month" text NOT NULL,
	"installs" jsonb NOT NULL,
	"first_name" text NOT NULL,
	"last_name" text NOT NULL,
	"email" text NOT NULL,
	"mobile" text NOT NULL,
	"role" text NOT NULL,
	"password_hash" text,
	"accepted_terms" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"ip" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "company_signups_confirmed_ck" CHECK (("company_signups"."confirmed_at" is null) = ("company_signups"."created_company_id" is null)),
	CONSTRAINT "company_signups_abn_ck" CHECK ("company_signups"."abn" ~ '^[0-9]{11}$'),
	CONSTRAINT "company_signups_business_type_enum" CHECK ("company_signups"."business_type" in ('installer', 'retailer', 'electrical_contractor', 'builder', 'stc_agent', 'other')),
	CONSTRAINT "company_signups_jobs_per_month_enum" CHECK ("company_signups"."jobs_per_month" in ('under_20', '20_50', '51_100', 'over_100')),
	CONSTRAINT "company_signups_role_enum" CHECK ("company_signups"."role" in ('owner', 'operations_manager', 'office_administrator', 'compliance_manager', 'other'))
);
--> statement-breakpoint
CREATE TABLE "website_enquiries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"full_name" text NOT NULL,
	"email" text NOT NULL,
	"phone" text,
	"message" text,
	"status" text DEFAULT 'new' NOT NULL,
	"handled_by" uuid,
	"handled_at" timestamp with time zone,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"row_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "website_enquiries_handled_ck" CHECK (("website_enquiries"."status" = 'handled') = ("website_enquiries"."handled_at" is not null)),
	CONSTRAINT "website_enquiries_kind_enum" CHECK ("website_enquiries"."kind" in ('demo', 'contact')),
	CONSTRAINT "website_enquiries_status_enum" CHECK ("website_enquiries"."status" in ('new', 'handled'))
);
--> statement-breakpoint
ALTER TABLE "auth_throttles" DROP CONSTRAINT "auth_throttles_scope_enum";--> statement-breakpoint
ALTER TABLE "auth_tokens" DROP CONSTRAINT "auth_tokens_purpose_enum";--> statement-breakpoint
ALTER TABLE "auth_tokens" DROP CONSTRAINT "auth_tokens_client_app_enum";--> statement-breakpoint
ALTER TABLE "company_signups" ADD CONSTRAINT "company_signups_created_company_id_companies_id_fk" FOREIGN KEY ("created_company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "website_enquiries" ADD CONSTRAINT "website_enquiries_handled_by_users_id_fk" FOREIGN KEY ("handled_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "company_signups_token_uq" ON "company_signups" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "company_signups_created_idx" ON "company_signups" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "company_signups_email_idx" ON "company_signups" USING btree ("email");--> statement-breakpoint
CREATE INDEX "website_enquiries_status_idx" ON "website_enquiries" USING btree ("status","created_at");--> statement-breakpoint
ALTER TABLE "auth_throttles" ADD CONSTRAINT "auth_throttles_scope_enum" CHECK ("auth_throttles"."scope" in ('sign_in_device', 'sign_in_ip', 'invitation_ip', 'password_reset', 'step_up', 'sign_in_login', 'invitation_device', 'sms_send', 'password_check', 'sign_in_link', 'website_form'));--> statement-breakpoint
ALTER TABLE "auth_tokens" ADD CONSTRAINT "auth_tokens_purpose_enum" CHECK ("auth_tokens"."purpose" in ('invitation', 'platform_invitation', 'password_reset', 'sign_in_link', 'mfa_challenge', 'company_selection', 'handoff', 'mfa_enrolment', 'recovery_email_verification', 'email_change'));--> statement-breakpoint
ALTER TABLE "auth_tokens" ADD CONSTRAINT "auth_tokens_client_app_enum" CHECK ("auth_tokens"."client_app" in ('super-admin', 'company-admin', 'website'));--> statement-breakpoint
-- Public website tables: platform and system scope only (helpers from 0001_security_policies).
SELECT apply_platform_only_rls('company_signups');--> statement-breakpoint
SELECT apply_platform_only_rls('website_enquiries');--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "company_signups", "website_enquiries" TO solara_app;
