import test from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { once } from "node:events";
import { Queue } from "../src/queue.js";
import { api } from "../src/http.js";
test("HTTP contract from submission through replay and report retrieval", async (t) => {
  const q = new Queue(":memory:");
  const server = api(q).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    q.close();
  });
  const base = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  const post = (body: string, key = "batch", type = "application/json") =>
    fetch(base + "/reports", {
      method: "POST",
      headers: { "Content-Type": type, "Idempotency-Key": key },
      body,
    });
  const body = JSON.stringify([{ sku: "A", units: 2, unitCents: 2 }]);
  const first = await post(body);
  assert.equal(first.status, 202);
  const { id } = await first.json(),
    url = base + first.headers.get("location");
  assert.equal((await (await fetch(url)).json()).status, "queued");
  const again = await post(body);
  assert.equal(again.status, 200);
  assert.equal((await again.json()).id, id);
  assert.equal(
    (await post(body.replace('"units":2', '"units":1'))).status,
    409,
  );
  q.runOne();
  assert.equal((await (await fetch(url)).json()).result.totalCents, 4);
  assert.equal((await post("{")).status, 400);
  assert.equal((await post("[]")).status, 400);
  assert.equal((await post(body, "", "application/json")).status, 400);
  assert.equal((await post(body, "x", "text/plain")).status, 415);
  assert.equal((await post(" ".repeat(70000))).status, 413);
  assert.equal(
    (await fetch(base + "/reports/00000000-0000-0000-0000-000000000000"))
      .status,
    404,
  );
});
