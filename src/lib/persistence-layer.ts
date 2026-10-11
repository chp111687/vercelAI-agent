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

// 数据存储文件路径
const DATA_FILE_PATH = join(process.cwd(), "data", "db.local.json");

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

/**
 * 从 JSON 文件加载所有会话
 */
export async function loadChats(): Promise<DB.Chat[]> {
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

/**
 * 将所有会话保存到 JSON 文件
 */
export async function saveChats(chats: DB.Chat[]): Promise<void> {
  await ensureDataDirectory();
  const memories = await loadMemories();
  const data: DB.PersistenceData = { chats, memories };
  await fs.writeFile(DATA_FILE_PATH, JSON.stringify(data, null, 2), "utf-8");
}

/**
 * 创建一个新会话
 */
export async function createChat(opts: {
  id: string;
  title: string;
  initialMessages: MyMessage[];
}): Promise<DB.Chat> {
  const chats = await loadChats();
  const now = new Date().toISOString();

  const newChat: DB.Chat = {
    id: opts.id,
    title: opts.title,
    messages: opts.initialMessages,
    createdAt: now,
    updatedAt: now,
  };

  chats.push(newChat);
  await saveChats(chats);

  return newChat;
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
  const chats = await loadChats();
  const chatIndex = chats.findIndex((chat) => chat.id === chatId);

  if (chatIndex === -1) {
    return null;
  }

  chats[chatIndex]!.messages = [...chats[chatIndex]!.messages, ...messages];
  chats[chatIndex]!.updatedAt = new Date().toISOString();

  await saveChats(chats);
  return chats[chatIndex]!;
}

/**
 * 删除一个会话
 */
export async function deleteChat(chatId: string): Promise<boolean> {
  const chats = await loadChats();
  const initialLength = chats.length;
  const filteredChats = chats.filter((chat) => chat.id !== chatId);

  if (filteredChats.length === initialLength) {
    return false; // 未找到对应的会话
  }

  await saveChats(filteredChats);
  return true;
}

export async function updateChatTitle(
  chatId: string,
  title: string
): Promise<DB.Chat | null> {
  const chats = await loadChats();
  const chatIndex = chats.findIndex((chat) => chat.id === chatId);

  if (chatIndex === -1) {
    return null;
  }

  chats[chatIndex]!.title = title;
  chats[chatIndex]!.updatedAt = new Date().toISOString();

  await saveChats(chats);
  return chats[chatIndex]!;
}

/**
 * 从 JSON 文件加载所有记忆
 */
export async function loadMemories(): Promise<DB.Memory[]> {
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

/**
 * 将所有记忆保存到 JSON 文件
 */
async function saveMemories(memories: DB.Memory[]): Promise<void> {
  await ensureDataDirectory();
  const chats = await loadChats();
  const data: DB.PersistenceData = { chats, memories };
  await fs.writeFile(DATA_FILE_PATH, JSON.stringify(data, null, 2), "utf-8");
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
  const memories = await loadMemories();
  const now = new Date().toISOString();

  const newMemory: DB.Memory = {
    id: opts.id,
    title: opts.title,
    content: opts.content,
    createdAt: now,
    updatedAt: now,
  };

  memories.push(newMemory);
  await saveMemories(memories);

  return newMemory;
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
  const memories = await loadMemories();
  const memoryIndex = memories.findIndex((m) => m.id === memoryId);

  if (memoryIndex === -1) {
    return null;
  }

  memories[memoryIndex]!.title = opts.title;
  memories[memoryIndex]!.content = opts.content;
  memories[memoryIndex]!.updatedAt = new Date().toISOString();

  await saveMemories(memories);
  return memories[memoryIndex]!;
}

/**
 * 删除一条记忆
 */
export async function deleteMemory(memoryId: string): Promise<boolean> {
  const memories = await loadMemories();
  const initialLength = memories.length;
  const filteredMemories = memories.filter((memory) => memory.id !== memoryId);

  if (filteredMemories.length === initialLength) {
    return false; // 未找到对应的记忆
  }

  await saveMemories(filteredMemories);
  return true;
}
