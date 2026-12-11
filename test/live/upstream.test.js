// Live checks against the real APIs (network needed). Run with `npm run test:live`;
// the "Live APIs" workflow runs them weekly to catch upstream changes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeDeps } from "../../dist/server.js";
import { loadConfig } from "../../dist/config.js";

const deps = makeDeps(loadConfig({}));

test("BOAMP: recent calls for tenders come back with the fields we map", async () => {
  const r = await deps.boamp.search({ open_only: false, limit: 5 });
  assert.ok(r.total > 0);
  for (const n of r.notices) {
    assert.match(n.id, /^\d{2}-\d+$/);
    assert.ok(n.title && n.buyer && n.published && n.url, JSON.stringify(n));
  }
});

test("BOAMP: a notice reads with extracted details", async () => {
  const { notices } = await deps.boamp.search({ kind: "call", open_only: false, limit: 1 });
  const n = await deps.boamp.get(notices[0].id);
  assert.ok(n?.details, "details text");
});

test("DECP: awards come back with SIRETs and amounts", async () => {
  const r = await deps.decp.search({ cpv: "72", since: "2025-01-01", limit: 5 });
  assert.ok(r.total > 0);
  for (const a of r.awards) {
    assert.ok(a.id && a.buyer_siret && a.notified, JSON.stringify(a));
  }
});

test("DECP: stats group by year", async () => {
  const r = await deps.decp.stats({ group_by: "year", cpv: "72" });
  assert.ok(r.rows.length > 0);
  assert.equal(typeof r.rows[0].year, "number");
  assert.ok(r.rows[0].year >= r.rows.at(-1).year);
});
