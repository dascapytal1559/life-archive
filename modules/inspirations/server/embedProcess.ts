// The embeddings model's own process (embedder.ts starts it, `node embedProcess.ts`): loads EmbeddingGemma
// (embeddingModel.ts) with transformers.js, says it is ready, then answers each request, a JSON line on its stdin, with
// one on its stdout, until its stdin closes (its parent stopped or let it go), when it exits.
//
//   in    {"id": 1, "kind": "document" | "query", "texts": ["...", ...]}
//   out   {"ready": true} once, then {"id": 1, "vectors": ["<base64 of float32s>", ...]} or {"id": 1, "error": "..."}
//
// Its own process because the model holds well over a gigabyte while loaded: the server's own memory stays as it was,
// and the process is let go when the map has nothing to embed for a while.

import { createInterface } from "node:readline";
import { AutoModel, AutoTokenizer, env } from "@huggingface/transformers";
import { EMBEDDING_MODEL, modelsFolder, type EmbedKind } from "./embeddingModel.ts";

/** How many texts go through the model at once. */
const BATCH = 16;

const say = (line: object) => process.stdout.write(`${JSON.stringify(line)}\n`);

env.cacheDir = modelsFolder();
const tokenizer = await AutoTokenizer.from_pretrained(EMBEDDING_MODEL.id);
const model = await AutoModel.from_pretrained(EMBEDDING_MODEL.id, { dtype: EMBEDDING_MODEL.dtype });

async function embed(texts: readonly string[], kind: EmbedKind): Promise<string[]> {
  const out: string[] = [];
  for (let start = 0; start < texts.length; start += BATCH) {
    const batch = texts.slice(start, start + BATCH).map((text) => EMBEDDING_MODEL.prompts[kind] + text);
    const inputs = await tokenizer(batch, { padding: true, truncation: true, max_length: 1024 });
    const { sentence_embedding } = (await model(inputs)) as { sentence_embedding: { dims: number[]; data: Float32Array } };
    const [rows, dims] = sentence_embedding.dims as [number, number];
    for (let r = 0; r < rows; r++) {
      const v = sentence_embedding.data.slice(r * dims, (r + 1) * dims);
      let length = 0;
      for (const x of v) length += x * x;
      length = Math.sqrt(length) || 1;
      for (let i = 0; i < v.length; i++) v[i] = v[i]! / length;
      out.push(Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString("base64"));
    }
  }
  return out;
}

say({ ready: true });
for await (const line of createInterface({ input: process.stdin })) {
  if (!line.trim()) continue;
  let id: unknown = null;
  try {
    const request = JSON.parse(line) as { id: number; kind: EmbedKind; texts: string[] };
    id = request.id;
    if (!(request.kind in EMBEDDING_MODEL.prompts) || !Array.isArray(request.texts)) throw new Error("a request is {id, kind: document | query, texts}");
    say({ id, vectors: await embed(request.texts.map(String), request.kind) });
  } catch (error) {
    say({ id, error: (error as Error).message });
  }
}
process.exit(0);
