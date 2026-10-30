import { loadEmails,reciprocalRankFusion,searchWithBM25,searchWithEmbeddings } from "@/app/search";
import { tool } from "ai";
import {z} from "zod";
export const searchTool = tool({
  description: "搜索邮件工具，支持 BM25 和 Embedding 检索",
  inputSchema:z.object({
    keywords:z
      .array(z.string())
      .optional()
      .describe("用于 BM25 检索的精确关键词（人名、数值、特定术语）"),
    searchQuery:z
      .string()
      .optional()
      .describe("用于语义检索的自然语言查询（宽泛概念）"),
  }),
  execute:async ({keywords,searchQuery})=>{
    console.log("keywords:",keywords);
    console.log("searchQuery:",searchQuery);
    const emails = await loadEmails();
    const bm25Results = keywords ? await searchWithBM25(keywords,emails) : [];
    const embeddingResults = searchQuery ? await searchWithEmbeddings(searchQuery,emails) : [];
    console.log("BM25 结果数:", bm25Results.length);
    console.log("Embedding 结果数:", embeddingResults.length);
    const rrfResults = reciprocalRankFusion([
      bm25Results.slice(0, 30), // Only take the top 30 results from each search
      embeddingResults.slice(0, 30), // Only take the top 30 results from each search
    ]);
    const topEmails = rrfResults
      .slice(0, 10)
      .filter((r) => r.score > 0) // Only return emails with a score greater than 0
      .map((r) => ({
        id: r.email.id,
        from: r.email.from,
        to: r.email.to,
        subject: r.email.subject,
        // 只截取正文前 400 字符：10 封全文约 7000+ 字符，
        // 多轮对话累积会撑爆 Ollama 默认 4096 token 上下文
        body: r.email.body.slice(0, 400),
        timestamp: r.email.timestamp,
        score: r.score,
      }));
    console.log("最终返回邮件数:", topEmails.length);
    if (topEmails.length > 0) {
      console.log("第一封邮件主题:", topEmails[0].subject);
    }
    return topEmails;
  }
})