-- Application role for row-level security (BRD p14: tenant isolation is enforced
-- by service-level scoping AND by the database).
--
-- Table owners and superusers bypass RLS unless they switch role. The API runs
-- every scoped transaction as `SET LOCAL ROLE solara_app` (see
-- backend/src/database/db.service.ts, DATABASE_APP_ROLE), so policies apply even
-- when the connection user owns the schema (PGlite, local Postgres, single-user
-- deployments). solara_app cannot log in, cannot bypass RLS and owns nothing.
--
-- Managed databases whose migration user lacks CREATEROLE: create the role once
-- as an administrator (CREATE ROLE solara_app NOLOGIN NOBYPASSRLS; GRANT
-- solara_app TO <migration user>;) and this migration only refreshes grants.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'solara_app') THEN
    CREATE ROLE solara_app NOLOGIN NOBYPASSRLS NOINHERIT;
  END IF;
END
$$;
--> statement-breakpoint
DO $$
BEGIN
  IF NOT pg_has_role(current_user, 'solara_app', 'MEMBER') THEN
    EXECUTE format('GRANT solara_app TO %I', current_user);
  END IF;
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'Could not grant solara_app to %; an administrator must run: GRANT solara_app TO %;', current_user, current_user;
END
$$;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO solara_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO solara_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO solara_app;
--> statement-breakpoint
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO solara_app;
--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO solara_app;
--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO solara_app;
--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO solara_app;
--> statement-breakpoint
-- The migration journal stays private to the migration user.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'drizzle') THEN
    REVOKE ALL ON SCHEMA drizzle FROM solara_app;
  END IF;
END
$$;
