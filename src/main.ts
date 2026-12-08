import { Queue } from "./queue.js";
import { api } from "./http.js";
const q = new Queue(process.env.QUEUE_DB ?? "reports.sqlite");
if (process.argv[2] === "api") {
  const port = Number(process.env.PORT ?? 3000);
  const server = api(q).listen(port, "127.0.0.1", () =>
    console.log("API on http://127.0.0.1:" + port),
  );
  for (const signal of ["SIGINT", "SIGTERM"])
    process.once(signal, () => server.close(() => q.close()));
} else if (process.argv[2] === "worker") {
  try {
    console.log(q.runOne() ? "Processed one queued report." : "Queue empty.");
  } finally {
    q.close();
  }
} else {
  q.close();
  console.error("Choose api or worker.");
  process.exitCode = 1;
}
