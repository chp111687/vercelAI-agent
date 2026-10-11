"use server";

import {
  loadMemories,
  getMemory,
  createMemory,
  deleteMemory,
  DB,
} from "@/lib/persistence-layer";

/**
 * 服务端操作：获取全部记忆
 */
export async function getMemoriesAction(): Promise<DB.Memory[]> {
  return await loadMemories();
}

/**
 * 服务端操作：根据 ID 获取单条记忆
 */
export async function getMemoryAction(opts: {
  memoryId: string;
}): Promise<DB.Memory | null> {
  return await getMemory(opts.memoryId);
}

/**
 * 服务端操作：创建一条新记忆
 */
export async function createMemoryAction(opts: {
  title: string;
  content: string;
}): Promise<DB.Memory> {
  const memory = await createMemory({
    id: crypto.randomUUID(),
    title: opts.title,
    content: opts.content,
  });

  return memory;
}

/**
 * 服务端操作：删除一条记忆
 */
export async function deleteMemoryAction(opts: {
  memoryId: string;
}): Promise<boolean> {
  const result = await deleteMemory(opts.memoryId);

  return result;
}
