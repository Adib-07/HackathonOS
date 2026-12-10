-- Idempotent: safe to re-run if the column was added out-of-band
-- (e.g. by a prior drizzle-push) before this migration was tracked.
ALTER TABLE "research_gaps"
  ADD COLUMN IF NOT EXISTS "support_level" text DEFAULT 'MISSING' NOT NULL;
--> statement-breakpoint
