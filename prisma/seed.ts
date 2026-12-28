import fs from "fs/promises";
import path from "path";
import { PrismaClient, Prisma } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const dataDir = path.join(process.cwd(), "data");

  // 1. 导入 memories 与 chats（幂等：主键冲突跳过）
  try {
    const db = JSON.parse(
      await fs.readFile(path.join(dataDir, "db.local.json"), "utf8")
    );
    const memories = (db.memories ?? []).map((m: Record<string, string>) => ({
      id: m.id,
      title: m.title,
      content: m.content,
      createdAt: m.createdAt ? new Date(m.createdAt) : undefined,
      updatedAt: m.updatedAt ? new Date(m.updatedAt) : undefined,
    }));
    const chats = (db.chats ?? []).map((c: Record<string, unknown>) => ({
      id: c.id as string,
      title: c.title as string,
      messages: c.messages as unknown as Prisma.InputJsonValue,
      llmSummary: c.llmSummary
        ? (c.llmSummary as unknown as Prisma.InputJsonValue)
        : Prisma.JsonNull,
      createdAt: c.createdAt ? new Date(c.createdAt as string) : undefined,
      updatedAt: c.updatedAt ? new Date(c.updatedAt as string) : undefined,
    }));
    if (memories.length) {
      await prisma.memory.createMany({ data: memories, skipDuplicates: true });
    }
    if (chats.length) {
      await prisma.chat.createMany({ data: chats, skipDuplicates: true });
    }
    console.log("memories:", memories.length, "chats:", chats.length);
  } catch (e) {
    console.log("跳过 db.local.json（不存在或无法解析）:", (e as Error).message);
  }

  // 2. 批量导入 emails（幂等）
  const emails = JSON.parse(
    await fs.readFile(path.join(dataDir, "emails.json"), "utf8")
  );
  const emailRows = emails.map((e: Record<string, unknown>) => ({
    id: e.id as string,
    threadId: e.threadId as string,
    from: e.from as string,
    to: e.to as Prisma.InputJsonValue,
    cc: (e.cc ?? Prisma.JsonNull) as Prisma.InputJsonValue,
    subject: e.subject as string,
    body: e.body as string,
    timestamp: e.timestamp as string,
    inReplyTo: (e.inReplyTo as string) ?? null,
    references: (e.references ?? Prisma.JsonNull) as Prisma.InputJsonValue,
    labels: (e.labels ?? Prisma.JsonNull) as Prisma.InputJsonValue,
    arcId: (e.arcId as string) ?? null,
    phaseId: (e.phaseId as number) ?? null,
  }));
  const result = await prisma.email.createMany({
    data: emailRows,
    skipDuplicates: true,
  });
  console.log("emails inserted:", result.count, "/", emailRows.length);
  console.log("迁移完成");
}

main()
  .catch((e) => {
    console.error("迁移失败:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
