import { 
  createMemory,
  updateMemory,
  deleteMemory,
  DB
} from "@/lib/persistence-layer";
import { convertToModelMessages,generateText,tool,LanguageModel } from "ai";
import {z} from "zod";
import { MyMessage } from "./route";
import { memoryToText } from "@/app/memory-search";

const memoryUpdateSchema = z.object({
  updates: z
    .array(
      z.object({
        id: z.string().describe("需要更新的已有记忆的 ID"),
        title: z.string().describe("更新后的记忆标题"),
        content: z.string().describe("更新后的记忆内容"),
      })
    )
    .describe("待更新的记忆列表"),
  deletions: z.array(z.string()).describe("待删除的记忆 ID 数组"),
  additions: z
    .array(
      z.object({
        title: z.string().describe("记忆标题"),
        content: z.string().describe("记忆内容"),
      })
    )
    .describe("新增记忆列表"),
});
type MemoryUpdate = z.infer<typeof memoryUpdateSchema>;

export const extractMemoriesInner = async(opts:{messages:MyMessage[],memories:DB.Memory[],model:LanguageModel})=> {
  // 只保留用户和助手消息，排除工具调用消息
  // 这是一项节省成本的措施
  const filteredMessages = opts.messages.filter(
    (message) => message.role === "user" || message.role === "assistant"
  );

  const result = await generateText({
    model: opts.model,
    tools: {
      saveMemories: tool({
        description: "保存从对话中提取出的记忆变更（更新、删除、新增）",
        inputSchema: memoryUpdateSchema,
        execute: async () => ({ saved: true }),
      }),
    },
    toolChoice: "required",
    system: `你是一个记忆管理智能体，负责从对话中提取并维护用户的长期信息。

      <existing-memories>
      ${opts.memories
        .map((memory) => `<memory id="${memory.id}">${memoryToText(memory)}</memory>`)
        .join("\n\n")}
      </existing-memories>

      你的任务：
      1. 分析对话历史
      2. 提取值得记住的新的长期事实
      3. 在原有记忆需要修改时进行更新
      4. 删除已经失效或不准确的记忆

      只保存满足下面条件的长期信息：
      - 不容易随时间改变（偏好、特质、个人特征）
      - 在数周、数月甚至数年内都有参考价值
      - 有助于后续对话做个性化适配
      - 属于用户稳定不变的事实

      适合保存的示例：
      - “用户偏好应用开启深色模式”
      - “用户在 Acme 公司担任软件工程师”
      - “用户主要使用 TypeScript 进行开发”
      - “用户有一只叫 Whiskers 的猫”

      不适合保存的示例：
      - “用户今天询问了天气”
      - “用户打了招呼”
      - “用户正在做一个项目”（时效性太强）
      - “用户说自己饿了”（临时状态）

      每种操作规范：
      - 更新（UPDATES）：提供原有记忆 ID、新标题、新内容
      - 删除（DELETIONS）：提供不再有效的记忆 ID
      - 新增（ADDITIONS）：提供全新记忆的标题和内容

      保守判断：只新增那些真正能帮助后续对话个性化的记忆。

      必须调用 saveMemories 工具来提交结果，不要输出解释性文字。`,
    messages: convertToModelMessages(filteredMessages),
  });

  const saveCall = result.toolCalls.find(
    (call) => call.toolName === "saveMemories"
  );
  if (!saveCall) {
    throw new Error("模型未调用 saveMemories 工具，无法提取记忆");
  }
  const { updates, deletions, additions } = saveCall.input as MemoryUpdate;
  return {updates,deletions,additions};
}
export async function extractAndUpdateMemories(opts:{messages:MyMessage[],memories:DB.Memory[],model:LanguageModel}){
  const {updates,deletions,additions} = await extractMemoriesInner({
    messages:opts.messages,
    memories:opts.memories,
    model:opts.model
  });
  // 过滤掉同时也要被更新的记忆，避免重复删除
  const filteredDeletions = deletions.filter(
    (deletion) => !updates.some((update) => update.id === deletion)
  );

  // 执行更新操作
  await Promise.all(
    updates.map((update) =>
      updateMemory(update.id, {
        title: update.title,
        content: update.content,
      })
    )
  );

  // 执行删除操作
  await Promise.all(
    filteredDeletions.map((deletion) => deleteMemory(deletion))
  );

  // 执行新增记忆操作
  await Promise.all(
    additions.map((addition) =>
      createMemory({
        id: crypto.randomUUID(),
        title: addition.title,
        content: addition.content,
      })
    )
  );
  
}
