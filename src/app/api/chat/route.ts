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
  ToolSet
} from "ai";
import { generateTitleForChat } from "./generate-title";
import { searchTool } from "./search-tools";
import { deepseekChat, ollamaChat } from "../../../../shared/model";
import { filterEmailsTool } from "./filter-tool";
import { getEmailsTool } from "./get-emails-tool";
import { searchMemories } from "@/app/memory-search";
import { extractAndUpdateMemories } from "./extract-memories";
import { searchMessages } from "@/app/message-search";
import { chatToText } from "@/app/utils";
import { searchForRelatedChats } from "@/app/search-for-related-chats";
import { reflectOnChat } from "@/app/reflect-on-chat";
import { createAgent,getTools } from "./agent";
import { getMCPTools } from "./mcp";
import type { ToolApprovalDataParts } from "./hitl";
import { 
  annotateMessageHistory,
  executeHITLDecisions,
  findDecisionsToProcess
 } from "./hitl";
import {
  filterToolsByApp,
  parseAppIdsFromMessages,
} from './apps-config';
// 允许使用的最大记忆
const MEMOER_TO_USE = 3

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
    "app-tag":{appId:string}
  } & ToolApprovalDataParts,
  InferUITools<ReturnType<typeof getTools>>
>;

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
  //获取最近一次助手消息
  const mostRecentAssistantMessage = messages.findLast((message)=>message.role === 'assistant')
  //获取用户决策后的工具消息
  const hitlResult = findDecisionsToProcess({
    mostRecentUserMessage: mostRecentMessage,
    mostRecentAssistantMessage
  })
  //如果有错误，则返回错误信息
  if("status" in hitlResult){
    return new Response(
      hitlResult.message,
      {status:hitlResult.status}
    )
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
      //获取用户标记的工具（审批消息不带标签，需沿最近的用户消息继承）
      const taggedAppIds = parseAppIdsFromMessages(messages)
      //获取所有mcp工具
      const allTools = await getMCPTools()
      //筛选可用的mcp工具
      const mcpTools = filterToolsByApp(allTools,taggedAppIds)
      //获取能用的工具
      const messagesWithToolResults = await executeHITLDecisions({
         decisions: hitlResult,
         MCPTools: allTools,
         writer,
         messages: messageHistoryForLLM,
       });

      const agent = createAgent({
        messages:messagesWithToolResults,
        memories:memories.map((memory)=>memory.item),
        relatedChats:relatedChats.map((chat)=>chat.item),
        model:deepseekChat,
        stopWhen:stepCountIs(10),
        mcpTools:mcpTools as ToolSet,
        taggedAppIds,
        writer
      })
      const result = agent.stream({
        //把工具消息和用户确认消息合并到一起
        messages: annotateMessageHistory(messagesWithToolResults),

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
          model: chatModel,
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
