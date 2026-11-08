import BM25 from "okapibm25";
import fs from "fs/promises";
import path from "path";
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
// BM25 关键词检索：把每封邮件的主题+正文拼成语料，返回带分数的排名
export async function searchWithBM25(keywords: string[], emailChunks: EmailChunk[]) {
  const corpus = emailChunks.flatMap((emailChunk) =>   emailChunkToText(emailChunk));
  const scores: number[] = (BM25 as any)(corpus, keywords);
  return scores
    .map((score, index) => ({ score, email: emailChunks[index] }))
    .sort((a, b) => b.score - a.score);
}

export async function searchWithEmbeddings(query:string,emailChunks:EmailChunk[]){
  // 加载邮件 embedding 缓存
  const embeddings = await loadOrGenerateEmbeddings(emailChunks);
  // 查询 embedding
  const { embedding:queryEmbedding } = await embed({
    model: embeddingModel,
    value: query
  });
  // 计算相似度（找不到对应邮件的条目直接丢弃，保证 email 一定存在）
  const results = embeddings.map(({id,embedding})=>{
    const email = emailChunks.find(e=>e.id===id)!;
    const score = cosineSimilarity(queryEmbedding,embedding);
    return {email,score};
  })

  return results.sort((a,b)=>b.score-a.score);
}
const RRF_K = 60; // Reciprocal Rank Fusion 参数
// Reciprocal Rank Fusion：多轮搜索结果融合，返回带分数的排名
export function reciprocalRankFusion(
  // 多轮搜索结果
  rankings: { email: EmailChunk; score: number }[][]
): { email: EmailChunk; score: number }[] {
  // 计算每封邮件的 RRF 分数
  const rrfScores = new Map<string, number>();
  // 记录每封邮件的对象，避免重复查找
  const emailMap = new Map<string, EmailChunk>();
  // 遍历每轮搜索结果
  rankings.forEach((ranking) => {
    // 遍历每轮搜索结果中的每封邮件
    ranking.forEach((item,rank)=>{
      // 计算 RRF 分数：1/(K+rank+1)，rank 从 0 开始
      const emailChunkId = `${item.email.id}-${item.email.index}`;
      const currentScore = rrfScores.get(emailChunkId) || 0;
      const contribution = 1 / (RRF_K + rank + 1);
      // 累加 RRF 分数
      rrfScores.set(emailChunkId, currentScore + contribution);
      // 记录邮件对象
      emailMap.set(emailChunkId, item.email);
    })
  })
  // 返回按 RRF 分数排序的结果
 return Array.from(rrfScores.entries())

  .sort(([,scoreA],[,scoreB])=>scoreB-scoreA)
  .map(([emailChunkId,score])=>({
    score,
    email: emailMap.get(emailChunkId)!
  })) 
}
// BM25 + Embedding 检索融合：先 BM25 检索，再 Embedding 检索，最后 RRF 融合
export const searchWithRRF = async (query:string,emails:Email[])=>{
  const emailChunks = await chunkEmails(emails);
  // 使用 BM25 检索
  const bm25Ranking = await searchWithBM25(
    query.toLowerCase().split(" "),
    emailChunks
  )
  // 使用 Embedding 检索
  const embeddingRanking = await searchWithEmbeddings(query,emailChunks);

  const finalRanking = reciprocalRankFusion([bm25Ranking,embeddingRanking]);

  // RRF 融合（只融合相关结果）

  return finalRanking;
}
// 加载邮件（data/emails.json）
export async function loadEmails(): Promise<Email[]> {
  const filePath = path.join(process.cwd(), "data", "emails.json");
  const fileContents = await fs.readFile(filePath, "utf8");
  return JSON.parse(fileContents) as Email[];
}

// ---------- embedding 存 JSON 文件缓存（不连数据库）----------
const CACHE_DIR = path.join(process.cwd(), "data", "embeddings");
// 模型名写进文件名：换 embedding 模型时旧缓存自动失效，避免维度混用
const CACHE_KEY = "bge-m3";
export const emailChunkToText = (emailChunk: EmailChunk) => `${emailChunk.subject} ${emailChunk.chunk}`;
export const emailToText = (email: Email) => `${email.subject} ${email.body}`;
const getEmbeddingFilePath = (id: string) =>
  path.join(CACHE_DIR, `${CACHE_KEY}-${id}.json`);

// 加载或生成邮件 embedding：已缓存的读文件，未缓存的批量调 bge-m3 生成并写回
export async function loadOrGenerateEmbeddings(
  emailChunks: EmailChunk[]
): Promise<{ id: string; embedding: number[] }[]> {
  await ensureEmbeddingsCacheDirectory();

  const results: { id: string; embedding: number[] }[] = [];
  const uncachedEmailChunks: EmailChunk[] = [];

  for (const emailChunk of emailChunks) {
    const cachedEmbedding =await getCachedEmbedding(emailChunkToText(emailChunk));
    if(cachedEmbedding !== null)
    {
      results.push({ id: emailChunk.id, embedding: cachedEmbedding });
    }
  }

  if (uncachedEmailChunks.length > 0) {
    console.log(`正在为 ${uncachedEmailChunks.length} 个邮件块生成 embedding`);
    const BATCH_SIZE = 99;
    for (let i = 0; i < uncachedEmailChunks.length; i += BATCH_SIZE) {
      const batch = uncachedEmailChunks.slice(i, i + BATCH_SIZE);
      console.log(`正在处理：第 ${Math.floor(i / BATCH_SIZE) + 1} 批 / 共 ${Math.ceil(uncachedEmailChunks.length / BATCH_SIZE)} 批`);

      // 调用 bge-m3 生成 embedding
      const { embeddings } = await embedMany({
        model: embeddingModel,
        values: batch.map(e=>emailChunkToText(e)),
      });
      // 写回缓存文件
      for (let j = 0; j < batch.length; j++) {
        const emailChunk = batch[j];
        const embedding = embeddings[j];
        await writeEmbeddingToCache(emailChunkToText(emailChunk), embedding); // 写回缓存文件
        results.push({ id: emailChunk.id, embedding });
      }
    }
  }

  return results;
}
