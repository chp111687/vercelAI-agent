import BM25 from "okapibm25";
import fs from "fs/promises";
import path from "path";
import { embedMany,embed,cosineSimilarity } from "ai";
import { embeddingModel } from "../../shared/model";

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

// BM25 关键词检索：把每封邮件的主题+正文拼成语料，返回带分数的排名
export async function searchWithBM25(keywords: string[], emails: Email[]) {
  const corpus = emails.map((email) => `${email.subject} ${email.body}`);
  const scores: number[] = (BM25 as any)(corpus, keywords);
  return scores
    .map((score, index) => ({ score, email: emails[index] }))
    .sort((a, b) => b.score - a.score);
}

export async function searchWithEmbeddings(query:string,emails:Email[]){
  // 加载邮件 embedding 缓存
  const embeddings = await loadOrGenerateEmbeddings(emails);
  // 查询 embedding
  const { embedding:queryEmbedding } = await embed({
    model: embeddingModel,
    value: query
  });
  // 计算相似度（找不到对应邮件的条目直接丢弃，保证 email 一定存在）
  const results = embeddings
    .map(({id,embedding})=>{
      const email = emails.find(e=>e.id===id);
      if (!email) return null;
      const score = cosineSimilarity(queryEmbedding,embedding);
      return {email,score};
    })
    .filter((r): r is { email: Email; score: number } => r !== null)
  console.log("结果:",results.length);
  return results.sort((a,b)=>b.score-a.score);
}
const RRF_K = 60; // Reciprocal Rank Fusion 参数
// Reciprocal Rank Fusion：多轮搜索结果融合，返回带分数的排名
export function reciprocalRankFusion(
  // 多轮搜索结果
  rankings: { email: Email ; score: number }[][]
): { email: Email; score: number }[] {
  // 计算每封邮件的 RRF 分数
  const rrfScores = new Map<string, number>();
  // 记录每封邮件的对象，避免重复查找
  const emailMap = new Map<string, Email>();
  // 遍历每轮搜索结果
  rankings.forEach((ranking) => {
    // 遍历每轮搜索结果中的每封邮件
    ranking.forEach((item,rank)=>{
      // 计算 RRF 分数：1/(K+rank+1)，rank 从 0 开始
      const currentScore = rrfScores.get(item.email.id) || 0;
      // RRF 公式
      const contribution = 1 / (RRF_K + rank + 1); // RRF 公式
      // 累加 RRF 分数
      rrfScores.set(item.email.id, currentScore + contribution);
      // 记录邮件对象
      emailMap.set(item.email.id, item.email);
    })
  })
  // 返回按 RRF 分数排序的结果
 return Array.from(rrfScores.entries())

  .sort(([,scoreA],[,scoreB])=>scoreB-scoreA)
  .map(([emailId,score])=>({
    score,
    email: emailMap.get(emailId)!
  })) 
}
// BM25 + Embedding 检索融合：先 BM25 检索，再 Embedding 检索，最后 RRF 融合
export const searchWithRRF = async (query:string,emails:Email[])=>{
  // 使用 BM25 检索
  const bm25Ranking = await searchWithBM25(
    query.toLowerCase().split(" "),
    emails
  )
  // 使用 Embedding 检索
  const embeddingRanking = await searchWithEmbeddings(query,emails);

  // 修复"永远547条"：融合前先过滤，否则 BM25/向量 的全排名都参与融合，
  // 每封邮件都拿到恒正的 RRF 分，页面 filter(score>0) 拦不住 → 返回全体
  // BM25 只保留真正命中的（score>0）
  const bm25Hits = bm25Ranking.filter((r) => r.score > 0);
  // 向量检索只取相似度最高的 top-100，避免把全量邮件都算进 RRF
  const EMBED_TOP_K = 100;
  const embeddingHits = embeddingRanking.slice(0, EMBED_TOP_K);

  // RRF 融合（只融合相关结果）
  const finalRanking = reciprocalRankFusion([bm25Hits, embeddingHits]);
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
const getEmbeddingFilePath = (id: string) =>
  path.join(CACHE_DIR, `${CACHE_KEY}-${id}.json`);

// 加载或生成邮件 embedding：已缓存的读文件，未缓存的批量调 bge-m3 生成并写回
export async function loadOrGenerateEmbeddings(
  emails: Email[]
): Promise<{ id: string; embedding: number[] }[]> {
  await fs.mkdir(CACHE_DIR, { recursive: true });

  const results: { id: string; embedding: number[] }[] = [];
  const uncachedEmails: Email[] = [];

  for (const email of emails) {
    try {
      const cached = await fs.readFile(getEmbeddingFilePath(email.id), "utf-8");
      const data = JSON.parse(cached);
      results.push({ id: email.id, embedding: data.embedding });
    } catch {
      uncachedEmails.push(email); // 缓存未命中，需要生成
    }
  }

  if (uncachedEmails.length > 0) {
    console.log(`正在为 ${uncachedEmails.length} 封邮件生成 embedding`);
    const BATCH_SIZE = 99;
    for (let i = 0; i < uncachedEmails.length; i += BATCH_SIZE) {
      const batch = uncachedEmails.slice(i, i + BATCH_SIZE);
      console.log(`正在处理：第 ${Math.floor(i / BATCH_SIZE) + 1} 批 / 共 ${Math.ceil(uncachedEmails.length / BATCH_SIZE)} 批`);

      // 调用 bge-m3 生成 embedding
      const { embeddings } = await embedMany({
        model: embeddingModel,
        values: batch.map((e) => `${e.subject} ${e.body}`),
      });
      // 写回缓存文件
      for (let j = 0; j < batch.length; j++) {
        const email = batch[j];
        const embedding = embeddings[j];
        await fs.writeFile(
          getEmbeddingFilePath(email.id),
          JSON.stringify({ id: email.id, embedding })
        );
        results.push({ id: email.id, embedding });
      }
    }
  }

  return results;
}
