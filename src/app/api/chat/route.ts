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
  }
>;

export async function POST(req: Request) {
  const body: {
    messages: UIMessage[];
    id: string;
  } = await req.json();

  const chatId = body.id;

  const validatedMessagesResult = await safeValidateUIMessages<MyMessage>({
    messages: body.messages,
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

          【重要】你的工作流程必须是：
          1. 使用 searchTool 搜索相关邮件
          2. 根据搜索结果，用中文写一段完整的回答给用户
          3. 回答要具体、有依据，引用邮件中的关键信息

          【绝对不要】只调用搜索工具而不给出文字回复！即使搜索结果为空，你也必须告诉用户"没有找到相关信息"。`,
        tools: {
          searchTool,
        },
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
      await appendToChatMessages(chatId, [responseMessage]);
    },
  });

  // 将来源与推理过程回传给客户端
  return createUIMessageStreamResponse({
    stream,
  });
}
