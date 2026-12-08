import "../../../scripts/test-guard.mjs";
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { createTestApp } from "./test-utils.mjs";
import { z } from "zod";

const TEST_COMPETITION_ID = "550e8400-e29b-41d4-a716-446655440001";
const TEST_USER_ID = "test-user-machine-evidence";

const taskIdSchema = z.string().uuid();

describe("machine evidence collection", () => {
  let app;
  let taskId;
  const headers = { "x-test-user-id": TEST_USER_ID };

  before(async () => {
    app = await createTestApp();
    const res = await app.inject({
      method: "POST",
      url: "/api/competitions",
      headers,
      payload: {
        id: TEST_COMPETITION_ID,
        name: "Machine Evidence Test Competition",
        track: "general",
        deadline: "2027-01-15T00:00:00.000Z",
        problemStatement: "Test",
        targetUsers: "Test users",
        deliverables: "Test deliverable",
      },
    });
    assert.equal(res.statusCode, 201, res.body);

    const taskRes = await app.inject({
      method: "POST",
      url: `/api/competitions/${TEST_COMPETITION_ID}/plans`,
      headers,
      payload: {
        trigger: "manual",
      },
    });
    assert.equal(taskRes.statusCode, 201, taskRes.body);
    const taskBody = JSON.parse(taskRes.body);
    const firstTask = taskBody.tasks?.[0];
    assert.ok(firstTask, "plan should contain at least one task");
    const parsed = taskIdSchema.safeParse(firstTask.id);
    assert.ok(parsed.success, `Task ID should be a UUID, got: ${firstTask.id}`);
    taskId = parsed.data;
  });

  after(async () => {
    // cleanup best-effort
    await app.inject({
      method: "DELETE",
      url: `/api/competitions/${TEST_COMPETITION_ID}`,
      headers,
    });
  });

  it("collects machine evidence and persists with source=machine", async () => {
    const res = await app.inject({
      method: "POST",
      url: `/api/competitions/${TEST_COMPETITION_ID}/evidence/collect`,
      headers,
      payload: {
        taskId,
        commandName: "npm test",
      },
    });

    assert.equal(res.statusCode, 201, res.body);
    const body = JSON.parse(res.body);
    assert.equal(body.type, "TEST_RESULT");
    assert.equal(body.source, "machine");
    assert.ok(body.commandName.includes("npm test"));
    assert.ok(["passed", "failed"].includes(body.result));
  });

  it("rejects disallowed command names", async () => {
    const res = await app.inject({
      method: "POST",
      url: `/api/competitions/${TEST_COMPETITION_ID}/evidence/collect`,
      headers,
      payload: {
        taskId,
        commandName: "rm -rf /",
      },
    });

    assert.equal(res.statusCode, 400);
    const body = JSON.parse(res.body);
    assert.ok(body.error.includes("not allowed"));
  });

  it("rejects invalid taskId", async () => {
    const res = await app.inject({
      method: "POST",
      url: `/api/competitions/${TEST_COMPETITION_ID}/evidence/collect`,
      headers,
      payload: {
        taskId: "00000000-0000-0000-0000-000000000000",
        commandName: "npm test",
      },
    });

    assert.equal(res.statusCode, 404);
  });

  it("lists evidence with source field showing machine entries", async () => {
    const res = await app.inject({
      method: "GET",
      url: `/api/competitions/${TEST_COMPETITION_ID}/evidence`,
      headers,
    });

    assert.equal(res.statusCode, 200);
    const body = JSON.parse(res.body);
    assert.ok(Array.isArray(body));
    const machineEntry = body.find((e) => e.source === "machine");
    assert.ok(machineEntry, "should have at least one machine-sourced evidence record");
  });
});
