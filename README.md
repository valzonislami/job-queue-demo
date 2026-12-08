# SQLite report queue

A client sends a batch of sales and gets a report ID back immediately. A separate worker totals revenue by SKU. Resending the same request returns the original ID, even after a restart.

The TypeScript API and worker share a local SQLite database. You can run the example with the included synthetic sales data, without an API key or cloud account.

## Try it

Use Node.js 22.14 or newer. From the repository root:

```sh
npm ci
npm test
npm start
```

Keep the API running. In a second terminal, from the same directory:

```sh
curl -i http://127.0.0.1:3000/reports \
  -H 'Content-Type: application/json' -H 'Idempotency-Key: sample-1' \
  --data-binary @examples/sales.json
npm run worker
```

The first response is `202 Accepted`. Copy the path from its `Location` header into a GET request, e.g. `curl http://127.0.0.1:3000/reports/YOUR-REPORT-ID`. For the included example, the completed job contains:

```json
{
  "totalCents": 1725,
  "bySku": [
    { "sku": "NOTEBOOK", "revenueCents": 1350 },
    { "sku": "PEN", "revenueCents": 375 }
  ]
}
```

Repeat the POST with the same key and input to see a `200` replay. Change a quantity while keeping the same key to see a `409` conflict. The worker processes one job per invocation. Both processes default to the same local `reports.sqlite` file. To start fresh without deleting anything, set `QUEUE_DB` to a new file path in both terminals.

## Three engineering decisions

* **Make retries predictable.** A unique request key and its validated payload are stored in the same transaction. Object field order is normalized. Sale order is part of the request, so reordering rows under the same key produces a conflict.
* **Keep the worker transaction short.** The worker selects a job, computes the result and commits both status and result together. A process exit before commit leaves the job queued. This works because a report has at most 100 rows, runs synchronously and has no external side effects. A slow network call inside this transaction would block other writers; a production worker doing that should claim a lease, commit and do the work outside the transaction.
* **Bound failure.** If the reducer throws, the worker records an attempt. On the third failure the job becomes terminal, allowing later reports to proceed. The API rejects malformed input before queuing and stores money in integer cents.

## Review the code

| File | What to look for |
| --- | --- |
| [src/http.ts](src/http.ts) | HTTP status codes, input limits and report lookup |
| [src/queue.ts](src/queue.ts) | SQLite transactions, replay handling and worker retries |
| [src/report.ts](src/report.ts) | Validation and deterministic aggregation |
| [test/queue.test.ts](test/queue.test.ts) | Persistence, retries and conflicts |
| [test/http.test.ts](test/http.test.ts) | End-to-end HTTP behavior on an ephemeral local port |

The API binds only to localhost. This demo has no authentication, tenant isolation, retention policy or hosted deployment.

## Related work

For a different use of backend queues, see the [Call Intelligence Engine case study](https://valzonislami.dev/project/call-intelligence-engine/). That separate prototype processes synthetic call recordings. No code, audio or assignment materials from it are included here.
