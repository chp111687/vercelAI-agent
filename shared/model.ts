import {createOpenAI} from "@ai-sdk/openai";

// ---- 阿里云百炼（DashScope，OpenAI 兼容端点）----
// OpenAI 兼容端点（百炼专属网关），同一个 DASHCOPE_API_KEY 即可
const DASHCOPE_BASE_URL = 'https://ws-m4rqumpdydm8k6mg.cn-beijing.maas.aliyuncs.com/compatible-mode/v1';
const DASHCOPE_API_KEY = process.env.DASHCOPE_API_KEY ?? 'dashscope';
const CHAT_MODEL = process.env.OLLAMA_CHAT_MODEL ?? 'qwen4-max'; // 主模型
const EMBED_MODEL = process.env.OLLAMA_EMBED_MODEL ?? 'qwen3.7-text-embedding-flash'; // 嵌入模型

const dashscope = createOpenAI({
  baseURL: DASHCOPE_BASE_URL,
  apiKey: DASHCOPE_API_KEY,
});

// ---- DeepSeek ----
const DEEPSEEK_BASE_URL = 'https://api.deepseek.com'
const DEEPSEEK_API_KEY = process.env.DEEPSEEK_API_KEY ?? 'deepseek';
export const deepseek = createOpenAI({
  baseURL: DEEPSEEK_BASE_URL,
  apiKey: DEEPSEEK_API_KEY,
})
// deepseek-chat 支持 function calling；deepseek-reasoner 不适合工具调用场景
export const deepseekChat = deepseek.chat("deepseek-chat");

// 保持导出名不变，其他文件无需改动
export const ollamaChat = dashscope.chat(CHAT_MODEL)
export const embeddingModel = dashscope.textEmbeddingModel(EMBED_MODEL);
