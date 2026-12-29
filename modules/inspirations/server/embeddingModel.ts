// The embeddings model the map runs on this Mac: Google's EmbeddingGemma (300M parameters, 768 dimensions), its ONNX
// export quantised to 8 bits (about 300 MB, downloaded from Hugging Face once into LIFE_ARCHIVE_MODELS, by default
// ~/.cache/life-archive/models), run by transformers.js on the CPU in a process of its own (embedProcess.ts).
//
// Why this one: it runs here, so nothing of the inspirations leaves the machine to be embedded and the vectors are the
// archive's own; it is the strongest open model of its size on the MTEB benchmarks (late 2025), multilingual (his
// captions are not all English), and trained with prompts that tell a search from a document, so "rainy Sunday calm"
// is read as a question and an item's words as what answers it. Smaller models (MiniLM, bge-small) are quicker but
// read moods and scenes less well; larger ones (Qwen3-Embedding 4B and up) want a GPU runtime this archive does not
// have. Changing the model makes every vector again (each keeps the model it was made by).

import { homedir } from "node:os";
import { join } from "node:path";
import { envSetting } from "life-archive/sdk/server.ts";

export const EMBEDDING_MODEL = {
  id: "onnx-community/embeddinggemma-300m-ONNX",
  dtype: "q8",
  /** How the model is told what a text is (EmbeddingGemma's own prompts). */
  prompts: { query: "task: search result | query: ", document: "title: none | text: " },
} as const;

/** The model as a vector records it. */
export const EMBEDDING_NAME = `${EMBEDDING_MODEL.id} (${EMBEDDING_MODEL.dtype})`;

/** Where the model's files are kept: LIFE_ARCHIVE_MODELS (the environment, then .env.local), else ~/.cache/life-archive/models. */
export const modelsFolder = (): string => {
  const named = envSetting("LIFE_ARCHIVE_MODELS");
  return named ? named.replace(/^~(?=\/|$)/, homedir()) : join(homedir(), ".cache", "life-archive", "models");
};

/** Whether the map's embeddings are switched off (LIFE_ARCHIVE_EMBEDDINGS=off): then nothing is embedded and the map says why. */
export const embeddingsOff = (): boolean => envSetting("LIFE_ARCHIVE_EMBEDDINGS")?.trim().toLowerCase() === "off";

export type EmbedKind = keyof typeof EMBEDDING_MODEL.prompts;
