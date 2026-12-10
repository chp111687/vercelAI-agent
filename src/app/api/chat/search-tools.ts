import { loadEmails,
  reciprocalRankFusion,
  searchWithBM25,
  searchWithEmbeddings,
  chunkEmails,
  emailToId,
  emailChunkToText
} from "@/app/search";
import { tool,convertToModelMessages,UIMessage } from "ai";
import {z} from "zod";
import { rerankEmails } from "@/app/rerank";

const NUMBER_PASSED_TO_RERANKER = 30;
export const searchTool =(messages:UIMessage[])=> 
  tool({
    description: "同时支持关键词和语义检索邮件。仅返回邮件元数据与摘要片段，如需获取指定邮件的完整内容，请使用 `getEmails` 工具。",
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
      const emailChunks = await chunkEmails(emails);
      const bm25Results = keywords ? await searchWithBM25(keywords,emailChunks,emailChunkToText) : [];
      const embeddingResults = searchQuery ? await searchWithEmbeddings(searchQuery,emailChunks,emailChunkToText) : [];
      console.log("BM25 结果数:", bm25Results.length);
      console.log("Embedding 结果数:", embeddingResults.length);
      const rrfResults = reciprocalRankFusion([
        bm25Results.slice(0, NUMBER_PASSED_TO_RERANKER), //只取前几个结果
        embeddingResults.slice(0, NUMBER_PASSED_TO_RERANKER), //只取前几个结果
      ], emailToId);
      
      const query = [keywords?.join(" "), searchQuery].filter(Boolean).join(" ");// 合并关键词和搜索查询作为 rerank 的输入
      
      const conversationHistory = convertToModelMessages(messages).filter(
        (m)=> m.role === "user" || m.role === "assistant"
      )
      const rerankedResults = await rerankEmails(
        rrfResults.slice(0, NUMBER_PASSED_TO_RERANKER).map((r)=>({
          email: r.item,
          score: r.score
        })),// 只取前几个结果
        query,
        conversationHistory
      );

      // 只返回元数据和摘要片段
      const topEmails = rerankedResults.map((r) => {
        // Get full email to extract threadId
        const fullEmail = emails.find((e) => e.id === r.email.id);
        const snippet = r.email.chunk.slice(0, 150).trim() + (r.email.chunk.length > 150 ? "..." : "");

        return {
          id: r.email.id,
          threadId: fullEmail?.threadId ?? "",
          subject: r.email.subject,
          from: r.email.from,
          to: r.email.to,
          timestamp: r.email.timestamp,
          score: r.score,
          snippet,
        };
      });

      console.log("最终返回邮件数:", topEmails.length);
      if (topEmails.length > 0) {
        console.log("第一封邮件主题:", topEmails[0].subject);
      }
      return{
        emails:topEmails,
      }
    }
  })