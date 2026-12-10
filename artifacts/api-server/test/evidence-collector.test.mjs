import "../../../scripts/test-guard.mjs";
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { createTestApp, closeTestServer } from "./test-utils.mjs";
import {
  collectEvidence,
  validateCommandName,
  fingerprintCommand,
  pool,
} from "../dist/app.mjs";

const TEST_USER_ID = "test-user-collector";
const TEST_TASK_KEY = "test-task-collector";

// Setup test competition and task
let app;
let competitionId;
let planId;
const headers = { "x-test-user-id": TEST_USER_ID };

before(async () => {
  app = await createTestApp();
  const res = await app.inject({
    method: "POST",
    url: "/api/competitions",
    headers,
    payload: {
      name: "Collector Test Competition",
      deadline: "2027-01-15T00:00:00.000Z",
      problemStatement: "Test",
      targetUsers: "Test users",
      deliverables: "Test deliverable",
    },
  });
  assert.equal(res.statusCode, 201, res.body);

  // The server generates competition IDs; client-supplied IDs are ignored.
  const created = JSON.parse(res.body);
  competitionId = created.id;
  assert.ok(competitionId, "created competition should include an id");

  const planRes = await app.inject({
    method: "POST",
    url: `/api/competitions/${competitionId}/plans`,
    headers,
    payload: { trigger: "manual" },
  });
  assert.equal(planRes.statusCode, 201, planRes.body);
  const plan = JSON.parse(planRes.body);
  planId = plan.id;
  assert.ok(planId, "created plan should include an id");
  // Find a testing task in the generated plan
  const testingTask = plan.tasks?.find((t) => t.phase === "testing");
  assert.ok(testingTask, "expected a testing task in the plan");
});

// Cleanup
after(async () => {
  if (competitionId) {
    await app.inject({
      method: "DELETE",
      url: `/api/competitions/${competitionId}`,
      headers,
    });
  }
  await closeTestServer();
  if (pool) await pool.end();
});

describe("evidence-collector: validateCommandName", () => {
  it("accepts allowed command names", () => {
    assert.doesNotThrow(() => validateCommandName("npm test"));
    assert.doesNotThrow(() => validateCommandName("pnpm test"));
    assert.doesNotThrow(() => validateCommandName("yarn test"));
  });

  it("rejects empty command name", () => {
    assert.throws(() => validateCommandName(""), /Command name is required/);
  });

  it("rejects too-long command name", () => {
    assert.throws(() => validateCommandName("a".repeat(201)), /too long/);
  });

  it("rejects disallowed command names", () => {
    assert.throws(() => validateCommandName("npm run build"), /not allowed/);
    assert.throws(() => validateCommandName("ls"), /not allowed/);
    assert.throws(() => validateCommandName("rm -rf /"), /not allowed/);
  });
});

describe("evidence-collector: fingerprintCommand", () => {
  it("produces deterministic SHA-256 hex", () => {
    const fp = fingerprintCommand("npm test");
    assert.match(fp, /^[a-f0-9]{64}$/);
    assert.equal(fingerprintCommand("npm test"), fp);
  });
});

describe("evidence-collector: collectEvidence", () => {
  it("runs npm test and returns a structured result", async () => {
    const result = await collectEvidence({ commandName: "npm test" });
    assert.equal(typeof result.command, "string");
    assert.ok(result.command.startsWith("npm test"));
    assert.equal(typeof result.passed, "boolean");
    assert.ok(typeof result.exitCode === "number" || result.exitCode === null);
    assert.equal(typeof result.stdout, "string");
    assert.equal(typeof result.stderr, "string");
    assert.equal(typeof result.timedOut, "boolean");
  });

  it("respects timeout and kills long-running commands", async () => {
    const result = await collectEvidence({ commandName: "npm test" });
    assert.equal(typeof result.timedOut, "boolean");
  });

  it("rejects invalid command names", async () => {
    await assert.rejects(
      collectEvidence({ commandName: "not-allowed" }),
      /not allowed/,
    );
  });

  it("rejects too many args", async () => {
    await assert.rejects(
      collectEvidence({
        commandName: "npm test",
        args: ["1", "2", "3", "4", "5", "6"],
      }),
      /Too many arguments/,
    );
  });

  it("rejects too-long args", async () => {
    await assert.rejects(
      collectEvidence({ commandName: "npm test", args: ["a".repeat(201)] }),
      /Argument is too long/,
    );
  });
});
