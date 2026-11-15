import {createOpenAI} from "@ai-sdk/openai";
// ---- 本地 Ollama ----
const OLLAMA_BASE_URL =
  process.env.OLLAMA_BASE_URL ?? 'http://localhost:11434/v1';
const DEEPSEEK_BASE_URL = 'https://api.deepseek.com'
const OLLAMA_NATIVE_CHAT_URL = 'http://localhost:11434/api/chat';
const CHAT_MODEL = process.env.OLLAMA_CHAT_MODEL ?? 'qwen3.5:9b'; // 主模型（原 google(...)）
const EMBED_MODEL = process.env.OLLAMA_EMBED_MODEL ?? 'bge-m3'; // 嵌入模型（本机已拉取）

// Ollama 的 /v1 兼容端点会静默丢弃 think 参数，只有 reasoning_effort: "none"
// 能关掉 qwen3.5 默认开启的思考；否则输出预算被 reasoning 吃光，正文为空。
// 在 fetch 层统一注入，聊天和标题生成都会生效。
const ollamaFetch: typeof fetch = async (input, init) => {
  if (typeof init?.body === 'string' && init.body.includes('"messages"')) {
    const body = JSON.parse(init.body);
    body.reasoning_effort = 'none';
    return fetch(input, { ...init, body: JSON.stringify(body) });
  }
  return fetch(input, init);
};

const ollama = () =>
  createOpenAI({
    baseURL: OLLAMA_BASE_URL,
    apiKey: 'ollama',
    fetch: ollamaFetch,
  });
// ---- DeepSeek ----
const DEEPSEEK_API_KEY = process.env.DEEPSEEK_API_KEY ?? 'deepseek';
export const deepseek = createOpenAI({
  baseURL: DEEPSEEK_BASE_URL,
  apiKey: DEEPSEEK_API_KEY,
})
// deepseek-chat 支持 function calling；deepseek-reasoner 不适合工具调用场景
export const deepseekChat = deepseek.chat("deepseek-chat");
// ---- 本地 Ollama Chat ---
export const ollamaChat = ollama().chat(CHAT_MODEL)
export const embeddingModel = ollama().textEmbeddingModel(EMBED_MODEL);