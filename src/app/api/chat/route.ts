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
import { ollamaChat } from "../../../../shared/model";

// 允许流式响应最长持续 30 秒
export const maxDuration = 30;

export type MyMessage = UIMessage<
  never,
  {
    "frontend-action": "refresh-sidebar";
  },
  InferUITools<ReturnType<typeof getTools>>
>;
const getTools = (messages: UIMessage[]) => ({
  search: searchTool(messages),
});
export async function POST(req: Request) {
  const body: {
    messages: UIMessage[];
    id: string;
  } = await req.json();

  const chatId = body.id;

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
        model: ollamaChat,
        messages: convertToModelMessages(messages),
        system: `你是一个邮件助手。用户会问你关于邮件的问题。

          <task-context>
          你是一名邮件助手，帮助用户从邮件中查找并理解相关信息。
          </task-context>

          <rules>
          - 但凡涉及邮件、人物、金额、日期或是特定信息的问题，你都必须调用搜索工具
          - 绝对不能依靠训练数据直接作答，一定要先去搜索真实邮件内容
          - 如果第一次搜索获取的信息不足，尝试更换关键词或者搜索语句
          - 同时使用语义搜索（searchQuery）和关键词搜索（keywords）两项参数，以获得最优结果
          - 完成搜索之后，再根据搜索结果组织回答内容
          </rules>

          <the-ask>
          下面是用户的问题。请先搜索用户的邮件，再根据查到的内容给出回答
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
