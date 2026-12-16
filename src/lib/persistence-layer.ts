import { MyMessage } from "@/app/api/chat/route";
import type { UIMessage } from "ai";
import { promises as fs } from "fs";
import { join } from "path";

export namespace DB {
  // 持久化层的类型定义
  export interface Chat {
    id: string;
    title: string;
    messages: MyMessage[];
    llmSummary?: ChatLLMSummary; // LLM生成的总结
    createdAt: string;
    updatedAt: string;
  }

  export interface Memory {
    id: string;
    title: string;
    content: string;
    createdAt: string;
    updatedAt: string;
  }

  export interface PersistenceData {
    chats: DB.Chat[];
    memories: DB.Memory[];
  }
}
export interface ChatLLMSummary {
    /**
     * 2-4 个关键词，用于识别后续相似对话
     */
    tags: string[];
    /**
     * 一句话描述本次对话达成的目标
     */
    summary: string;
    /**
     * 本次对话里效果最好的思路或策略
     */
    whatWorkedWell: string;
    /**
     * 需要规避的关键坑点、无效做法
     */
    whatToAvoid: string;
}

// 数据存储文件路径
const DATA_FILE_PATH = join(process.cwd(), "data", "db.local.json");
const TEMP_DATA_FILE_PATH = `${DATA_FILE_PATH}.tmp`;

// 整个数据文件是读-改-写覆盖，所有写操作必须串行，避免并发请求互相覆盖
let writeQueue: Promise<void> = Promise.resolve();

function withWriteLock<T>(fn: () => Promise<T>): Promise<T> {
  const result = writeQueue.then(fn, fn);
  writeQueue = result.then(
    () => undefined,
    () => undefined
  );
  return result;
}

/**
 * 确保数据目录存在
 */
async function ensureDataDirectory(): Promise<void> {
  const dataDir = join(process.cwd(), "data");
  try {
    await fs.access(dataDir);
  } catch {
    await fs.mkdir(dataDir, { recursive: true });
  }
}

async function loadChatsRaw(): Promise<DB.Chat[]> {
  try {
    await ensureDataDirectory();
    const data = await fs.readFile(DATA_FILE_PATH, "utf-8");
    const parsed: DB.PersistenceData = JSON.parse(data);
    return (parsed.chats || []).sort(
      (a, b) =>
        new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );
  } catch (error) {
    // 文件不存在或内容无效时，返回空数组
    return [];
  }
}

async function loadMemoriesRaw(): Promise<DB.Memory[]> {
  try {
    await ensureDataDirectory();
    const data = await fs.readFile(DATA_FILE_PATH, "utf-8");
    const parsed: DB.PersistenceData = JSON.parse(data);
    return (parsed.memories || []).sort(
      (a, b) =>
        new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );
  } catch (error) {
    // 文件不存在或内容无效时，返回空数组
    return [];
  }
}

async function writeData(chats: DB.Chat[], memories: DB.Memory[]): Promise<void> {
  await ensureDataDirectory();
  const data: DB.PersistenceData = { chats, memories };
  // 先写临时文件再原子替换，避免读操作读到写了一半的 JSON
  await fs.writeFile(TEMP_DATA_FILE_PATH, JSON.stringify(data, null, 2), "utf-8");
  await fs.rename(TEMP_DATA_FILE_PATH, DATA_FILE_PATH);
}

/**
 * 从 JSON 文件加载所有会话
 */
export async function loadChats(): Promise<DB.Chat[]> {
  return loadChatsRaw();
}

/**
 * 将所有会话保存到 JSON 文件
 */
export async function saveChats(chats: DB.Chat[]): Promise<void> {
  await withWriteLock(async () => {
    const memories = await loadMemoriesRaw();
    await writeData(chats, memories);
  });
}

/**
 * 创建一个新会话
 */
export async function createChat(opts: {
  id: string;
  title: string;
  initialMessages: MyMessage[];
}): Promise<DB.Chat> {
  return withWriteLock(async () => {
    const chats = await loadChatsRaw();
    const memories = await loadMemoriesRaw();
    const now = new Date().toISOString();

    const newChat: DB.Chat = {
      id: opts.id,
      title: opts.title,
      messages: opts.initialMessages,
      createdAt: now,
      updatedAt: now,
    };

    chats.push(newChat);
    await writeData(chats, memories);

    return newChat;
  });
}

/**
 * 根据 ID 获取会话
 */
export async function getChat(chatId: string): Promise<DB.Chat | null> {
  const chats = await loadChats();
  return chats.find((chat) => chat.id === chatId) || null;
}

/**
 * 更新会话的消息列表
 */
export async function appendToChatMessages(
  chatId: string,
  messages: MyMessage[]
): Promise<DB.Chat | null> {
  return withWriteLock(async () => {
    const chats = await loadChatsRaw();
    const memories = await loadMemoriesRaw();
    const chatIndex = chats.findIndex((chat) => chat.id === chatId);

    if (chatIndex === -1) {
      return null;
    }

    chats[chatIndex]!.messages = [...chats[chatIndex]!.messages, ...messages];
    chats[chatIndex]!.updatedAt = new Date().toISOString();

    await writeData(chats, memories);
    return chats[chatIndex]!;
  });
}

/**
 * 删除一个会话
 */
export async function deleteChat(chatId: string): Promise<boolean> {
  return withWriteLock(async () => {
    const chats = await loadChatsRaw();
    const memories = await loadMemoriesRaw();
    const initialLength = chats.length;
    const filteredChats = chats.filter((chat) => chat.id !== chatId);

    if (filteredChats.length === initialLength) {
      return false; // 未找到对应的会话
    }

    await writeData(filteredChats, memories);
    return true;
  });
}

export async function updateChatTitle(
  chatId: string,
  title: string
): Promise<DB.Chat | null> {
  return withWriteLock(async () => {
    const chats = await loadChatsRaw();
    const memories = await loadMemoriesRaw();
    const chatIndex = chats.findIndex((chat) => chat.id === chatId);

    if (chatIndex === -1) {
      return null;
    }

    chats[chatIndex]!.title = title;
    chats[chatIndex]!.updatedAt = new Date().toISOString();

    await writeData(chats, memories);
    return chats[chatIndex]!;
  });
}

/**
 * 从 JSON 文件加载所有记忆
 */
export async function loadMemories(): Promise<DB.Memory[]> {
  return loadMemoriesRaw();
}

/**
 * 根据 ID 获取记忆
 */
export async function getMemory(memoryId: string): Promise<DB.Memory | null> {
  const memories = await loadMemories();
  return memories.find((memory) => memory.id === memoryId) || null;
}

/**
 * 创建一条新记忆
 */
export async function createMemory(opts: {
  id: string;
  title: string;
  content: string;
}): Promise<DB.Memory> {
  return withWriteLock(async () => {
    const chats = await loadChatsRaw();
    const memories = await loadMemoriesRaw();
    const now = new Date().toISOString();

    const newMemory: DB.Memory = {
      id: opts.id,
      title: opts.title,
      content: opts.content,
      createdAt: now,
      updatedAt: now,
    };

    memories.push(newMemory);
    await writeData(chats, memories);

    return newMemory;
  });
}

/**
 * 更新已有记忆
 */
export async function updateMemory(
  memoryId: string,
  opts: {
    title: string;
    content: string;
  }
): Promise<DB.Memory | null> {
  return withWriteLock(async () => {
    const chats = await loadChatsRaw();
    const memories = await loadMemoriesRaw();
    const memoryIndex = memories.findIndex((m) => m.id === memoryId);

    if (memoryIndex === -1) {
      return null;
    }

    memories[memoryIndex]!.title = opts.title;
    memories[memoryIndex]!.content = opts.content;
    memories[memoryIndex]!.updatedAt = new Date().toISOString();

    await writeData(chats, memories);
    return memories[memoryIndex]!;
  });
}

/**
 * 删除一条记忆
 */
export async function deleteMemory(memoryId: string): Promise<boolean> {
  return withWriteLock(async () => {
    const chats = await loadChatsRaw();
    const memories = await loadMemoriesRaw();
    const initialLength = memories.length;
    const filteredMemories = memories.filter((memory) => memory.id !== memoryId);

    if (filteredMemories.length === initialLength) {
      return false; // 未找到对应的记忆
    }

    await writeData(chats, memories);
    return true;
  });
}
/**
 * 更新对话的 LLM 摘要信息
 * @param chatId 对话 ID
 * @param llmSummary LLM 摘要对象
 * @returns 更新后的对话，找不到则返回 null
 */
export async function updateChatLLMSummary(
  chatId: string,
  llmSummary: DB.Chat["llmSummary"]
): Promise<DB.Chat | null> {
  return withWriteLock(async () => {
    const chats = await loadChatsRaw();
    const memories = await loadMemoriesRaw();
    const chatIndex = chats.findIndex((chat) => chat.id === chatId);
    // 未找到对应对话
    if (chatIndex === -1) {
      return null;
    }
    // 覆盖摘要、更新修改时间
    chats[chatIndex]!.llmSummary = llmSummary;
    chats[chatIndex]!.updatedAt = new Date().toISOString();
    await writeData(chats, memories);
    return chats[chatIndex]!;
  });
}
