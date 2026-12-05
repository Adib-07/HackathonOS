import "../../../scripts/test-guard.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import {
  initialCompetitionFormState,
  validateCompetitionForm,
  parseDeliverables,
  parseSkills,
  DELIVERABLES_MAX_ITEMS,
  DELIVERABLES_MAX_LENGTH,
  SKILLS_MAX_ITEMS,
  SKILLS_MAX_LENGTH,
} from "../src/lib/competition-form-validation.ts";

function makeForm(overrides = {}) {
  return { ...initialCompetitionFormState, ...overrides };
}

test("empty form reports the required fields", () => {
  const errors = validateCompetitionForm(makeForm());
  assert.ok(errors.name, "name is required");
  assert.ok(errors.deadline, "deadline is required");
  assert.equal(errors.officialUrl, undefined);
  assert.equal(errors.rulesUrl, undefined);
});

test("whitespace-only name is rejected", () => {
  const errors = validateCompetitionForm(makeForm({ name: "   " }));
  assert.ok(errors.name);
});

test("name longer than 160 characters is rejected", () => {
  const errors = validateCompetitionForm(makeForm({ name: "A".repeat(161) }));
  assert.ok(errors.name);
});

test("name at exactly 160 characters is accepted", () => {
  const errors = validateCompetitionForm(
    makeForm({ name: "A".repeat(160), deadline: "2027-10-27T14:20" }),
  );
  assert.equal(errors.name, undefined);
  assert.equal(errors.deadline, undefined);
});

test("missing or invalid deadline is rejected", () => {
  assert.ok(validateCompetitionForm(makeForm({ deadline: "" })).deadline);
  assert.ok(
    validateCompetitionForm(makeForm({ deadline: "not-a-date" })).deadline,
  );
});

test("valid deadline is accepted", () => {
  const errors = validateCompetitionForm(
    makeForm({ deadline: "2027-10-27T14:20" }),
  );
  assert.equal(errors.deadline, undefined);
});

test("non-http official and rules URLs are rejected", () => {
  const errors = validateCompetitionForm(
    makeForm({
      deadline: "2027-10-27T14:20",
      officialUrl: "ftp://example.com",
      rulesUrl: "not-a-url",
    }),
  );
  assert.ok(errors.officialUrl);
  assert.ok(errors.rulesUrl);
});

test("http and https official and rules URLs are accepted", () => {
  const errors = validateCompetitionForm(
    makeForm({
      deadline: "2027-10-27T14:20",
      officialUrl: "https://example.com/event",
      rulesUrl: "http://example.com/rules",
    }),
  );
  assert.equal(errors.officialUrl, undefined);
  assert.equal(errors.rulesUrl, undefined);
});

test("team size below 1 and above 100 are rejected", () => {
  assert.ok(
    validateCompetitionForm(
      makeForm({ deadline: "2027-10-27T14:20", teamSize: 0 }),
    ).teamSize,
  );
  assert.ok(
    validateCompetitionForm(
      makeForm({ deadline: "2027-10-27T14:20", teamSize: 101 }),
    ).teamSize,
  );
});

test("team size of 1 and 100 are accepted", () => {
  assert.equal(
    validateCompetitionForm(
      makeForm({ deadline: "2027-10-27T14:20", teamSize: 1 }),
    ).teamSize,
    undefined,
  );
  assert.equal(
    validateCompetitionForm(
      makeForm({ deadline: "2027-10-27T14:20", teamSize: 100 }),
    ).teamSize,
    undefined,
  );
});

test("problem statement longer than 5000 characters is rejected", () => {
  const errors = validateCompetitionForm(
    makeForm({
      deadline: "2027-10-27T14:20",
      problemStatement: "x".repeat(5001),
    }),
  );
  assert.ok(errors.problemStatement);
});

test("a fully valid form produces no errors", () => {
  const errors = validateCompetitionForm(
    makeForm({
      name: "CityLab Build Weekend",
      organizer: "CityLab",
      competitionType: "hybrid",
      deadline: "2027-10-27T14:20",
      teamSize: 4,
      trackMode: "choose",
      currentTrack: "Civic Tech",
      problemStatement: "Build something useful.",
      officialUrl: "https://example.com/event",
      rulesUrl: "https://example.com/rules",
      status: "preparing",
    }),
  );
  assert.deepEqual(errors, {});
});

// Deliverables parsing tests
test("parseDeliverables splits by newline and trims", () => {
  const result = parseDeliverables("Demo video\nGitHub repo\nVideo pitch");
  assert.deepEqual(result, ["Demo video", "GitHub repo", "Video pitch"]);
});

test("parseDeliverables ignores empty lines", () => {
  const result = parseDeliverables("Demo video\n\nGitHub repo\n\n");
  assert.deepEqual(result, ["Demo video", "GitHub repo"]);
});

test("parseDeliverables trims whitespace", () => {
  const result = parseDeliverables("  Demo video  \n  GitHub repo  ");
  assert.deepEqual(result, ["Demo video", "GitHub repo"]);
});

test("parseDeliverables empty string returns empty array", () => {
  const result = parseDeliverables("");
  assert.deepEqual(result, []);
});

// Skills parsing tests
test("parseSkills splits by comma and trims", () => {
  const result = parseSkills("TypeScript, React, PostgreSQL");
  assert.deepEqual(result, ["TypeScript", "React", "PostgreSQL"]);
});

test("parseSkills ignores empty items", () => {
  const result = parseSkills("TypeScript,, React ,");
  assert.deepEqual(result, ["TypeScript", "React"]);
});

test("parseSkills trims whitespace", () => {
  const result = parseSkills("  TypeScript  ,  React  ");
  assert.deepEqual(result, ["TypeScript", "React"]);
});

test("parseSkills empty string returns empty array", () => {
  const result = parseSkills("");
  assert.deepEqual(result, []);
});

// Deliverables validation tests
test("empty deliverables rejected", () => {
  const errors = validateCompetitionForm(
    makeForm({ deadline: "2027-10-27T14:20" }),
    "",
    "",
  );
  assert.ok(errors.deliverables);
  assert.match(errors.deliverables, /at least one/i);
});

test("deliverables with only whitespace rejected", () => {
  const errors = validateCompetitionForm(
    makeForm({ deadline: "2027-10-27T14:20" }),
    "   \n   ",
    "",
  );
  assert.ok(errors.deliverables);
});

test("deliverables exceeding max items rejected", () => {
  const manyItems = Array(DELIVERABLES_MAX_ITEMS + 1)
    .fill("Item")
    .join("\n");
  const errors = validateCompetitionForm(
    makeForm({ deadline: "2027-10-27T14:20" }),
    manyItems,
    "",
  );
  assert.ok(errors.deliverables);
  assert.match(errors.deliverables, new RegExp(DELIVERABLES_MAX_ITEMS));
});

test("deliverables at max items accepted", () => {
  const manyItems = Array(DELIVERABLES_MAX_ITEMS).fill("Item").join("\n");
  const errors = validateCompetitionForm(
    makeForm({ deadline: "2027-10-27T14:20" }),
    manyItems,
    "",
  );
  assert.equal(errors.deliverables, undefined);
});

test("deliverable exceeding max length rejected", () => {
  const longItem = "x".repeat(DELIVERABLES_MAX_LENGTH + 1);
  const errors = validateCompetitionForm(
    makeForm({ deadline: "2027-10-27T14:20" }),
    longItem,
    "",
  );
  assert.ok(errors.deliverables);
  assert.match(errors.deliverables, new RegExp(DELIVERABLES_MAX_LENGTH));
});

test("deliverable at max length accepted", () => {
  const maxItem = "x".repeat(DELIVERABLES_MAX_LENGTH);
  const errors = validateCompetitionForm(
    makeForm({ deadline: "2027-10-27T14:20" }),
    maxItem,
    "",
  );
  assert.equal(errors.deliverables, undefined);
});

test("valid deliverables accepted", () => {
  const errors = validateCompetitionForm(
    makeForm({ deadline: "2027-10-27T14:20" }),
    "Demo video\nGitHub repo\nVideo pitch",
    "",
  );
  assert.equal(errors.deliverables, undefined);
});

// Skills validation tests
test("skills exceeding max items rejected", () => {
  const manySkills = Array(SKILLS_MAX_ITEMS + 1)
    .fill("Skill")
    .join(",");
  const errors = validateCompetitionForm(
    makeForm({ deadline: "2027-10-27T14:20" }),
    "Demo video",
    manySkills,
  );
  assert.ok(errors.skills);
  assert.match(errors.skills, new RegExp(SKILLS_MAX_ITEMS));
});

test("skills at max items accepted", () => {
  const manySkills = Array(SKILLS_MAX_ITEMS).fill("Skill").join(",");
  const errors = validateCompetitionForm(
    makeForm({ deadline: "2027-10-27T14:20" }),
    "Demo video",
    manySkills,
  );
  assert.equal(errors.skills, undefined);
});

test("skill exceeding max length rejected", () => {
  const longSkill = "x".repeat(SKILLS_MAX_LENGTH + 1);
  const errors = validateCompetitionForm(
    makeForm({ deadline: "2027-10-27T14:20" }),
    "Demo video",
    longSkill,
  );
  assert.ok(errors.skills);
  assert.match(errors.skills, new RegExp(SKILLS_MAX_LENGTH));
});

test("skill at max length accepted", () => {
  const maxSkill = "x".repeat(SKILLS_MAX_LENGTH);
  const errors = validateCompetitionForm(
    makeForm({ deadline: "2027-10-27T14:20" }),
    "Demo video",
    maxSkill,
  );
  assert.equal(errors.skills, undefined);
});

test("valid skills accepted", () => {
  const errors = validateCompetitionForm(
    makeForm({ deadline: "2027-10-27T14:20" }),
    "Demo video",
    "TypeScript, React, PostgreSQL",
  );
  assert.equal(errors.skills, undefined);
});

test("empty skills accepted (optional)", () => {
  const errors = validateCompetitionForm(
    makeForm({ deadline: "2027-10-27T14:20" }),
    "Demo video",
    "",
  );
  assert.equal(errors.skills, undefined);
});

test("skills with only whitespace ignored", () => {
  const errors = validateCompetitionForm(
    makeForm({ deadline: "2027-10-27T14:20" }),
    "Demo video",
    "   ,   ",
  );
  assert.equal(errors.skills, undefined);
});
