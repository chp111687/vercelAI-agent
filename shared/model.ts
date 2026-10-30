import {createOpenAI} from "@ai-sdk/openai";
// ---- 本地 Ollama ----
const OLLAMA_BASE_URL =
  process.env.OLLAMA_BASE_URL ?? 'http://localhost:11434/v1';
const OLLAMA_NATIVE_CHAT_URL = 'http://localhost:11434/api/chat';
const CHAT_MODEL = process.env.OLLAMA_CHAT_MODEL ?? 'qwen3.5:9b'; // 主模型（原 google(...)）；关思考靠 system prompt 末尾 /no_think 标志
const EMBED_MODEL = process.env.OLLAMA_EMBED_MODEL ?? 'bge-m3'; // 嵌入模型（本机已拉取）
const ollama = () =>
  createOpenAI({
    baseURL: OLLAMA_BASE_URL,
    apiKey: 'ollama',
  });
export const ollamaChat = ollama().chat(CHAT_MODEL)
export const embeddingModel = ollama().textEmbeddingModel(EMBED_MODEL);