import { generateObject } from "ai";
import  {z}  from "zod";
import { deepseek,ollamaChat } from "../../shared/model";
import type { ModelMessage } from "ai";
import { EmailChunk } from "./search";
type RusultWithEmail ={
  email:EmailChunk;
  score:number;
}
// 重排序后固定返回的文本块数量
const NUMBER_OF_RESULTS = 5;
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
    system:` 你是一名搜索结果重排序器。你的任务是分析一组邮件文本块，返回最有助于回答用户问题的 ${NUMBER_OF_RESULTS} 个文本块编号。

    给定一组带有编号和内容的文本块，你需要：

    1. 评估每个文本块和用户搜索查询的相关程度
    2. 选出相关性最高的 ${NUMBER_OF_RESULTS} 个文本块，按相关度从高到低排列

    必须返回 ${NUMBER_OF_RESULTS} 个互不重复的编号；如果可选文本块不足 ${NUMBER_OF_RESULTS} 个，则返回全部编号。
    即使部分文本块只是略微沾边，也要凑够 ${NUMBER_OF_RESULTS} 个，按相关度排序即可。

    以纯数字数组的形式返回这些编号。`,
    schema:z.object({
      resultIds:z
        .array(z.number())
        .describe(`按相关度从高到低排列的 ${NUMBER_OF_RESULTS} 个文本块编号数组`),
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

          请返回相关性最高的 ${NUMBER_OF_RESULTS} 个文本块编号，按相关度从高到低排列。
        `,
      },
    ],
    
  })
  console.log("Reranked results:", rerankResults.object.resultIds);
  // 去重、剔除越界编号，并限制在固定数量内
  const selectedIds = [...new Set(rerankResults.object.resultIds)]
    .filter((id) => resultAsMap.has(id))
    .slice(0, NUMBER_OF_RESULTS);
  // 模型返回的编号不足时，按 RRF 原排序补齐，保证结果数量稳定
  for (const { id } of resultsWithId) {
    if (selectedIds.length >= NUMBER_OF_RESULTS) break;
    if (!selectedIds.includes(id)) selectedIds.push(id);
  }
  return selectedIds.map((id) => resultAsMap.get(id)!);
}