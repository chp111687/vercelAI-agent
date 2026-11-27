import {
  appendToChatMessages,
  createChat,
  DB,
  getChat,
  updateChatTitle,
} from "@/lib/persistence-layer";

import {
  convertToModelMessages,
  createUIMessageStream,
  createUIMessageStreamResponse,
  safeValidateUIMessages,
  streamText,
  UIMessage,
  stepCountIs,
  InferUITools,
} from "ai";
import { generateTitleForChat } from "./generate-title";
import { searchTool } from "./search-tools";
import { deepseekChat, ollamaChat } from "../../../../shared/model";
import { filterEmailsTool } from "./filter-tool";
import { getEmailsTool } from "./get-emails-tool";
// 云端模型 + 多步工具调用可能较慢，放宽流式响应的最长时间
export const maxDuration = 60;

export type ChatModelId = "ollama" | "deepseek";

export type MyMessage = UIMessage<
  never,
  {
    "frontend-action": "refresh-sidebar";
  },
  InferUITools<ReturnType<typeof getTools>>
>;
const getTools = (messages: UIMessage[]) => ({
  search: searchTool(messages),
  filterEmails: filterEmailsTool,
  getEmails:getEmailsTool
});
export async function POST(req: Request) {
  const body: {
    messages: UIMessage[];
    id: string;
    model?: ChatModelId;
  } = await req.json();

  const chatId = body.id;
  const chatModel = body.model === "deepseek" ? deepseekChat : ollamaChat;

  // 失败的请求会把 parts 为空的 assistant 消息持久化下来，
  // 原样发给 safeValidateUIMessages 会触发 "Message must contain at least one part"
  const messagesToValidate = body.messages.filter(
    (message) => (message.parts?.length ?? 0) > 0
  );

  const validatedMessagesResult = await safeValidateUIMessages<MyMessage>({
    messages: messagesToValidate,
  });

  if (!validatedMessagesResult.success) {
    return new Response(validatedMessagesResult.error.message, { status: 400 });
  }

  const messages = validatedMessagesResult.data;

  let chat = await getChat(chatId);
  const mostRecentMessage = messages[messages.length - 1];

  if (!mostRecentMessage) {
    return new Response("No messages provided", { status: 400 });
  }

  if (mostRecentMessage.role !== "user") {
    return new Response("Last message must be from the user", {
      status: 400,
    });
  }

  const stream = createUIMessageStream<MyMessage>({
    execute: async ({ writer }) => {
      let generateTitlePromise: Promise<void> | undefined = undefined;

      if (!chat) {
        const newChat = await createChat({
          id: chatId,
          title: "Generating title...",
          initialMessages: messages,
        });
        chat = newChat;

        writer.write({
          type: "data-frontend-action",
          data: "refresh-sidebar",
          transient: true,
        });

        generateTitlePromise = generateTitleForChat(messages)
          .then((title) => {
            return updateChatTitle(chatId, title);
          })
          .then(() => {
            writer.write({
              type: "data-frontend-action",
              data: "refresh-sidebar",
              transient: true,
            });
          });
      } else {
        await appendToChatMessages(chatId, [mostRecentMessage]);
      }

      const result = streamText({
        model: chatModel,
        messages: convertToModelMessages(messages),
        system: `你是一个邮件助手。用户会问你关于邮件的问题。

          <task-context>
          你是一名邮件助手，帮助用户从邮件中查找并理解相关信息。
          </task-context>

          <rules>
          你可以使用三个工具：search、filterEmails 和 getEmails
          根据查询类型选择合适工具：
          为节省 Token，请遵循下面的多步骤流程：

          步骤1 - 浏览元数据：
          当用户想要以下操作时，使用 filterEmails：
          - 查找来自/发给特定人员的邮件（例如：“John 的邮件”、“发给 sarah@example.com 的邮件”）
          - 按日期范围筛选（例如：“2024年1月之前的邮件”、“上周之后的邮件”）
          - 查找包含精确文本的邮件（例如：“包含 'invoice' 的邮件”）
          - 任意精确筛选条件组合

          当用户想要以下操作时，使用 search：
          - 语义化查找信息（例如：“关于项目截止日期的邮件”）
          - 按概念或主题检索（例如：“关于预算的讨论”）
          - 查找问题答案（例如：“John 在会议上说了什么？”）
          - 任何需要理解语义/上下文的查询
          - 根据姓名或描述找人（例如：“Mike 最大的客户”）

          注意：search 和 filterEmails 仅返回带摘要的元数据（id、threadId、subject、from、to、timestamp、snippet）

          步骤2 - 审阅并挑选：
          - 查看搜索/筛选结果中的主题、元数据和摘要
          - 确定需要获取全文的具体邮件，用来回答用户问题
          - 如果摘要信息足够，直接回答，无需拉取全文

          步骤3 - 获取完整内容：
          使用 getEmails 读取邮件完整正文：
          - 传入需要完整读取的邮件 ID 数组
          - 如果需要对话上下文（回复内容、完整会话串），将 'includeThread' 设为 true
          - 如果只需要单独的单封邮件，将 'includeThread' 设为 false
          严禁直接依靠训练数据回答，必须优先调用工具
          如果首次查询没有找到足够信息，尝试其他方式或更换工具
          只有调用工具拿到结果后，再基于结果组织回答
          </rules>

          <the-ask>
          这里是用户的问题。请按照上述多步骤流程高效查找并获取信息。
          </the-ask>

          /no_think`, // 保留 Qwen 的 soft switch 兜底；真正关思考见 shared/model.ts 的 reasoning_effort
        tools: getTools(messages),

        // 必须显式开启多步：默认 stepCountIs(1) 只跑一步，
        // 工具结果不会回传给模型生成最终回答
        stopWhen: [stepCountIs(10)],
        onError: ({ error }) => {
          console.error("[Chat] streamText 出错:", error);
        },
      });

      console.log("[Chat] streamText 已创建，开始合并流...");
      writer.merge(
        result.toUIMessageStream({
          sendSources: true,
          sendReasoning: true,
        })
      );
      console.log("[Chat] 流已合并，等待完成...");

      // 标题生成失败不能影响聊天主流程（之前这里抛错会把整个流炸掉）
      try {
        await generateTitlePromise;
      } catch (error) {
        console.error("[Chat] 标题生成失败（不影响对话）:", error);
      }
    },
    generateId: () => crypto.randomUUID(),
    onFinish: async ({ responseMessage }) => {
      if (responseMessage.parts.length === 0) {
        console.warn("[Chat] 响应消息没有内容，跳过持久化");
        return;
      }
      await appendToChatMessages(chatId, [responseMessage]);
    },
  });

  // 将来源与推理过程回传给客户端
  return createUIMessageStreamResponse({
    stream,
  });
}
