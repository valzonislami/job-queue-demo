import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Queue, KeyConflict } from "../src/queue.js";
import { parseSales, summarize } from "../src/report.js";
const sales = parseSales([{ sku: "PEN", units: 3, unitCents: 125 }]);

test("rejects fractional units, negative prices and oversized batches", () => {
  for (const value of [
    [{ ...sales[0], units: 0.5 }],
    [{ ...sales[0], unitCents: -1 }],
    Array(101).fill(sales[0]),
    [],
  ])
    assert.throws(() => parseSales(value));
});
test("adds duplicate SKUs in cents and returns stable output order", () => {
  const notebook = { sku: "NOTEBOOK", units: 1, unitCents: 450 };
  assert.deepEqual(summarize([...sales, { ...notebook, units: 2 }, notebook]), {
    totalCents: 1725,
    bySku: [
      { sku: "NOTEBOOK", revenueCents: 1350 },
      { sku: "PEN", revenueCents: 375 },
    ],
  });
});
test("a replay returns the same job, conflicting input leaves it unchanged", (t) => {
  const q = new Queue(":memory:");
  t.after(() => q.close());
  const { id } = q.enqueue("order", sales);
  assert.deepEqual(q.enqueue("order", sales), { id, replay: true });
  assert.throws(
    () => q.enqueue("order", [{ ...sales[0], units: 2 }]),
    KeyConflict,
  );
  assert.ok(q.runOne());
  assert.equal(q.get(id)?.result.totalCents, 375);
  assert.equal(q.runOne(), false);
});
test("queued and completed reports survive reopening the database", () => {
  const dir = mkdtempSync(join(tmpdir(), "queue-demo-")),
    db = join(dir, "queue.sqlite");
  try {
    let q = new Queue(db);
    let id: string;
    try {
      id = q.enqueue("restart", sales).id;
    } finally {
      q.close();
    }
    q = new Queue(db);
    try {
      assert.equal(q.get(id)?.status, "queued");
      q.runOne();
    } finally {
      q.close();
    }
    q = new Queue(db);
    try {
      assert.equal(q.get(id)?.status, "done");
      assert.equal(q.runOne(), false);
    } finally {
      q.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
test("a failing job stops after three attempts and the next report can run", (t) => {
  const q = new Queue(":memory:");
  t.after(() => q.close());
  const bad = q.enqueue("first", sales).id,
    good = q.enqueue("second", sales).id;
  for (let i = 1; i <= 3; i++) {
    q.runOne(() => {
      throw new Error("synthetic failure");
    });
    assert.equal(q.get(bad)?.attempts, i);
  }
  assert.equal(q.get(bad)?.status, "failed");
  assert.equal(q.get(bad)?.result, null);
  q.runOne();
  assert.equal(q.get(good)?.status, "done");
  assert.equal(q.runOne(), false);
});
