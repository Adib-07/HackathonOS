import "../../../scripts/test-guard.mjs";
import assert from "node:assert/strict";
import test, { before, after } from "node:test";
import { createServer } from "node:http";
import app, {
  db,
  pool,
  competitionsTable,
  competitionMembersTable,
  competitionInvitesTable,
  shareLinksTable,
} from "../dist/app.mjs";
import { eq, and } from "drizzle-orm";

let server;
let baseUrl = "";
const ownerId = "teams-test-owner-1";
const memberId = "teams-test-member-1";
const viewerId = "teams-test-viewer-1";
const otherId = "teams-test-other-1";

function authHeaders(userId) {
  return { "x-test-user-id": userId };
}

async function createCompetition(userId, name = "Teams Test Competition") {
  const res = await fetch(`${baseUrl}/api/competitions`, {
    method: "POST",
    headers: { ...authHeaders(userId), "Content-Type": "application/json" },
    body: JSON.stringify({
      name,
      deadline: new Date(Date.now() + 14 * 86400000).toISOString(),
      status: "preparing",
    }),
  });
  assert.equal(res.status, 201, `Expected 201, got ${res.status}`);
  return (await res.json()).id;
}

before(async () => {
  process.env.NODE_ENV = "test";
  await new Promise((resolve) => {
    server = createServer(app);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

after(async () => {
  try {
    await db
      .delete(shareLinksTable)
      .where(eq(shareLinksTable.createdBy, ownerId));
    await db
      .delete(competitionInvitesTable)
      .where(eq(competitionInvitesTable.createdBy, ownerId));
    await db
      .delete(competitionMembersTable)
      .where(eq(competitionMembersTable.userId, ownerId));
    await db
      .delete(competitionMembersTable)
      .where(eq(competitionMembersTable.userId, memberId));
    await db
      .delete(competitionMembersTable)
      .where(eq(competitionMembersTable.userId, viewerId));
    await db
      .delete(competitionMembersTable)
      .where(eq(competitionMembersTable.userId, otherId));
    await db
      .delete(competitionsTable)
      .where(eq(competitionsTable.ownerId, ownerId));
  } catch (err) {
    console.warn("Cleanup warning:", err.message);
  }

  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (pool) {
    await pool.end();
  }
});

test("GET /api/competitions/:id/members requires authentication", async () => {
  const compId = await createCompetition(ownerId);
  const res = await fetch(`${baseUrl}/api/competitions/${compId}/members`);
  assert.equal(res.status, 401);
});

test("Owner can list members of their competition", async () => {
  const compId = await createCompetition(ownerId);
  const res = await fetch(`${baseUrl}/api/competitions/${compId}/members`, {
    headers: authHeaders(ownerId),
  });
  assert.equal(res.status, 200);
  const members = await res.json();
  assert.ok(Array.isArray(members));
});

test("Non-member cannot list members (404)", async () => {
  const compId = await createCompetition(ownerId);
  const res = await fetch(`${baseUrl}/api/competitions/${compId}/members`, {
    headers: authHeaders(otherId),
  });
  assert.equal(res.status, 404);
});

test("Owner can invite a member with valid role", async () => {
  const compId = await createCompetition(ownerId);
  const res = await fetch(`${baseUrl}/api/competitions/${compId}/invites`, {
    method: "POST",
    headers: { ...authHeaders(ownerId), "Content-Type": "application/json" },
    body: JSON.stringify({ email: "member@example.com", role: "member" }),
  });
  assert.equal(res.status, 201, `Expected 201, got ${res.status}`);
  const data = await res.json();
  assert.ok(data.invite.id, "Invite must have an id");
  assert.ok(data.token, "Plain token must be returned");
  assert.equal(data.invite.role, "member");
  assert.equal(data.invite.createdBy, ownerId);
});

test("Member cannot invite (403)", async () => {
  const compId = await createCompetition(ownerId);
  // Make memberId an active member directly via DB to test invite permission
  await db.insert(competitionMembersTable).values({
    competitionId: compId,
    userId: memberId,
    role: "member",
    status: "active",
  });
  const res = await fetch(`${baseUrl}/api/competitions/${compId}/invites`, {
    method: "POST",
    headers: { ...authHeaders(memberId), "Content-Type": "application/json" },
    body: JSON.stringify({ email: "x@example.com", role: "viewer" }),
  });
  assert.equal(res.status, 403);
});

test("Cannot invite with role higher than caller (403)", async () => {
  const compId = await createCompetition(ownerId);
  await db.insert(competitionMembersTable).values({
    competitionId: compId,
    userId: memberId,
    role: "member",
    status: "active",
  });
  const res = await fetch(`${baseUrl}/api/competitions/${compId}/invites`, {
    method: "POST",
    headers: { ...authHeaders(memberId), "Content-Type": "application/json" },
    body: JSON.stringify({ email: "x@example.com", role: "lead" }),
  });
  assert.equal(res.status, 403);
});

test("Invalid invite role returns 400", async () => {
  const compId = await createCompetition(ownerId);
  const res = await fetch(`${baseUrl}/api/competitions/${compId}/invites`, {
    method: "POST",
    headers: { ...authHeaders(ownerId), "Content-Type": "application/json" },
    body: JSON.stringify({ email: "x@example.com", role: "owner" }),
  });
  assert.equal(res.status, 400);
});

test("Accepting an invite makes the user an active member", async () => {
  const compId = await createCompetition(ownerId);
  const createRes = await fetch(
    `${baseUrl}/api/competitions/${compId}/invites`,
    {
      method: "POST",
      headers: { ...authHeaders(ownerId), "Content-Type": "application/json" },
      body: JSON.stringify({ email: "viewer@example.com", role: "viewer" }),
    },
  );
  const { token, invite } = await createRes.json();

  const validateRes = await fetch(
    `${baseUrl}/api/teams/invites/validate/${token}`,
    {
      headers: authHeaders(ownerId),
    },
  );
  assert.equal(validateRes.status, 200);
  const validateData = await validateRes.json();
  assert.equal(validateData.valid, true);
  assert.equal(validateData.role, "viewer");

  const joinRes = await fetch(`${baseUrl}/api/teams/invites/join/${token}`, {
    method: "POST",
    headers: authHeaders(viewerId),
  });
  assert.equal(joinRes.status, 200, `Expected 200, got ${joinRes.status}`);

  const [member] = await db
    .select()
    .from(competitionMembersTable)
    .where(
      and(
        eq(competitionMembersTable.competitionId, compId),
        eq(competitionMembersTable.userId, viewerId),
      ),
    )
    .limit(1);
  assert.ok(member, "Viewer should be an active member after joining");
  assert.equal(member.role, "viewer");
  assert.equal(member.status, "active");
});

test("Joining an already-used invite returns 409", async () => {
  const compId = await createCompetition(ownerId);
  const createRes = await fetch(
    `${baseUrl}/api/competitions/${compId}/invites`,
    {
      method: "POST",
      headers: { ...authHeaders(ownerId), "Content-Type": "application/json" },
      body: JSON.stringify({ email: "dup@example.com", role: "member" }),
    },
  );
  const { token } = await createRes.json();

  await fetch(`${baseUrl}/api/teams/invites/join/${token}`, {
    method: "POST",
    headers: authHeaders(memberId),
  });

  const second = await fetch(`${baseUrl}/api/teams/invites/join/${token}`, {
    method: "POST",
    headers: authHeaders(memberId),
  });
  assert.equal(second.status, 409);
});

test("Rejecting an invite returns ok", async () => {
  const compId = await createCompetition(ownerId);
  const createRes = await fetch(
    `${baseUrl}/api/competitions/${compId}/invites`,
    {
      method: "POST",
      headers: { ...authHeaders(ownerId), "Content-Type": "application/json" },
      body: JSON.stringify({ email: "reject@example.com", role: "member" }),
    },
  );
  const { invite } = await createRes.json();

  const res = await fetch(
    `${baseUrl}/api/competitions/${compId}/invites/${invite.id}/reject`,
    { method: "POST", headers: authHeaders(memberId) },
  );
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.ok, true);
});

test("Owner can revoke an invite", async () => {
  const compId = await createCompetition(ownerId);
  const createRes = await fetch(
    `${baseUrl}/api/competitions/${compId}/invites`,
    {
      method: "POST",
      headers: { ...authHeaders(ownerId), "Content-Type": "application/json" },
      body: JSON.stringify({ email: "revoke@example.com", role: "member" }),
    },
  );
  const { invite } = await createRes.json();

  const res = await fetch(
    `${baseUrl}/api/competitions/${compId}/invites/${invite.id}`,
    { method: "DELETE", headers: authHeaders(ownerId) },
  );
  assert.equal(res.status, 200);
});

test("Non-owner/non-lead cannot revoke another's invite (403)", async () => {
  const compId = await createCompetition(ownerId);
  await db.insert(competitionMembersTable).values({
    competitionId: compId,
    userId: memberId,
    role: "member",
    status: "active",
  });
  const createRes = await fetch(
    `${baseUrl}/api/competitions/${compId}/invites`,
    {
      method: "POST",
      headers: { ...authHeaders(ownerId), "Content-Type": "application/json" },
      body: JSON.stringify({ email: "x@example.com", role: "member" }),
    },
  );
  const { invite } = await createRes.json();

  const res = await fetch(
    `${baseUrl}/api/competitions/${compId}/invites/${invite.id}`,
    { method: "DELETE", headers: authHeaders(memberId) },
  );
  assert.equal(res.status, 403);
});

test("Lead can remove a member", async () => {
  const compId = await createCompetition(ownerId);
  await db.insert(competitionMembersTable).values({
    competitionId: compId,
    userId: memberId,
    role: "member",
    status: "active",
  });
  await db.insert(competitionMembersTable).values({
    competitionId: compId,
    userId: otherId,
    role: "lead",
    status: "active",
  });

  const res = await fetch(
    `${baseUrl}/api/competitions/${compId}/members/${memberId}`,
    { method: "DELETE", headers: authHeaders(otherId) },
  );
  assert.equal(res.status, 200);

  const [removed] = await db
    .select()
    .from(competitionMembersTable)
    .where(eq(competitionMembersTable.userId, memberId))
    .limit(1);
  assert.equal(removed.status, "removed");
});

test("Cannot remove the owner (403)", async () => {
  const compId = await createCompetition(ownerId);
  await db.insert(competitionMembersTable).values({
    competitionId: compId,
    userId: ownerId,
    role: "owner",
    status: "active",
  });
  const res = await fetch(
    `${baseUrl}/api/competitions/${compId}/members/${ownerId}`,
    { method: "DELETE", headers: authHeaders(otherId) },
  );
  assert.equal(res.status, 403);
});

test("Owner can change a member's role", async () => {
  const compId = await createCompetition(ownerId);
  await db.insert(competitionMembersTable).values({
    competitionId: compId,
    userId: memberId,
    role: "member",
    status: "active",
  });

  const res = await fetch(
    `${baseUrl}/api/competitions/${compId}/members/${memberId}/role`,
    {
      method: "PATCH",
      headers: { ...authHeaders(ownerId), "Content-Type": "application/json" },
      body: JSON.stringify({ role: "lead" }),
    },
  );
  assert.equal(res.status, 200);

  const [member] = await db
    .select()
    .from(competitionMembersTable)
    .where(eq(competitionMembersTable.userId, memberId))
    .limit(1);
  assert.equal(member.role, "lead");
});

test("Non-owner cannot change role (403)", async () => {
  const compId = await createCompetition(ownerId);
  await db.insert(competitionMembersTable).values({
    competitionId: compId,
    userId: memberId,
    role: "member",
    status: "active",
  });
  const res = await fetch(
    `${baseUrl}/api/competitions/${compId}/members/${memberId}/role`,
    {
      method: "PATCH",
      headers: { ...authHeaders(memberId), "Content-Type": "application/json" },
      body: JSON.stringify({ role: "lead" }),
    },
  );
  assert.equal(res.status, 403);
});

test("Cannot escalate a member to owner (403)", async () => {
  const compId = await createCompetition(ownerId);
  await db.insert(competitionMembersTable).values({
    competitionId: compId,
    userId: memberId,
    role: "member",
    status: "active",
  });
  const res = await fetch(
    `${baseUrl}/api/competitions/${compId}/members/${memberId}/role`,
    {
      method: "PATCH",
      headers: { ...authHeaders(ownerId), "Content-Type": "application/json" },
      body: JSON.stringify({ role: "owner" }),
    },
  );
  assert.equal(res.status, 403);
});

test("Member can generate a share link", async () => {
  const compId = await createCompetition(ownerId);
  await db.insert(competitionMembersTable).values({
    competitionId: compId,
    userId: memberId,
    role: "member",
    status: "active",
  });

  const res = await fetch(`${baseUrl}/api/competitions/${compId}/share-links`, {
    method: "POST",
    headers: { ...authHeaders(memberId), "Content-Type": "application/json" },
    body: JSON.stringify({ scope: "read_only_plan" }),
  });
  assert.equal(res.status, 201, `Expected 201, got ${res.status}`);
  const data = await res.json();
  assert.ok(data.link.id, "Share link must have an id");
  assert.ok(data.token, "Plain token must be returned");
  assert.equal(data.link.scope, "read_only_plan");
});

test("Viewer cannot generate a share link (403)", async () => {
  const compId = await createCompetition(ownerId);
  await db.insert(competitionMembersTable).values({
    competitionId: compId,
    userId: viewerId,
    role: "viewer",
    status: "active",
  });

  const res = await fetch(`${baseUrl}/api/competitions/${compId}/share-links`, {
    method: "POST",
    headers: { ...authHeaders(viewerId), "Content-Type": "application/json" },
    body: JSON.stringify({ scope: "read_only_plan" }),
  });
  assert.equal(res.status, 403);
});

test("Validating a share link returns valid", async () => {
  const compId = await createCompetition(ownerId);
  const createRes = await fetch(
    `${baseUrl}/api/competitions/${compId}/share-links`,
    {
      method: "POST",
      headers: { ...authHeaders(ownerId), "Content-Type": "application/json" },
      body: JSON.stringify({ scope: "my_tasks" }),
    },
  );
  const { token } = await createRes.json();

  const res = await fetch(
    `${baseUrl}/api/teams/share-links/validate/${token}`,
    {
      headers: authHeaders(ownerId),
    },
  );
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.valid, true);
  assert.equal(data.scope, "my_tasks");
});

test("Owner can revoke a share link", async () => {
  const compId = await createCompetition(ownerId);
  const createRes = await fetch(
    `${baseUrl}/api/competitions/${compId}/share-links`,
    {
      method: "POST",
      headers: { ...authHeaders(ownerId), "Content-Type": "application/json" },
      body: JSON.stringify({ scope: "read_only_plan" }),
    },
  );
  const { link } = await createRes.json();

  const res = await fetch(
    `${baseUrl}/api/competitions/${compId}/share-links/${link.id}`,
    { method: "DELETE", headers: authHeaders(ownerId) },
  );
  assert.equal(res.status, 200);
});

test("Share link validate returns 404 for unknown token", async () => {
  const res = await fetch(
    `${baseUrl}/api/teams/share-links/validate/unknown-token`,
    {
      headers: authHeaders(ownerId),
    },
  );
  assert.equal(res.status, 404);
});

test("Invite validate returns 404 for unknown token", async () => {
  const res = await fetch(
    `${baseUrl}/api/teams/invites/validate/unknown-token`,
    {
      headers: authHeaders(ownerId),
    },
  );
  assert.equal(res.status, 404);
});
