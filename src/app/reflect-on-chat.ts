import { DB,updateChatLLMSummary,getChat } from "@/lib/persistence-layer";
import { generateObject } from "ai";
import {z} from "zod";
import { deepseekChat } from "../../shared/model";
import { chatToText } from "./utils";
// 参考来源：https://github.com/ALucek/agentic-memory/blob/main/langgraph/agentic_memory_langgraph.ipynb
const SYSTEM_PROMPT = `
你需要分析对话，生成摘要，用来指导后续相似对话。你的任务是提取关键信息，方便之后遇到同类对话时参考。

阅读对话并生成记忆反思，遵守以下规则：

1. 如果某个字段信息不足或者不相关，填写 "N/A"
2. 极度精简，每一项都只用一句清晰、具备参考价值的话
3. 只保留对处理后续同类对话有用的信息
4. contextTags 既要足够具体，能匹配相似场景，又要具备通用性，可以复用

示例：
- 合适的 contextTags：["transformer_架构", "注意力机制", "方法对比"]
- 不合适的 contextTags：["机器学习", "论文讨论", "提问"]

- 合适的 summary："解释 BERT 论文里的注意力机制和传统 Transformer 架构的区别"
- 不合适的 summary："讨论了一篇机器学习论文"

- 合适的 whatWorkedWell："用矩阵乘法类比讲解注意力分数计算"
- 不合适的 whatWorkedWell："很好地讲解了技术概念"

- 合适的 whatToAvoid："在确认用户线性代数基础前，就深入讲解数学公式"
- 不合适的 whatToAvoid："用词太复杂"

其他科研场景示例：

上下文标签示例：
- ["实验设计", "对照组", "方法评述"]
- ["统计显著性", "p 值解读", "样本量"]
- ["研究局限性", "后续工作", "方法缺陷"]

对话摘要示例：
- "说明该论文的交叉验证方案相比传统留出法更稳健的原因"
- "帮助找出实验设计里可能存在的混淆变量"

有效做法示例：
- "用可视化类比和现实案例拆解复杂统计概念"
- "把论文方法和同领域经典方案关联对照"

需要规避的做法示例：
- "不确认用户基础，直接默认用户懂领域术语"
- "用户需要直观理解时，过度纠结数学证明"

你的输出只能是 JSON 对象，不要附带其他文字。
`;
export const reflectOnChat = async (chatId: string, existingChat?: DB.Chat) => {
  const chat = existingChat?.id === chatId ? existingChat : await getChat(chatId);
  if(!chat){
    throw new Error(`Chat with ID ${chatId} not found`);
  }
  const result = await generateObject({
    model: deepseekChat,
    schema: z.object({
      tags: z
        .array(z.string())
        .describe(
          "2-4 个关键词，用于识别后续相似对话。使用领域专用词汇，例如 '深度学习'、'方法问题'、'结果解读'"
        ),
      summary: z
        .string()
        .describe("一句话描述本次对话完成的目标"),
      whatWorkedWell: z
        .string()
        .describe(
          "本次对话中效果最好的思路或策略"
        ),
      whatToAvoid: z
        .string()
        .describe("需要重点规避的陷阱或无效做法"),
    }),
    system: SYSTEM_PROMPT,
    prompt: chatToText(chat),

  })
  // 将生成的反思结果保存到数据库中
  console.log("Reflect on chat result:", result.object);
  await updateChatLLMSummary(chatId, result.object);
}