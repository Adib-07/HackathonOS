import { and, eq } from "drizzle-orm";
import express from "express";
import { Router, type IRouter, type RequestHandler } from "express";
import { z } from "zod";
import { createHash, randomBytes } from "node:crypto";
import {
  competitionsTable,
  competitionMembersTable,
  competitionInvitesTable,
  shareLinksTable,
  db,
} from "@workspace/db";
import { createEmailProviderFromEnv, type EmailMessage } from "../lib/email";
import { requireAuthenticatedUser } from "../middlewares/auth";

const router: IRouter = Router();

const ROLE_RANK: Record<string, number> = {
  viewer: 1,
  member: 2,
  backend: 2,
  frontend: 2,
  designer: 2,
  pitch: 2,
  lead: 3,
  owner: 4,
};

const INVITE_ROLES = new Set([
  "lead",
  "backend",
  "frontend",
  "designer",
  "pitch",
  "member",
  "viewer",
]);

const INVITE_BASE_URL = process.env.INVITE_BASE_URL ?? "http://localhost:19678";

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

async function getCompetition(competitionId: string) {
  const [competition] = await db
    .select()
    .from(competitionsTable)
    .where(eq(competitionsTable.id, competitionId))
    .limit(1);
  return competition;
}

async function resolveRole(
  competitionId: string,
  userId: string,
): Promise<string | null> {
  const competition = await getCompetition(competitionId);
  if (!competition) return null;
  if (competition.ownerId === userId) return "owner";
  const [member] = await db
    .select()
    .from(competitionMembersTable)
    .where(
      and(
        eq(competitionMembersTable.competitionId, competitionId),
        eq(competitionMembersTable.userId, userId),
        eq(competitionMembersTable.status, "active"),
      ),
    )
    .limit(1);
  return member?.role ?? null;
}

const inviteBodySchema = z.object({
  email: z.string().email().optional(),
  role: z.string().min(1),
});

const roleChangeSchema = z.object({
  role: z.string().min(1),
});

const shareLinkBodySchema = z.object({
  scope: z.string().min(1).optional(),
  expiresAt: z.string().datetime().optional(),
  maxUses: z.number().int().positive().optional(),
});

// List members
router.get(
  "/competitions/:competitionId/members",
  async (req, res): Promise<void> => {
    const competitionId = req.params.competitionId;
    const userId = res.locals.userId as string;
    const role = await resolveRole(competitionId, userId);
    if (!role) {
      res.status(404).json({ error: "Competition not found." });
      return;
    }
    const members = await db
      .select()
      .from(competitionMembersTable)
      .where(eq(competitionMembersTable.competitionId, competitionId));
    res.json(members);
  },
);

// Invite member
router.post(
  "/competitions/:competitionId/invites",
  async (req, res): Promise<void> => {
    const competitionId = req.params.competitionId;
    const userId = res.locals.userId as string;
    const role = await resolveRole(competitionId, userId);
    if (!role || ROLE_RANK[role] < ROLE_RANK.lead) {
      res.status(403).json({ error: "Forbidden." });
      return;
    }
    const parsed = inviteBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid invite request." });
      return;
    }
    if (!INVITE_ROLES.has(parsed.data.role)) {
      res.status(400).json({ error: "Invalid role." });
      return;
    }
    // Prevent role escalation: invite role must not exceed caller's role
    if (ROLE_RANK[parsed.data.role] > ROLE_RANK[role]) {
      res.status(403).json({ error: "Cannot invite with higher role." });
      return;
    }
    const plainToken = randomBytes(32).toString("hex");
    const tokenHash = hashToken(plainToken);
    const [invite] = await db
      .insert(competitionInvitesTable)
      .values({
        competitionId,
        tokenHash,
        role: parsed.data.role,
        createdBy: userId,
      })
      .returning();

    // Attempt to send invitation email. Never pretend email was sent.
    const emailProvider = createEmailProviderFromEnv();
    let emailStatus: { sent: boolean; missingConfig?: string[] } = {
      sent: false,
    };
    if (parsed.data.email) {
      if (emailProvider.available) {
        const inviteUrl = `${INVITE_BASE_URL}/invite/${plainToken}`;
        const message: EmailMessage = {
          to: parsed.data.email,
          subject: "You've been invited to join a competition on HackathonOS",
          text: `You've been invited to join a competition as ${parsed.data.role}.\n\nAccept your invitation here: ${inviteUrl}\n\nThis link expires when the invitation is revoked or reaches its maximum uses.`,
          html: `<p>You've been invited to join a competition as <strong>${parsed.data.role}</strong>.</p><p><a href="${inviteUrl}">Accept your invitation</a></p><p>This link expires when the invitation is revoked or reaches its maximum uses.</p>`,
        };
        try {
          const result = await emailProvider.send(message);
          emailStatus = {
            sent: result.sent,
            missingConfig: result.missingConfig,
          };
        } catch (err) {
          // Do not log raw token. Log only a safe summary.
          console.error(
            "Failed to send invitation email:",
            (err as Error)?.message,
          );
          emailStatus = { sent: false };
        }
      } else {
        emailStatus = {
          sent: false,
          missingConfig: emailProvider.missingConfig,
        };
      }
    }

    res.status(201).json({ invite, token: plainToken, email: emailStatus });
    return;
  },
);

// Accept invite
router.post(
  "/competitions/:competitionId/invites/:inviteId/accept",
  async (req, res): Promise<void> => {
    const competitionId = req.params.competitionId;
    const inviteId = req.params.inviteId;
    const userId = res.locals.userId as string;
    const [invite] = await db
      .select()
      .from(competitionInvitesTable)
      .where(
        and(
          eq(competitionInvitesTable.id, inviteId),
          eq(competitionInvitesTable.competitionId, competitionId),
        ),
      )
      .limit(1);
    if (!invite) {
      res.status(404).json({ error: "Invite not found." });
      return;
    }
    if (invite.revokedAt) {
      res.status(400).json({ error: "Invite revoked." });
      return;
    }
    if (invite.expiresAt && invite.expiresAt < new Date()) {
      res.status(400).json({ error: "Invite expired." });
      return;
    }
    if (invite.uses >= invite.maxUses) {
      res.status(400).json({ error: "Invite usage limit reached." });
      return;
    }
    // Duplicate membership prevention
    const [existing] = await db
      .select()
      .from(competitionMembersTable)
      .where(
        and(
          eq(competitionMembersTable.competitionId, competitionId),
          eq(competitionMembersTable.userId, userId),
        ),
      )
      .limit(1);
    if (existing) {
      res.status(409).json({ error: "Already a member." });
      return;
    }
    await db.insert(competitionMembersTable).values({
      competitionId,
      userId,
      role: invite.role,
      status: "active",
    });
    await db
      .update(competitionInvitesTable)
      .set({ uses: invite.uses + 1 })
      .where(eq(competitionInvitesTable.id, inviteId));
    res.json({ ok: true });
  },
);

// Reject invite
router.post(
  "/competitions/:competitionId/invites/:inviteId/reject",
  async (req, res): Promise<void> => {
    const competitionId = req.params.competitionId;
    const inviteId = req.params.inviteId;
    const userId = res.locals.userId as string;
    const [invite] = await db
      .select()
      .from(competitionInvitesTable)
      .where(
        and(
          eq(competitionInvitesTable.id, inviteId),
          eq(competitionInvitesTable.competitionId, competitionId),
        ),
      )
      .limit(1);
    if (!invite) {
      res.status(404).json({ error: "Invite not found." });
      return;
    }
    if (invite.revokedAt || invite.rejectedAt) {
      res.status(400).json({ error: "Invite not usable." });
      return;
    }
    await db
      .update(competitionInvitesTable)
      .set({ rejectedAt: new Date() })
      .where(eq(competitionInvitesTable.id, inviteId));
    res.json({ ok: true });
  },
);

// List invites for a competition
router.get(
  "/competitions/:competitionId/invites",
  async (req, res): Promise<void> => {
    const competitionId = req.params.competitionId;
    const userId = res.locals.userId as string;
    const role = await resolveRole(competitionId, userId);
    if (!role || ROLE_RANK[role] < ROLE_RANK.lead) {
      res.status(403).json({ error: "Forbidden." });
      return;
    }
    const invites = await db
      .select()
      .from(competitionInvitesTable)
      .where(eq(competitionInvitesTable.competitionId, competitionId));
    res.json(invites);
  },
);

// Revoke invite
router.delete(
  "/competitions/:competitionId/invites/:inviteId",
  async (req, res): Promise<void> => {
    const competitionId = req.params.competitionId;
    const inviteId = req.params.inviteId;
    const userId = res.locals.userId as string;
    const role = await resolveRole(competitionId, userId);
    const [invite] = await db
      .select()
      .from(competitionInvitesTable)
      .where(
        and(
          eq(competitionInvitesTable.id, inviteId),
          eq(competitionInvitesTable.competitionId, competitionId),
        ),
      )
      .limit(1);
    if (!invite) {
      res.status(404).json({ error: "Invite not found." });
      return;
    }
    if (role !== "owner" && role !== "lead" && invite.createdBy !== userId) {
      res.status(403).json({ error: "Forbidden." });
      return;
    }
    await db
      .update(competitionInvitesTable)
      .set({ revokedAt: new Date() })
      .where(eq(competitionInvitesTable.id, inviteId));
    res.json({ ok: true });
  },
);

// Remove member
router.delete(
  "/competitions/:competitionId/members/:memberId",
  async (req, res): Promise<void> => {
    const competitionId = req.params.competitionId;
    const memberId = req.params.memberId;
    const userId = res.locals.userId as string;
    const role = await resolveRole(competitionId, userId);
    if (!role || ROLE_RANK[role] < ROLE_RANK.lead) {
      res.status(403).json({ error: "Forbidden." });
      return;
    }
    const [member] = await db
      .select()
      .from(competitionMembersTable)
      .where(
        and(
          eq(competitionMembersTable.userId, memberId),
          eq(competitionMembersTable.competitionId, competitionId),
        ),
      )
      .limit(1);
    if (!member) {
      res.status(404).json({ error: "Member not found." });
      return;
    }
    if (member.role === "owner") {
      res.status(403).json({ error: "Cannot remove owner." });
      return;
    }
    await db
      .update(competitionMembersTable)
      .set({ status: "removed" })
      .where(eq(competitionMembersTable.userId, memberId));
    res.json({ ok: true });
  },
);

// Change role
router.patch(
  "/competitions/:competitionId/members/:memberId/role",
  async (req, res): Promise<void> => {
    const competitionId = req.params.competitionId;
    const memberId = req.params.memberId;
    const userId = res.locals.userId as string;
    const role = await resolveRole(competitionId, userId);
    if (role !== "owner") {
      res.status(403).json({ error: "Forbidden." });
      return;
    }
    const parsed = roleChangeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid role change." });
      return;
    }
    if (parsed.data.role === "owner") {
      res.status(403).json({ error: "Cannot escalate to owner." });
      return;
    }
    if (!INVITE_ROLES.has(parsed.data.role)) {
      res.status(400).json({ error: "Invalid role." });
      return;
    }
    const [member] = await db
      .select()
      .from(competitionMembersTable)
      .where(
        and(
          eq(competitionMembersTable.userId, memberId),
          eq(competitionMembersTable.competitionId, competitionId),
        ),
      )
      .limit(1);
    if (!member) {
      res.status(404).json({ error: "Member not found." });
      return;
    }
    if (member.role === "owner") {
      res.status(403).json({ error: "Cannot change owner role." });
      return;
    }
    await db
      .update(competitionMembersTable)
      .set({ role: parsed.data.role })
      .where(eq(competitionMembersTable.userId, memberId));
    res.json({ ok: true });
  },
);

// Generate share link
router.post(
  "/competitions/:competitionId/share-links",
  async (req, res): Promise<void> => {
    const competitionId = req.params.competitionId;
    const userId = res.locals.userId as string;
    const role = await resolveRole(competitionId, userId);
    if (!role) {
      res.status(404).json({ error: "Competition not found." });
      return;
    }
    if (ROLE_RANK[role] < ROLE_RANK.member) {
      res.status(403).json({ error: "Forbidden." });
      return;
    }
    const parsed = shareLinkBodySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid share link request." });
      return;
    }
    const plainToken = randomBytes(32).toString("hex");
    const tokenHash = hashToken(plainToken);
    const [link] = await db
      .insert(shareLinksTable)
      .values({
        competitionId,
        tokenHash,
        scope: parsed.data.scope ?? "read_only_plan",
        expiresAt: parsed.data.expiresAt
          ? new Date(parsed.data.expiresAt)
          : null,
        createdBy: userId,
      })
      .returning();
    res.status(201).json({ link, token: plainToken });
  },
);

// Revoke share link
router.delete(
  "/competitions/:competitionId/share-links/:linkId",
  async (req, res): Promise<void> => {
    const competitionId = req.params.competitionId;
    const linkId = req.params.linkId;
    const userId = res.locals.userId as string;
    const role = await resolveRole(competitionId, userId);
    const [link] = await db
      .select()
      .from(shareLinksTable)
      .where(
        and(
          eq(shareLinksTable.id, linkId),
          eq(shareLinksTable.competitionId, competitionId),
        ),
      )
      .limit(1);
    if (!link) {
      res.status(404).json({ error: "Share link not found." });
      return;
    }
    if (role !== "owner" && role !== "lead" && link.createdBy !== userId) {
      res.status(403).json({ error: "Forbidden." });
      return;
    }
    await db
      .update(shareLinksTable)
      .set({ revokedAt: new Date() })
      .where(eq(shareLinksTable.id, linkId));
    res.json({ ok: true });
  },
);

// List share links for a competition
router.get(
  "/competitions/:competitionId/share-links",
  async (req, res): Promise<void> => {
    const competitionId = req.params.competitionId;
    const userId = res.locals.userId as string;
    const role = await resolveRole(competitionId, userId);
    if (!role || ROLE_RANK[role] < ROLE_RANK.member) {
      res.status(403).json({ error: "Forbidden." });
      return;
    }
    const links = await db
      .select()
      .from(shareLinksTable)
      .where(eq(shareLinksTable.competitionId, competitionId));
    res.json(links);
  },
);

// PUBLIC ROUTER: These endpoints must be accessible without authentication
// They are mounted separately in routes/index.ts BEFORE the auth middleware
export const publicTeamsRouter: IRouter = Router();

// Validate invite link (public - no auth required)
publicTeamsRouter.get(
  "/invites/validate/:token",
  async (req, res): Promise<void> => {
    const token = req.params.token;
    const tokenHash = hashToken(token);
    const [invite] = await db
      .select()
      .from(competitionInvitesTable)
      .where(eq(competitionInvitesTable.tokenHash, tokenHash))
      .limit(1);
    if (!invite) {
      res.status(404).json({ error: "Invalid invite." });
      return;
    }
    if (
      invite.revokedAt ||
      (invite.expiresAt && invite.expiresAt < new Date()) ||
      invite.uses >= invite.maxUses
    ) {
      res.status(400).json({ error: "Invite not usable." });
      return;
    }
    res.json({
      valid: true,
      role: invite.role,
      competitionId: invite.competitionId,
    });
  },
);

// Validate share link (public - no auth required)
publicTeamsRouter.get(
  "/share-links/validate/:token",
  async (req, res): Promise<void> => {
    const token = req.params.token;
    const tokenHash = hashToken(token);
    const [link] = await db
      .select()
      .from(shareLinksTable)
      .where(eq(shareLinksTable.tokenHash, tokenHash))
      .limit(1);
    if (!link) {
      res.status(404).json({ error: "Invalid share link." });
      return;
    }
    if (link.revokedAt || (link.expiresAt && link.expiresAt < new Date())) {
      res.status(400).json({ error: "Share link not usable." });
      return;
    }
    res.json({
      valid: true,
      scope: link.scope,
      competitionId: link.competitionId,
    });
  },
);

// Join via invite token (requires auth - mounted on publicTeamsRouter with auth middleware)
const joinInviteHandler = async (
  req: express.Request,
  res: express.Response,
): Promise<void> => {
  const token = req.params.token as string;
  const userId = res.locals.userId as string;
  const tokenHash = hashToken(token);
  const [invite] = await db
    .select()
    .from(competitionInvitesTable)
    .where(eq(competitionInvitesTable.tokenHash, tokenHash))
    .limit(1);
  if (!invite) {
    res.status(404).json({ error: "Invalid invite." });
    return;
  }
  if (invite.revokedAt || (invite.expiresAt && invite.expiresAt < new Date())) {
    res.status(400).json({ error: "Invite not usable." });
    return;
  }
  const [existing] = await db
    .select()
    .from(competitionMembersTable)
    .where(
      and(
        eq(competitionMembersTable.competitionId, invite.competitionId),
        eq(competitionMembersTable.userId, userId),
      ),
    )
    .limit(1);
  if (existing) {
    res.status(409).json({ error: "Already a member." });
    return;
  }
  if (invite.uses >= invite.maxUses) {
    res.status(400).json({ error: "Invite not usable." });
    return;
  }
  await db.insert(competitionMembersTable).values({
    competitionId: invite.competitionId,
    userId,
    role: invite.role,
    status: "active",
  });
  await db
    .update(competitionInvitesTable)
    .set({ uses: invite.uses + 1 })
    .where(eq(competitionInvitesTable.id, invite.id));
  res.json({ ok: true, competitionId: invite.competitionId });
};

publicTeamsRouter.post(
  "/invites/join/:token",
  requireAuthenticatedUser as RequestHandler,
  joinInviteHandler,
);

export default router;
