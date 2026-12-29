// A stand-in for the embeddings model's process (server/embedProcess.ts), for EmbedProcess's tests: it speaks the same
// JSON lines, with testing/embedder.ts's made-up vectors, and behaves as its first argument says:
//
//   ok       says it is ready, then answers every request
//   broken   says "no model here" on stderr and exits at once, never ready
//   crash    says it is ready, then exits at its first request
//   hang     says it is ready, then answers nothing

import { createInterface } from "node:readline";
import { wordsVector } from "./embedder.ts";

const mode = process.argv[2] ?? "ok";
if (mode === "broken") {
  process.stderr.write("no model here\n");
  process.exit(3);
}
process.stdout.write(`${JSON.stringify({ ready: true })}\n`);
for await (const line of createInterface({ input: process.stdin })) {
  if (mode === "crash") process.exit(5);
  if (mode === "hang") continue;
  const { id, texts } = JSON.parse(line) as { id: number; texts: string[] };
  const vectors = texts.map((text) => {
    const v = wordsVector(text);
    return Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString("base64");
  });
  process.stdout.write(`${JSON.stringify({ id, vectors })}\n`);
}
