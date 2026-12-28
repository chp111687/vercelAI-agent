import { MyMessage } from "@/app/api/chat/route";
import type { UIMessage } from "ai";
import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";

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

// 把数据库记录转换成对外使用的 DB.Chat（JSON 字段转类型、Date 转 ISO 字符串）
function toDBChat(row: {
  id: string;
  title: string;
  messages: Prisma.JsonValue;
  llmSummary: Prisma.JsonValue;
  createdAt: Date;
  updatedAt: Date;
}): DB.Chat {
  return {
    id: row.id,
    title: row.title,
    messages: row.messages as unknown as MyMessage[],
    llmSummary: (row.llmSummary ?? undefined) as unknown as ChatLLMSummary | undefined,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toDBMemory(row: {
  id: string;
  title: string;
  content: string;
  createdAt: Date;
  updatedAt: Date;
}): DB.Memory {
  return {
    id: row.id,
    title: row.title,
    content: row.content,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * 从数据库加载所有会话（按更新时间倒序）
 */
export async function loadChats(): Promise<DB.Chat[]> {
  const rows = await prisma.chat.findMany({ orderBy: { updatedAt: "desc" } });
  return rows.map(toDBChat);
}

/**
 * 将所有会话保存到数据库（删除不再存在的会话、更新其余会话）
 */
export async function saveChats(chats: DB.Chat[]): Promise<void> {
  const keepIds = chats.map((c) => c.id);
  await prisma.$transaction([
    prisma.chat.deleteMany({ where: { id: { notIn: keepIds } } }),
    ...chats.map((chat) =>
      prisma.chat.upsert({
        where: { id: chat.id },
        create: {
          id: chat.id,
          title: chat.title,
          messages: chat.messages as unknown as Prisma.InputJsonValue,
          llmSummary: chat.llmSummary as unknown as Prisma.InputJsonValue | undefined,
          createdAt: new Date(chat.createdAt),
          updatedAt: new Date(chat.updatedAt),
        },
        update: {
          title: chat.title,
          messages: chat.messages as unknown as Prisma.InputJsonValue,
          llmSummary: chat.llmSummary as unknown as Prisma.InputJsonValue | undefined,
          updatedAt: new Date(chat.updatedAt),
        },
      })
    ),
  ]);
}

/**
 * 创建一个新会话
 */
export async function createChat(opts: {
  id: string;
  title: string;
  initialMessages: MyMessage[];
}): Promise<DB.Chat> {
  const row = await prisma.chat.create({
    data: {
      id: opts.id,
      title: opts.title,
      messages: opts.initialMessages as unknown as Prisma.InputJsonValue,
    },
  });
  return toDBChat(row);
}

/**
 * 根据 ID 获取会话
 */
export async function getChat(chatId: string): Promise<DB.Chat | null> {
  const row = await prisma.chat.findUnique({ where: { id: chatId } });
  return row ? toDBChat(row) : null;
}

/**
 * 追加会话的消息列表
 */
export async function appendToChatMessages(
  chatId: string,
  messages: MyMessage[]
): Promise<DB.Chat | null> {
  const existing = await prisma.chat.findUnique({ where: { id: chatId } });
  if (!existing) return null;
  const merged = [
    ...(existing.messages as unknown as MyMessage[]),
    ...messages,
  ];
  const row = await prisma.chat.update({
    where: { id: chatId },
    data: {
      messages: merged as unknown as Prisma.InputJsonValue,
      updatedAt: new Date(),
    },
  });
  return toDBChat(row);
}

/**
 * 删除一个会话
 */
export async function deleteChat(chatId: string): Promise<boolean> {
  try {
    await prisma.chat.delete({ where: { id: chatId } });
    return true;
  } catch {
    return false; // 记录不存在
  }
}

export async function updateChatTitle(
  chatId: string,
  title: string
): Promise<DB.Chat | null> {
  try {
    const row = await prisma.chat.update({
      where: { id: chatId },
      data: { title, updatedAt: new Date() },
    });
    return toDBChat(row);
  } catch {
    return null;
  }
}

/**
 * 从数据库加载所有记忆（按更新时间倒序）
 */
export async function loadMemories(): Promise<DB.Memory[]> {
  const rows = await prisma.memory.findMany({ orderBy: { updatedAt: "desc" } });
  return rows.map(toDBMemory);
}

/**
 * 根据 ID 获取记忆
 */
export async function getMemory(memoryId: string): Promise<DB.Memory | null> {
  const row = await prisma.memory.findUnique({ where: { id: memoryId } });
  return row ? toDBMemory(row) : null;
}

/**
 * 创建一条新记忆
 */
export async function createMemory(opts: {
  id: string;
  title: string;
  content: string;
}): Promise<DB.Memory> {
  const row = await prisma.memory.create({ data: opts });
  return toDBMemory(row);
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
  try {
    const row = await prisma.memory.update({
      where: { id: memoryId },
      data: { ...opts, updatedAt: new Date() },
    });
    return toDBMemory(row);
  } catch {
    return null;
  }
}

/**
 * 删除一条记忆
 */
export async function deleteMemory(memoryId: string): Promise<boolean> {
  try {
    await prisma.memory.delete({ where: { id: memoryId } });
    return true;
  } catch {
    return false;
  }
}

/**
 * 更新对话的 LLM 摘要信息
 */
export async function updateChatLLMSummary(
  chatId: string,
  llmSummary: DB.Chat["llmSummary"]
): Promise<DB.Chat | null> {
  try {
    const row = await prisma.chat.update({
      where: { id: chatId },
      data: {
        llmSummary: llmSummary as unknown as Prisma.InputJsonValue,
        updatedAt: new Date(),
      },
    });
    return toDBChat(row);
  } catch {
    return null;
  }
}
