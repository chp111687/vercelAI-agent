import fs from "fs/promises";
import path from "path";
import { PrismaClient, Prisma } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const dir = path.join(process.cwd(), "data", "embeddings");
  let files: string[] = [];
  try {
    files = (await fs.readdir(dir)).filter((f) => f.endsWith(".json"));
  } catch {
    console.log("跳过：本地没有 data/embeddings 目录");
    return;
  }

  // key 与运行时 getEmbeddingCacheKey 一致，由文件名还原
  const rows: { key: string; model: string; embedding: Prisma.InputJsonValue }[] = [];
  for (const file of files) {
    const embedding = JSON.parse(await fs.readFile(path.join(dir, file), "utf8"));
    rows.push({
      key: file.replace(/\.json$/, ""),
      model: "bge-m3",
      embedding: embedding as Prisma.InputJsonValue,
    });
  }

  let inserted = 0;
  const CHUNK = 100;
  for (let i = 0; i < rows.length; i += CHUNK) {
    const result = await prisma.embeddingCache.createMany({
      data: rows.slice(i, i + CHUNK),
      skipDuplicates: true,
    });
    inserted += result.count;
  }
  console.log(`embedding cache inserted: ${inserted} / ${rows.length}`);
}

main()
  .catch((e) => {
    console.error("迁移失败:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
