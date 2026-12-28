import BM25 from "okapibm25";
import fs from "fs/promises";
import path from "path";
import { prisma } from "@/lib/prisma";
import { embedMany,embed,cosineSimilarity } from "ai";
import { embeddingModel } from "../../shared/model";
import { ensureEmbeddingsCacheDirectory,getCachedEmbedding,writeEmbeddingToCache } from "./embeddings";
import { RecursiveCharacterTextSplitter } from "@langchain/textsplitters";
export interface Email {
  id: string;
  threadId: string;
  from: string;
  to: string | string[];
  cc?: string[];
  subject: string;
  body: string;
  timestamp: string;
  inReplyTo?: string;
  references?: string[];
  labels?: string[];
  arcId?: string;
  phaseId?: number;
}
export interface EmailChunk {
  id: string;
  subject: string;
  chunk: string;
  index: number;
  totalChunks: number;
  from: string;
  to: string | string[];
  timestamp: string;
}
//初始化文本切分器
const textSplitter = new RecursiveCharacterTextSplitter({
  chunkSize: 1000,
  chunkOverlap: 50,
  separators: ["\n\n", "\n", " ", ""],
})
// 切分邮件正文（主题+正文）
export const chunkEmails = async (emails: Email[]) => {
  // 先把每封邮件的主题+正文拼成语料，再切分成 chunk
  const emailWithChunks: EmailChunk[] = [];
  // 遍历每封邮件 
  for(const email of emails){
    // 切分邮件正文（主题+正文）
    const chunks = await textSplitter.splitText(emailToText(email));
    // 遍历每个 chunk，生成 EmailChunk 对象
    chunks.forEach((chunk,index)=>{
      // 生成 EmailChunk 对象
      emailWithChunks.push({
        id:email.id,
        subject:email.subject,
        chunk,
        index,
        totalChunks:chunks.length,
        from:email.from,
        to:email.to,
        timestamp:email.timestamp
      })
    })
  }
  return emailWithChunks;
}
// BM25 关键词检索：把item(可以是邮件或者记忆)的主题+正文拼成语料，返回带分数的排名
export async function searchWithBM25<T>(keywords: string[], items:T[],itemToText:(item:T)=>string) {
  const corpus = items.flatMap((item) =>   itemToText(item));
  const scores: number[] = (BM25 as any)(corpus, keywords);
  return scores
    .map((score, index) => ({ score, item: items[index] }))
    .sort((a, b) => b.score - a.score);
}

export async function searchWithEmbeddings<T>(query:string,items:T[],toText:(item:T)=>string){
  // 加载邮件 embedding 缓存
  const embeddings = await loadOrGenerateEmbeddings(items,toText);
  // 查询 embedding
  const { embedding:queryEmbedding } = await embed({
    model: embeddingModel,
    value: query
  });
  // 计算相似度（找不到对应邮件的条目直接丢弃，保证 email 一定存在）
  const results = embeddings.map(({item,embedding})=>{

    const score = cosineSimilarity(queryEmbedding,embedding);
    return {item,score};
  })

  return results.sort((a,b)=>b.score-a.score);
}
const RRF_K = 60; // Reciprocal Rank Fusion 参数
// Reciprocal Rank Fusion：多轮搜索结果融合，返回带分数的排名
export function reciprocalRankFusion<T>(
  // 多轮搜索结果
  rankings: { item:T ; score: number }[][],
  toId:(item:T)=>string
): { item: T; score: number }[] {
  // 计算每封邮件的 RRF 分数
  const rrfScores = new Map<string, number>();
  // 记录每封邮件的对象，避免重复查找
  const itemMap = new Map<string, T>();
  // 遍历每轮搜索结果
  rankings.forEach((ranking) => {
    // 遍历每轮搜索结果中的每封邮件
    ranking.forEach((item,rank)=>{
      // 计算 RRF 分数：1/(K+rank+1)，rank 从 0 开始
      const itemId = toId(item.item);
      const currentScore = rrfScores.get(itemId) || 0;
      const contribution = 1 / (RRF_K + rank + 1);
      // 累加 RRF 分数
      rrfScores.set(itemId, currentScore + contribution);
      // 记录邮件对象
      itemMap.set(itemId, item.item);
    })
  })
  // 返回按 RRF 分数排序的结果
 return Array.from(rrfScores.entries())

  .sort(([,scoreA],[,scoreB])=>scoreB-scoreA)
  .map(([itemId,score])=>({
    score,
    item: itemMap.get(itemId)!
  })) 
}
// BM25 + Embedding 检索融合：先 BM25 检索，再 Embedding 检索，最后 RRF 融合
export const searchEmailsWithRRF = async (query:string,emails:Email[])=>{
  const emailChunks = await chunkEmails(emails);
  // 使用 BM25 检索
  const bm25Ranking = await searchWithBM25(
    query.toLowerCase().split(" "),
    emailChunks,
    emailChunkToText
  )
  // 使用 Embedding 检索
  const embeddingRanking = await searchWithEmbeddings(query,emailChunks,emailChunkToText);

  const finalRanking = reciprocalRankFusion([bm25Ranking,embeddingRanking], emailToId);

  // RRF 融合（只融合相关结果）

  return finalRanking;
}
// 加载邮件（Postgres Email 表；data/emails.json 仅作迁移源）
export async function loadEmails(): Promise<Email[]> {
  const rows = await prisma.email.findMany();
  return rows.map((row) => ({
    id: row.id,
    threadId: row.threadId,
    from: row.from,
    to: row.to as Email["to"],
    cc: (row.cc ?? undefined) as Email["cc"],
    subject: row.subject,
    body: row.body,
    timestamp: row.timestamp,
    inReplyTo: row.inReplyTo ?? undefined,
    references: (row.references ?? undefined) as Email["references"],
    labels: (row.labels ?? undefined) as Email["labels"],
    arcId: row.arcId ?? undefined,
    phaseId: row.phaseId ?? undefined,
  }));
}

// ---------- embedding 存 JSON 文件缓存（不连数据库）----------
const CACHE_DIR = path.join(process.cwd(), "data", "embeddings");
// 模型名写进文件名：换 embedding 模型时旧缓存自动失效，避免维度混用
const CACHE_KEY = "bge-m3";
export const emailChunkToText = (emailChunk: EmailChunk) => `${emailChunk.subject} ${emailChunk.chunk}`;
export const emailToId = (emailChunk:EmailChunk) => `${emailChunk.id}-${emailChunk.index}`; // 邮件块唯一标识
export const emailToText = (email: Email) => `${email.subject} ${email.body}`;
const getEmbeddingFilePath = (id: string) =>
  path.join(CACHE_DIR, `${CACHE_KEY}-${id}.json`);

// 加载或生成邮件 embedding：已缓存的读文件，未缓存的批量调 bge-m3 生成并写回
export async function loadOrGenerateEmbeddings<T>(
  items:T[],
  toText:(item:T)=>string,
): Promise<{ item: T; embedding: number[] }[]> {
  await ensureEmbeddingsCacheDirectory();

  const results: { item: T; embedding: number[] }[] = [];
  const uncachedItems: T[] = [];

  for (const item of items) {
    const cachedEmbedding =await getCachedEmbedding(toText(item));
    if(cachedEmbedding !== null)
    {
      results.push({ item, embedding: cachedEmbedding });
    }
    else{
      uncachedItems.push(item);
    }
  }

  if (uncachedItems.length > 0) {
    console.log(`正在为 ${uncachedItems.length} 个项生成 embedding`);
    const BATCH_SIZE = 20; // 百炼 qwen3.7-text-embedding-flash 单批上限 20
    for (let i = 0; i < uncachedItems.length; i += BATCH_SIZE) {
      const batch = uncachedItems.slice(i, i + BATCH_SIZE);
      console.log(`正在处理：第 ${Math.floor(i / BATCH_SIZE) + 1} 批 / 共 ${Math.ceil(uncachedItems.length / BATCH_SIZE)} 批`);

      // 调用 bge-m3 生成 embedding
      const { embeddings } = await embedMany({
        model: embeddingModel,
        values: batch.map(toText),
      });
      // 写回缓存文件
      for (let j = 0; j < batch.length; j++) {
        const item = batch[j];
        const embedding = embeddings[j];
        await writeEmbeddingToCache(toText(item), embedding); // 写回缓存文件
        results.push({ item, embedding });
      }
    }
  }

  return results;
}
