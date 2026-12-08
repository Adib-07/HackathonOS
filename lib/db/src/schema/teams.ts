import { sql } from "drizzle-orm";
import { createInsertSchema } from "drizzle-zod";
import {
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { z } from "zod/v4";
import { competitionsTable } from "./competitions";

/**
 * Team collaboration tables for a competition.
 *
 * These tables let a competition's owner invite members, assign roles, and
 * create share links. Access is enforced by the API layer: a user has access
 * to a competition when they are the owner OR an active member in
 * competition_members.
 */

export const MEMBER_ROLES = [
  "owner",
  "lead",
  "backend",
  "frontend",
  "designer",
  "pitch",
  "member",
  "viewer",
] as const;

export const MEMBER_STATUS = ["invited", "active", "removed"] as const;

export const INVITE_ROLES = [
  "lead",
  "backend",
  "frontend",
  "designer",
  "pitch",
  "member",
  "viewer",
] as const;

export const SHARE_SCOPES = ["read_only_plan", "my_tasks"] as const;

export const competitionMembersTable = pgTable(
  "competition_members",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    competitionId: uuid("competition_id")
      .notNull()
      .references(() => competitionsTable.id, { onDelete: "cascade" }),
    userId: text("user_id"),
    invitedEmail: text("invited_email"),
    role: text("role").notNull().default("member"),
    status: text("status").notNull().default("invited"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("competition_members_competition_idx").on(table.competitionId),
    index("competition_members_user_idx").on(table.userId),
  ],
);

export const competitionInvitesTable = pgTable(
  "competition_invites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    competitionId: uuid("competition_id")
      .notNull()
      .references(() => competitionsTable.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    role: text("role").notNull().default("member"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    maxUses: integer("max_uses").notNull().default(1),
    uses: integer("uses").notNull().default(0),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    rejectedAt: timestamp("rejected_at", { withTimezone: true }),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("competition_invites_competition_idx").on(table.competitionId),
    index("competition_invites_token_hash_idx").on(table.tokenHash),
  ],
);

export const shareLinksTable = pgTable(
  "share_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    competitionId: uuid("competition_id")
      .notNull()
      .references(() => competitionsTable.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    scope: text("scope").notNull().default("read_only_plan"),
    memberId: uuid("member_id").references(() => competitionMembersTable.id, {
      onDelete: "set null",
    }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("share_links_competition_idx").on(table.competitionId),
    index("share_links_token_hash_idx").on(table.tokenHash),
  ],
);

export const insertCompetitionMemberSchema = createInsertSchema(
  competitionMembersTable,
).omit({ id: true, createdAt: true });

export const insertCompetitionInviteSchema = createInsertSchema(
  competitionInvitesTable,
).omit({ id: true, createdAt: true, uses: true });

export const insertShareLinkSchema = createInsertSchema(shareLinksTable).omit({
  id: true,
  createdAt: true,
});

export type InsertCompetitionMember = z.infer<
  typeof insertCompetitionMemberSchema
>;
export type InsertCompetitionInvite = z.infer<
  typeof insertCompetitionInviteSchema
>;
export type InsertShareLink = z.infer<typeof insertShareLinkSchema>;

export type CompetitionMemberRecord =
  typeof competitionMembersTable.$inferSelect;
export type CompetitionInviteRecord =
  typeof competitionInvitesTable.$inferSelect;
export type ShareLinkRecord = typeof shareLinksTable.$inferSelect;
