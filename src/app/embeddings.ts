import crypto from "crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

// 模型名写进 key：换 embedding 模型时旧缓存自动失效，避免维度混用
const CACHE_KEY = "bge-m3";

export const getEmbeddingCacheKey = (content: string) => {
  const hash = crypto
    .createHash("sha256")
    .update(content)
    .digest("hex")
    .slice(0, 10);

  return `${CACHE_KEY}-${hash}`;
};

// 批量读取：一次查询取回所有命中项，避免逐条往返数据库
export const getCachedEmbeddings = async (
  contents: string[]
): Promise<Map<string, number[]>> => {
  if (contents.length === 0) return new Map();
  const keys = [...new Set(contents.map(getEmbeddingCacheKey))];
  const rows = await prisma.embeddingCache.findMany({
    where: { key: { in: keys } },
    select: { key: true, embedding: true },
  });
  return new Map(
    rows.map((row) => [row.key, row.embedding as unknown as number[]])
  );
};

// 批量写入：主键冲突时跳过
export const writeEmbeddingsToCache = async (
  entries: { content: string; embedding: number[] }[]
) => {
  if (entries.length === 0) return;
  await prisma.embeddingCache.createMany({
    data: entries.map(({ content, embedding }) => ({
      key: getEmbeddingCacheKey(content),
      model: CACHE_KEY,
      embedding: embedding as unknown as Prisma.InputJsonValue,
    })),
    skipDuplicates: true,
  });
};
