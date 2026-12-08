import { createServer } from "node:http";
import { Queue, KeyConflict } from "./queue.js";
import { InputError, parseSales } from "./report.js";

export function api(queue: Queue) {
  return createServer(async (req, res) => {
    function send(code: number, value: unknown) {
      res.writeHead(code, { "content-type": "application/json" });
      res.end(JSON.stringify(value) + "\n");
    }
    try {
      if (req.method === "POST" && req.url === "/reports") {
        const key = req.headers["idempotency-key"];
        if (typeof key !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(key))
          return send(400, {
            error:
              "Supply an Idempotency-Key of 1–80 letters, numbers, hyphens or underscores.",
          });
        if (
          req.headers["content-type"]?.split(";")[0].trim() !==
          "application/json"
        )
          return send(415, { error: "Use application/json." });
        const chunks: Buffer[] = [];
        let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (size > 65536) return send(413, { error: "Body exceeds 64 KiB." });
          chunks.push(chunk);
        }
        const job = queue.enqueue(
          key,
          parseSales(JSON.parse(Buffer.concat(chunks).toString("utf8"))),
        );
        res.setHeader("Location", "/reports/" + job.id);
        return send(job.replay ? 200 : 202, job);
      }
      const match = /^\/reports\/([a-f0-9-]{36})$/.exec(req.url ?? "");
      if (req.method === "GET" && match) {
        const job = queue.get(match[1]);
        return job ? send(200, job) : send(404, { error: "Report not found." });
      }
      send(404, { error: "Route not found." });
    } catch (e) {
      if (e instanceof KeyConflict)
        return send(409, {
          error: "This key already identifies different input.",
        });
      if (e instanceof InputError) return send(400, { error: e.message });
      if (e instanceof SyntaxError)
        return send(400, { error: "Invalid JSON." });
      send(500, { error: "Unable to process request." });
    }
  });
}
