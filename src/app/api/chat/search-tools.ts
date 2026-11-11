import { loadEmails,reciprocalRankFusion,searchWithBM25,searchWithEmbeddings,chunkEmails } from "@/app/search";
import { tool,convertToModelMessages,UIMessage } from "ai";
import {z} from "zod";
import { rerankEmails } from "@/app/rerank";

const NUMBER_PASSED_TO_RERANKER = 30;
export const searchTool =(messages:UIMessage[])=> 
  tool({
    description: "结合关键词检索与语义检索查找邮件，采用倒数排名融合算法返回相关性最高的邮件结果。",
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
      const bm25Results = keywords ? await searchWithBM25(keywords,emailChunks) : [];
      const embeddingResults = searchQuery ? await searchWithEmbeddings(searchQuery,emailChunks) : [];
      console.log("BM25 结果数:", bm25Results.length);
      console.log("Embedding 结果数:", embeddingResults.length);
      const rrfResults = reciprocalRankFusion([
        bm25Results.slice(0, NUMBER_PASSED_TO_RERANKER), //只取前几个结果
        embeddingResults.slice(0, NUMBER_PASSED_TO_RERANKER), //只取前几个结果
      ]);
      
      const query = [keywords?.join(" "), searchQuery].filter(Boolean).join(" ");// 合并关键词和搜索查询作为 rerank 的输入
      
      const conversationHistory = convertToModelMessages(messages).filter(
        (m)=> m.role === "user" || m.role === "assistant"
      )
      const rerankedResults = await rerankEmails(
        rrfResults.slice(0, NUMBER_PASSED_TO_RERANKER),// 只取前几个结果
        query,
        conversationHistory
      );
      const topEmails = rerankedResults.map((r)=>({
        id: r.email.id,
        subject: r.email.subject,
        body: r.email.chunk,
        score: r.score,
        from: r.email.from,
        to: r.email.to,
      }));
      console.log("最终返回邮件数:", topEmails.length);
      if (topEmails.length > 0) {
        console.log("第一封邮件主题:", topEmails[0].subject);
      }
      return topEmails;
    }
  })