import { generateObject } from "ai";
import  {z}  from "zod";
import { deepseek,ollamaChat } from "../../shared/model";
import type { ModelMessage } from "ai";
import { EmailChunk } from "./search";
type RusultWithEmail ={
  email:EmailChunk;
  score:number;
}
export const rerankEmails = async (results:RusultWithEmail[],query:string,conversationHistory:ModelMessage[]):Promise<RusultWithEmail[]>=>{
  // 生成 id 用于后续排序
  const resultsWithId = results.map((result,index)=>({
    ...result,
    id:index
  }));
  // 生成 id 映射表
  const resultAsMap = new Map(resultsWithId.map((result)=>[result.id,result]));
  const rerankResults = await generateObject({
    model:ollamaChat,
    system:` 你是一名搜索结果重排序器。你的任务是分析一组邮件文本块，仅返回最有助于回答用户问题的文本块编号。

    给定一组带有编号和内容的文本块，你需要：

    1. 评估每个文本块和用户搜索查询的相关程度
    2. 只返回相关性最高的文本块编号

    筛选要严格，只保留真正能用来解答问题的文本块。如果文本块只是略微沾边或者无关，就不要把它的编号纳入结果。

    以纯数字数组的形式返回这些编号。`,
    schema:z.object({
      resultIds:z
        .array(z.number())
        .describe("相关性最高的文本块编号数组"),
    }),
    messages: [
      ...conversationHistory,
      {
        role: "user",
        content: `
          检索问题：
          ${query}

          可选文本块：
          ${resultsWithId
            .map((resultWithId) =>
              [
                `## 编号：${resultWithId.id}`,
                `邮件主题：${resultWithId.email.subject}`,
                `<内容>`,
                resultWithId.email.chunk,
                `</内容>`,
              ].join("\n\n")
            )
            .join("\n\n")}

          只返回和用户检索问题最相关的文本块编号。
        `,
      },
    ],
    
  })
  console.log("Reranked results:", rerankResults.object.resultIds);
  return rerankResults.object.resultIds
    .map((id) => resultAsMap.get(id))
    .filter((r) => r !== undefined);
}