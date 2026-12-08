-- Idempotent: safe to re-run if tables/columns were created out-of-band
-- (e.g. by a prior drizzle-push) before this migration was tracked.
CREATE TABLE IF NOT EXISTS "competition_members" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"competition_id" uuid NOT NULL,
	"user_id" text,
	"invited_email" text,
	"role" text DEFAULT 'member' NOT NULL,
	"status" text DEFAULT 'invited' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "competition_members_role_check" CHECK (role = ANY (ARRAY['owner'::text, 'lead'::text, 'backend'::text, 'frontend'::text, 'designer'::text, 'pitch'::text, 'member'::text, 'viewer'::text]))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "competition_invites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"competition_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"role" text DEFAULT 'member' NOT NULL,
	"expires_at" timestamp with time zone,
	"max_uses" integer DEFAULT 1 NOT NULL,
	"uses" integer DEFAULT 0 NOT NULL,
	"revoked_at" timestamp with time zone,
	"rejected_at" timestamp with time zone,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "share_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"competition_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"scope" text DEFAULT 'read_only_plan' NOT NULL,
	"member_id" uuid,
	"expires_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "competition_members" ADD CONSTRAINT "competition_members_competition_id_competitions_id_fk" FOREIGN KEY ("competition_id") REFERENCES "public"."competitions"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "competition_invites" ADD CONSTRAINT "competition_invites_competition_id_competitions_id_fk" FOREIGN KEY ("competition_id") REFERENCES "public"."competitions"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "share_links" ADD CONSTRAINT "share_links_competition_id_competitions_id_fk" FOREIGN KEY ("competition_id") REFERENCES "public"."competitions"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "share_links" ADD CONSTRAINT "share_links_member_id_competition_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."competition_members"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "competition_members_competition_idx" ON "competition_members" USING btree ("competition_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "competition_members_user_idx" ON "competition_members" USING btree ("user_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "competition_invites_competition_idx" ON "competition_invites" USING btree ("competition_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "competition_invites_token_hash_idx" ON "competition_invites" USING btree ("token_hash");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "share_links_competition_idx" ON "share_links" USING btree ("competition_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "share_links_token_hash_idx" ON "share_links" USING btree ("token_hash");
--> statement-breakpoint
ALTER TABLE "competition_invites" ADD COLUMN IF NOT EXISTS "rejected_at" timestamp with time zone;
