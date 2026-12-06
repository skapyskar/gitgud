import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith(".") && !specifier.endsWith(".ts") && context.parentURL) {
      const candidate = fileURLToPath(new URL(`${specifier}.ts`, context.parentURL));
      if (existsSync(candidate)) return nextResolve(`${specifier}.ts`, context);
    }
    return nextResolve(specifier, context);
  },
});

const { buildTaskSearchQuery } = await import("../src/lib/assistant/taskSearch.ts");

test("task search always scopes by account and bounded list/status filters", () => {
  const query = buildTaskSearchQuery("user-1", {
    list: "habits", status: "completed", tier: "S", category: "ACADEMICS", limit: 20,
  });
  assert.deepEqual(query.where, {
    userId: "user-1", isCompleted: true, isSkipped: false, type: "WEEKLY", tier: "S", category: "ACADEMICS",
  });
  assert.equal(query.take, 21);
  assert.equal(query.skip, 0);
  assert.deepEqual(query.orderBy, [{ tier: "asc" }, { deadline: "asc" }, { id: "asc" }]);
});

test("date filters use half-open local-day ranges and overdue excludes undated tasks", () => {
  const reference = new Date(2026, 11, 5, 16, 30);
  const today = buildTaskSearchQuery("u", { list: "today" }, reference);
  const range = today.where.scheduledDate;
  assert.equal(range.gte.getFullYear(), 2026);
  assert.equal(range.gte.getMonth(), 11);
  assert.equal(range.gte.getDate(), 5);
  assert.equal(range.gte.getHours(), 0);
  assert.equal(range.lt.getDate(), 6);
  assert.equal(today.where.type, "DAILY");
  const overdue = buildTaskSearchQuery("u", { list: "overdue", status: "all" }, reference);
  assert.deepEqual(overdue.where.deadline, { lt: reference });
  assert.deepEqual(overdue.where.AND, [{ deadline: { not: null } }]);
  assert.equal("isCompleted" in overdue.where, false);
});

test("task search text is bounded, searches title/notes/venue, and sort choice is explicit", () => {
  const query = buildTaskSearchQuery("u", { query: `  ${"x".repeat(160)}  `, sortBy: "title", limit: 200 });
  const search = query.where.AND[0].OR;
  assert.equal(search[0].title.contains.length, 120);
  assert.equal(search[1].description.contains, search[0].title.contains);
  assert.equal(search[2].venue.contains, search[0].title.contains);
  assert.deepEqual(query.orderBy, [{ title: "asc" }, { id: "asc" }]);
  assert.equal(query.take, 21);
  assert.equal(buildTaskSearchQuery("u", { limit: 0 }).take, 2);
});

test("task search paging is deterministic and bounded", () => {
  const first = buildTaskSearchQuery("u", { limit: 7, offset: 0 });
  const second = buildTaskSearchQuery("u", { limit: 7, offset: 7 });
  const beyondBound = buildTaskSearchQuery("u", { offset: 9000 });
  assert.equal(first.skip, 0);
  assert.equal(second.skip, 7);
  assert.equal(second.take, 8);
  assert.equal(beyondBound.skip, 1000);
});
