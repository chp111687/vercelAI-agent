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
import { memoryToText,searchMemories } from "@/app/memory-search";
import { extractAndUpdateMemories } from "./extract-memories";
import { searchMessages } from "@/app/message-search";
import { chatToText } from "@/app/utils";
import { searchForRelatedChats } from "@/app/search-for-related-chats";
import { reflectOnChat } from "@/app/reflect-on-chat";


// 允许使用的最大记忆
const MEMOER_TO_USE = 3

const USER_FIRST_NAME = "陈";
const USER_LAST_NAME = "哈皮";
//最近消息的数量
const MESSAGE_HISTORY_LENGTH = 10
//历史消息的数量
const OLDER_MESSAGE_LENGTH = 10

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
    message: MyMessage;
    id: string;
    model?: ChatModelId;
  } = await req.json();

  const chatId = body.id;
  let chat = await getChat(chatId);
  const recentMessages = [...(chat?.messages ?? []),body.message].slice(-MESSAGE_HISTORY_LENGTH)
  const olderMessages = chat?.messages.slice(0,-OLDER_MESSAGE_LENGTH)
  const chatModel = body.model === "deepseek" ? deepseekChat : ollamaChat;

  // 失败的请求会把 parts 为空的 assistant 消息持久化下来，
  // 原样发给 safeValidateUIMessages 会触发 "Message must contain at least one part"
  // const messagesToValidate = body.messages.filter(
  //   (message) => (message.parts?.length ?? 0) > 0
  // );

  const validatedMessagesResult = await safeValidateUIMessages<MyMessage>({
    messages: recentMessages
  });

  if (!validatedMessagesResult.success) {
    return new Response(validatedMessagesResult.error.message, { status: 400 });
  }

  const messages = validatedMessagesResult.data;

  
  const mostRecentMessage = messages[messages.length - 1];

  if (!mostRecentMessage) {
    return new Response("No messages provided", { status: 400 });
  }

  if (mostRecentMessage.role !== "user") {
    return new Response("Last message must be from the user", {
      status: 400,
    });
  }
  //获取记忆
  const allMemories = await searchMemories({messages})
  const memories = allMemories.slice(0,MEMOER_TO_USE)
  const olderMessagesToUse = await searchMessages({
    recentMessages: messages,
    olderMessages: olderMessages ?? [],
  }).then((result)=>
    result
    .splice(0,OLDER_MESSAGE_LENGTH)
    .sort((a,b)=>a.score-b.score)
    .map((res)=>res.item)
  )
  console.log('olderMessagesToUse:',olderMessagesToUse.length);
  const messageHistoryForLLM = [...olderMessagesToUse, ...messages];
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
      const relatedChats = await searchForRelatedChats(chatId, messages);
      const result = streamText({
        model: chatModel,
        messages: convertToModelMessages(messageHistoryForLLM),
        system: `

          <task-context>
          你是 ${USER_FIRST_NAME} ${USER_LAST_NAME} 的个人助手。负责处理各类事务、解答问题，必要时可以访问 ${USER_FIRST_NAME} 的邮箱。
          </task-context>

          <rules>
          你有三个邮件工具可用：search、filterEmails、getEmails
          仅在用户明确询问邮件，或是查询大概率存于邮件中的信息时才使用这些工具
          普通问题、闲聊、和邮件无关的任务，直接正常回复，不调用工具
          当确实需要读取邮件时，请遵循这套多步骤流程，减少 token 消耗：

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
          对于邮件相关的查询，绝对不能依靠训练数据作答，必须先调用工具。
          如果首次查询没有找到足够信息，尝试其他方式或更换工具
          只有调用工具拿到结果后，再基于结果组织回答
          </rules>

          <memory>
          这是你可以使用的记忆信息：
          ${memories.map((memory)=>`
            <memory id="${memory.item.id}">
            ${memoryToText(memory.item)}
            </memory>
            `).join("\n")}
          </memory>
          <related-chats>
          这里是一些可能和当前对话相关的历史对话：

          ${relatedChats
            .map((chat) => ["<chat>", chatToText(chat.item), "</chat>"])
            .join("\n")}
          </related-chats>

          <the-ask>
          以下是用户的请求。普通问题和闲聊正常回复；涉及邮件的查询，请使用上述工具与多步骤流程处理。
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
      const savedChat = await appendToChatMessages(chatId, [responseMessage]);
      if (!savedChat) {
        console.warn("[Chat] 会话已不存在，跳过记忆提取与反思:", chatId);
        return;
      }
      try {
        await extractAndUpdateMemories({
          messages: [...messages, responseMessage],
          memories: memories.map((memory) => memory.item),
        });
      } catch (error) {
        console.error("记忆提取失败（不影响对话）:", error);
      }
      try {
        await reflectOnChat(chatId, savedChat);
      } catch (error) {
        console.error("对话反思失败（不影响对话）:", error);
      }
    },
  });

  // 将来源与推理过程回传给客户端
  return createUIMessageStreamResponse({
    stream,
  });
}
