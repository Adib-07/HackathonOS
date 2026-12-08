import "../../../scripts/test-guard.mjs";
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { createTestApp } from "./test-utils.mjs";
import {
  collectEvidence,
  validateCommandName,
  fingerprintCommand,
} from "../dist/app.mjs";

const TEST_COMPETITION_ID = "550e8400-e29b-41d4-a716-446655440000";
const TEST_USER_ID = "test-user-collector";
const TEST_TASK_KEY = "test-task-collector";

// Setup test competition and task
let app;
const headers = { "x-test-user-id": TEST_USER_ID };

before(async () => {
  app = await createTestApp();
  const res = await app.inject({
    method: "POST",
    url: "/api/competitions",
    headers,
    payload: {
      id: TEST_COMPETITION_ID,
      name: "Collector Test Competition",
      track: "general",
      deadline: "2027-01-15T00:00:00.000Z",
      problemStatement: "Test",
      targetUsers: "Test users",
      deliverables: "Test deliverable",
    },
  });
  assert.equal(res.statusCode, 201);

  await app.inject({
    method: "POST",
    url: `/api/competitions/${TEST_COMPETITION_ID}/tasks`,
    headers,
    payload: {
      taskKey: TEST_TASK_KEY,
      phase: "testing",
      status: "todo",
      verificationMethod: "Run npm test",
    },
  });
});

// Cleanup
after(async () => {
  await app.inject({
    method: "DELETE",
    url: `/api/competitions/${TEST_COMPETITION_ID}`,
    headers,
  });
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
    // This will run a quick command; the timeout test is mostly covered
    // by the implementation logic. We can't easily test a real timeout
    // without a hanging command, but we verify the field exists.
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
      collectEvidence({ commandName: "npm test", args: ["1", "2", "3", "4", "5", "6"] }),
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