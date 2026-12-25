"use client";

import { Action, Actions } from "@/components/ai-elements/actions";
import {
  Conversation,
  ConversationContent,
  ConversationScrollButton,
} from "@/components/ai-elements/conversation";
import { Loader } from "@/components/ai-elements/loader";
import { Message, MessageContent } from "@/components/ai-elements/message";
import {
  PromptInput,
  PromptInputActionAddAttachments,
  PromptInputActionMenu,
  PromptInputActionMenuContent,
  PromptInputActionMenuTrigger,
  PromptInputAttachment,
  PromptInputAttachments,
  PromptInputBody,
  PromptInputMessage,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputToolbar,
  PromptInputTools,
} from "@/components/ai-elements/prompt-input";
import {
  Reasoning,
  ReasoningContent,
  ReasoningTrigger,
} from "@/components/ai-elements/reasoning";
import { Response } from "@/components/ai-elements/response";
import {
  Source,
  Sources,
  SourcesContent,
  SourcesTrigger,
} from "@/components/ai-elements/sources";
import { DB } from "@/lib/persistence-layer";
import { useChat } from "@ai-sdk/react";
import { CopyIcon, RefreshCcwIcon } from "lucide-react";
import { useSearchParams, useRouter } from "next/navigation";
import {
  Tool,
  ToolContent,
  ToolHeader,
  ToolInput
} from "@/components/ai-elements/tool";

import { Fragment, startTransition, useEffect, useState,useMemo } from "react";
import type { ChatModelId, MyMessage } from "./api/chat/route";
import { useFocusWhenNoChatIdPresent } from "./use-focus-chat-when-new-chat-button-pressed";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DefaultChatTransport } from "ai";
import { PromptInputAppButtons } from '@/components/ai-elements/prompt-input-app-buttons';
import { parseAppIdsFromMessage } from './api/chat/apps-config';

// 兜底清洗：即使模型吐出 <think>...</think> 思考块（理论上已被 system prompt 的 <think:6124c78e> 标志抑制），
// 也确保界面与复制内容里不会出现思考过程。
function removeThinkBlock(text: string): string {
  return text.replace(/<think[\s\S]*?<\/think>/g, "").trim();
}

export const Chat = (props: { chat: DB.Chat | null }) => {
  const [backupChatId, setBackupChatId] = useState(crypto.randomUUID());
  const [input, setInput] = useState("");
  const [model, setModel] = useState<ChatModelId>("ollama");
  const searchParams = useSearchParams();
  const router = useRouter();

  useEffect(() => {
    const saved = window.localStorage.getItem("chat-model");
    if (saved === "ollama" || saved === "deepseek") {
      setModel(saved);
    }
  }, []);
  const chatIdFromSearchParams = searchParams.get("chatId");

  const chatIdInUse = chatIdFromSearchParams || backupChatId;
  const { messages, sendMessage, status, regenerate, error, setMessages } =
    useChat<MyMessage>({
      id: chatIdInUse,
      messages: props.chat?.messages || [],
      onData: (message) => {
        if (
          message.type === "data-frontend-action" &&
          message.data === "refresh-sidebar"
        ) {
          router.refresh();
        }
      },
      onFinish:()=>{
        router.refresh();
      },
      
      generateId: () => crypto.randomUUID(),
      transport: new DefaultChatTransport({
        prepareSendMessagesRequest:(request)=>{
          return{
            body:{
              id:request.body?.id,
              model:request.body?.model,
              message:request.messages[request.messages.length-1],
            }
          }
        }
      }),
    });

  useEffect(() => {
    if (!chatIdFromSearchParams) {
      setMessages([]);
    }
  }, [chatIdFromSearchParams, setMessages]);
  //
  const ref = useFocusWhenNoChatIdPresent(chatIdFromSearchParams);
  //在每次发送消息请求中自动包含聊天 ID。这避免了在批准、拒绝和普通消息流程中重复传递。
  const wrappedSendMessage:typeof sendMessage = (
    message,
    options
  )=>{
    return sendMessage(
      message,
      {
        ...options,
        body:{
          id:chatIdInUse,
          ...options?.body
        }
      }
    )
  }
  //添加状态，跟踪当前正在接收反馈的工具 ID，并创建一个 `useMemo` hook，通过比较所有审批请求和所有审批决定来计算未处理的决定：
  const [toolIdGivingFeedbackOn, setToolIdGivingFeedbackOn] =
    useState<string | null>(null);
    
  const outstandingDecisions = useMemo(()=>{
    // 查找所有消息
    const allMessageParts = messages.flatMap((message) => message.parts);
    //查找所以请求的工具id 并去重
    const toolIdsOfAllRequests = new Set(
      allMessageParts
      .filter((part)=>part.type==="data-approval-request")
      .map((part) => part.data.tool.id)
    )
    //查找工具的审批结果和id 并去重
    const toolIdsOfAllDecisions = new Set(
      allMessageParts
        .filter((part)=>part.type==="data-approval-decision")
        .map((part) => part.data.toolId)
    )
    //查询有调用请求、但尚未生成决策的工具 ID。
    const outstandingDecisions = toolIdsOfAllRequests.difference(toolIdsOfAllDecisions)
    return outstandingDecisions
  },[messages])
  //根据 `toolIdGivingFeedbackOn` 和 `outstandingDecisions` 的值，决定是否禁用输入框。
  const isGivingFeedback = !!toolIdGivingFeedbackOn;
  const shouldDisableInput =
    outstandingDecisions.size > 0 && !isGivingFeedback;

  //发送带工具 ID 的批准决定
  const handlePressApprove = (toolId: string) =>{
    wrappedSendMessage({
      parts:[
        ...taggedAppIds.map((appId) => ({
          type: 'data-app-tag' as const,
          data: { appId },
        })),
        {
          type:"data-approval-decision",
          data:{
            toolId,
            decision:{
              type:'approve'
            }
          }
        }
      ]
    })
  }
  //设置拒绝状态并聚焦输入框，让用户提供反馈：
  const handlePressReject = (toolId: string)=>{
    setToolIdGivingFeedbackOn(toolId);
    setInput("");
    //限制1ms 避免焦点被覆盖
    setTimeout(()=>{
      ref.current?.focus()
    },1)
  }
  //发送带用户原因的拒绝决定，然后清除反馈状态：
  const handleSubmitRejectReason = ()=>{
    if(!toolIdGivingFeedbackOn){
      return
    }
    wrappedSendMessage({
      parts:[
        ...taggedAppIds.map((appId) => ({
          type: 'data-app-tag' as const,
          data: { appId },
        })),
        {
          type:"data-approval-decision",
          data:{
            toolId:toolIdGivingFeedbackOn,
            decision:{
              type:'reject',
              reason:input
            }
          }
        }
      ]
    })
    //清除反馈状态
    setToolIdGivingFeedbackOn(null)
    setInput("")
  }
  const handleSubmit = (message: PromptInputMessage) => {
    const hasText = Boolean(message.text);
    const hasAttachments = Boolean(message.files?.length);

    if (!(hasText || hasAttachments)) {
      return;
    }
    //如果用户正在提供反馈，则调用 `handleSubmitRejectReason` 函数，而不是发送消息。
    if(isGivingFeedback){
      handleSubmitRejectReason()
      return
    }
    startTransition(() => {
      //将带标签的应用 ID 转换为数据片段。
      const appTagParts = taggedAppIds.map((appId) => ({
        type: 'data-app-tag' as const,
        data: { appId },
      }));
      //如果有文本，则发送文本消息，否则发送带附件的消息
      wrappedSendMessage({
        parts: [
          {
            type: 'text',
            text: message.text || '已随附件发送',
          },
          ...appTagParts,
          ...(message.files ?? []),
        ],
      })

      setInput("");

      if (!chatIdFromSearchParams) {
        router.push(`/?chatId=${chatIdInUse}`);
        setBackupChatId(crypto.randomUUID());
      }
    });
  };
  //根据最后一条用户消息中的 `appIds` 字段，解析出工具 ID 并存储在 `taggedAppIds` 状态中。
  const [taggedAppIds, setTaggedAppIds] = useState<string[]>(
    () => {
      const lastUserMessage = props.chat?.messages
        ?.filter((m) => m.role === 'user')
        .at(-1);
      return parseAppIdsFromMessage(lastUserMessage);
    },
  );
  //从标记列表中添加或移除应用 ID。
  const handleToggleApp = (appId: string) => {
    setTaggedAppIds((prev) =>
      prev.includes(appId)
        ? prev.filter((id) => id !== appId)
        : [...prev, appId],
    );
  };
  return (
    <div className="relative flex-1 items-center flex flex-col min-h-0 w-full">
      <Conversation className="w-full">
        <ConversationContent className="max-w-4xl mx-auto w-full pb-40">
          {messages.map((message) => (
            <div key={message.id}>
              {message.role === "assistant" &&
                message.parts.filter((part) => part.type === "source-url")
                  .length > 0 && (
                  <Sources>
                    <SourcesTrigger
                      count={
                        message.parts.filter(
                          (part) => part.type === "source-url"
                        ).length
                      }
                    />
                    {message.parts
                      .filter((part) => part.type === "source-url")
                      .map((part, i) => (
                        <SourcesContent key={`${message.id}-${i}`}>
                          <Source
                            key={`${message.id}-${i}`}
                            href={part.url}
                            title={part.url}
                          />
                        </SourcesContent>
                      ))}
                  </Sources>
                )}
              {message.parts.map((part, i) => {
                switch (part.type) {
                  case "text":
                    // 跳过空文本片段（多步工具调用时第一步可能产生空 text part）
                    if (!part.text.trim()) return null;
                    return (
                      <Fragment key={`${message.id}-${i}`}>
                        <Message from={message.role}>
                          <MessageContent>
                            <Response>{removeThinkBlock(part.text)}</Response>
                          </MessageContent>
                        </Message>
                        {message.role === "assistant" &&
                          message.id === messages.at(-1)?.id && (
                            <Actions className="mt-2">
                              <Action
                                onClick={() =>
                                  regenerate({
                                    body: { id: chatIdInUse, model },
                                  })
                                }
                                label="重试"
                              >
                                <RefreshCcwIcon className="size-3" />
                              </Action>
                              <Action
                                onClick={() =>
                                  navigator.clipboard.writeText(removeThinkBlock(part.text))
                                }
                                label="复制"
                              >
                                <CopyIcon className="size-3" />
                              </Action>
                            </Actions>
                          )}
                      </Fragment>
                    );
                  //思考部分
                  case "reasoning":
                    return (
                      <Reasoning
                        key={`${message.id}-${i}`}
                        className="w-full"
                        isStreaming={
                          status === "streaming" &&
                          i === message.parts.length - 1 &&
                          message.id === messages.at(-1)?.id
                        }
                      >
                        <ReasoningTrigger />
                        <ReasoningContent>{part.text}</ReasoningContent>
                      </Reasoning>
                    );
                    //工具搜索
                  case "tool-search":
                      return (
                        <Tool
                          key={`${message.id}-${i}`}
                          className="w-full"
                          defaultOpen={false}
                        >
                          <ToolHeader
                            title="邮件检索"
                            type={part.type}
                            state={part.state}
                          />
                          <ToolContent>
                            <div className="space-y-4 p-4">
                              {/* 入参 */}
                              {part.input && (
                                <div className="space-y-2">
                                  <h4 className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
                                    参数
                                  </h4>
                                  <div className="text-sm">
                                    {part.input.keywords && (
                                      <div>
                                        <span className="font-medium">
                                          关键词：
                                        </span>{" "}
                                        {part.input.keywords.join(", ")}
                                      </div>
                                    )}
                                    {part.input.searchQuery && (
                                      <div>
                                        <span className="font-medium">
                                          检索语句：
                                        </span>{" "}
                                        {part.input.searchQuery}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              )}

                              {/* 邮件结果 */}
                              {part.state === "output-available" &&
                                part.output && (
                                  <EmailResultsGrid
                                    emails={part.output.emails}
                                  />
                                )}

                              {/* 错误提示 */}
                              {part.state === "output-error" && (
                                <div className="space-y-2">
                                  <h4 className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
                                    错误
                                  </h4>
                                  <div className="rounded-md bg-destructive/10 p-3 text-destructive text-sm">
                                    {part.errorText}
                                  </div>
                                </div>
                              )}
                            </div>
                          </ToolContent>
                        </Tool>
                      );
                      //工具筛选
                  case "tool-filterEmails":
                    return (
                      <Tool
                        key={`${message.id}-${i}`}
                        className="w-full"
                        defaultOpen={false}
                      >
                        <ToolHeader
                          title="Filter Emails"
                          type={part.type}
                          state={part.state}
                        />
                        <ToolContent>
                          <div className="space-y-4 p-4">
                            {/* Input parameters */}
                            {part.input && (
                              <div className="space-y-2">
                                <h4 className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
                                  Filters
                                </h4>
                                <div className="text-sm space-y-1">
                                  {part.input.from && (
                                    <div>
                                      <span className="font-medium">From:</span>{" "}
                                      {part.input.from}
                                    </div>
                                  )}
                                  {part.input.to && (
                                    <div>
                                      <span className="font-medium">To:</span>{" "}
                                      {part.input.to}
                                    </div>
                                  )}
                                  {part.input.contains && (
                                    <div>
                                      <span className="font-medium">
                                        Contains:
                                      </span>{" "}
                                      {part.input.contains}
                                    </div>
                                  )}
                                  {part.input.before && (
                                    <div>
                                      <span className="font-medium">
                                        Before:
                                      </span>{" "}
                                      {new Date(
                                        part.input.before
                                      ).toLocaleString()}
                                    </div>
                                  )}
                                  {part.input.after && (
                                    <div>
                                      <span className="font-medium">
                                        After:
                                      </span>{" "}
                                      {new Date(
                                        part.input.after
                                      ).toLocaleString()}
                                    </div>
                                  )}
                                  {part.input.limit && (
                                    <div>
                                      <span className="font-medium">
                                        Limit:
                                      </span>{" "}
                                      {part.input.limit}
                                    </div>
                                  )}
                                </div>
                              </div>
                            )}

                            {/* Email results */}
                            {part.state === "output-available" &&
                              part.output && (
                                <EmailResultsGrid emails={part.output.emails} />
                              )}
                            {/* Error state */}
                            {part.state === "output-error" && (
                              <div className="space-y-2">
                                <h4 className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
                                  Error
                                </h4>
                                <div className="rounded-md bg-destructive/10 p-3 text-destructive text-sm">
                                  {part.errorText}
                                </div>
                              </div>
                            )}
                            </div>
                            </ToolContent>
                            </Tool>
                            );
                  //工具获取邮件
                  case "tool-getEmails":
                    return (
                      <Tool
                        key={`${message.id}-${i}`}
                        className="w-full"
                        defaultOpen={true}
                      >
                        <ToolHeader
                          title="Get Emails"
                          type={part.type}
                          state={part.state}
                        />
                        <ToolContent>
                          <div className="space-y-4 p-4">
                            {/* Input parameters */}
                            {part.input && (
                              <div className="space-y-2">
                                <h4 className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
                                  Parameters
                                </h4>
                                <div className="text-sm space-y-1">
                                  {part.input.ids && (
                                    <div>
                                      <span className="font-medium">
                                        Email IDs:
                                      </span>{" "}
                                      {part.input.ids.length} email
                                      {part.input.ids.length !== 1 ? "s" : ""}
                                    </div>
                                  )}
                                  <div>
                                    <span className="font-medium">
                                      Include Thread:
                                    </span>{" "}
                                    {part.input.includeThread ? "Yes" : "No"}
                                  </div>
                                </div>
                              </div>
                            )}

                            {/* Full email content */}
                            {part.state === "output-available" &&
                              part.output && (
                                <FullEmailDisplay emails={part.output.emails} />
                              )}
                          {/* Error state */}
                          {part.state === "output-error" && (
                            <div className="space-y-2">
                              <h4 className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
                                Error
                              </h4>
                              <div className="rounded-md bg-destructive/10 p-3 text-destructive text-sm">
                                {part.errorText}
                              </div>
                            </div>
                          )}
                        </div>
                      </ToolContent>
                    </Tool>
                  );
                  //处理批准和拒绝按钮显示审批请求：
                  case "data-approval-request":
                    return(
                      <Tool
                        key={`${message.id}-${i}`}
                        className="w-full"
                        defaultOpen={true}
                      >
                        <ToolHeader
                          title={`Approval Request: ${part.data.tool.name}`}
                          type={"tool-approval" as const}
                          state="input-available"
                        />

                        <ToolContent>
                          <ToolInput input={part.data.tool.input} />
                          {outstandingDecisions.has(part.data.tool.id) && (
                            <div className="flex gap-2 p-4 pt-0">
                              <Button
                                onClick={() =>
                                  handlePressApprove(part.data.tool.id)
                                }
                              >
                                批准
                              </Button>
                              <Button
                                variant="secondary"
                                onClick={() =>
                                  handlePressReject(part.data.tool.id)
                                }
                              >
                                拒绝
                              </Button>
                            </div>
                          )}
                        </ToolContent>
                      </Tool>
                    )
                  default:
                  return null;
                }
              })}
            </div>
          ))}
          {status === "submitted" && <Loader />}
          {error && (
            <div className="mx-auto w-full max-w-4xl rounded-md bg-destructive/10 p-3 text-destructive text-sm">
              请求出错：{error.message}
            </div>
          )}
        </ConversationContent>
        <ConversationScrollButton />
      </Conversation>
      <div className="absolute bottom-0 flex items-center justify-center w-full sm:px-6 px-5">
        <PromptInput
          onSubmit={handleSubmit}
          className="mb-4"
          globalDrop
          multiple
        >
          <PromptInputBody>
            <PromptInputAttachments>
              {(attachment) => <PromptInputAttachment data={attachment} />}
            </PromptInputAttachments>
            <PromptInputTextarea
              onChange={(e) => setInput(e.target.value)}
              value={input}
              ref={ref}
              autoFocus
              //用户拒绝工具时
              placeholder={
                isGivingFeedback ? "为什么拒绝这个工具？请提供反馈" : "请输入你的问题"
              }
              //等待审批决策期间禁用输入
              disabled={shouldDisableInput}
            />
          </PromptInputBody>
          <PromptInputToolbar>
            <PromptInputTools>
              <PromptInputActionMenu>
                <PromptInputActionMenuTrigger />
                <PromptInputActionMenuContent>
                  <PromptInputActionAddAttachments />
                </PromptInputActionMenuContent>
              </PromptInputActionMenu>
              {/* 应用按钮 */}
              <PromptInputAppButtons
                taggedAppIds={taggedAppIds}
                onToggle={handleToggleApp}
              />
              {/* 模型选择按钮 */}
              <Select
                value={model}
                onValueChange={(value) => {
                  const next = value as ChatModelId;
                  setModel(next);
                  window.localStorage.setItem("chat-model", next);
                }}
              >
                <SelectTrigger
                  size="sm"
                  className="h-8 gap-1 px-2 text-xs"
                  aria-label="选择模型"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ollama">Ollama（本地）</SelectItem>
                  <SelectItem value="deepseek">DeepSeek（云端）</SelectItem>
                </SelectContent>
              </Select>
            </PromptInputTools>
            <PromptInputSubmit disabled={!input && !status} status={status} />
          </PromptInputToolbar>
        </PromptInput>
      </div>
    </div>
  );
};
  const EmailResultsGrid = ({
  emails,
}: {
  emails: Array<{
    id: string;
    subject: string;
    from: string;
    to: string | string[];
    timestamp?: string;
    snippet?: string;
  }>;
}) => {
  const [showAll, setShowAll] = useState(false);
  const displayedEmails = showAll ? emails : emails.slice(0, 8);
  const hasMore = emails.length > 8;

  return (
    <div className="space-y-2">
      <h4 className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
        检索结果（共{emails.length}封邮件）
      </h4>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {displayedEmails.map((email, idx) => (
          <div
            key={idx}
            className="rounded-md border bg-muted/30 p-3 text-sm space-y-1"
          >
            <div className="font-medium">{email.subject}</div>
            <div className="text-muted-foreground text-xs">
              <span className="font-medium">发件人：</span> {email.from}
            </div>
            <div className="text-muted-foreground text-xs">
              <span className="font-medium">收件人：</span>{" "}
              {Array.isArray(email.to) ? email.to.join(", ") : email.to}
            </div>
            {email.snippet && (
              <div className="text-muted-foreground text-xs mt-2 pt-2 border-t">
                {email.snippet}
              </div>
            )}
          </div>
        ))}
      </div>
      {hasMore && !showAll && (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setShowAll(true)}
          className="w-full"
        >
          查看更多（剩余{emails.length - 8}封）
        </Button>
      )}
    </div>
  );
};


const FullEmailDisplay = ({
  emails,
}: {
  emails: Array<{
    id: string;
    threadId?: string;
    subject: string;
    from: string;
    to: string | string[];
    timestamp?: string;
    body: string;
  }>;
}) => {
  return (
    <div className="space-y-2">
      <h4 className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
        Full Content ({emails.length} {emails.length === 1 ? "email" : "emails"})
      </h4>
      <div className="space-y-4">
        {emails.map((email, idx) => (
          <div
            key={idx}
            className="rounded-md border bg-muted/30 p-4 text-sm space-y-3"
          >
            <div>
              <div className="font-medium text-base">{email.subject}</div>
              {email.timestamp && (
                <div className="text-muted-foreground text-xs mt-1">
                  {new Date(email.timestamp).toLocaleString()}
                </div>
              )}
            </div>
            <div className="space-y-1">
              <div className="text-muted-foreground text-xs">
                <span className="font-medium">From:</span> {email.from}
              </div>
              <div className="text-muted-foreground text-xs">
                <span className="font-medium">To:</span>{" "}
                {Array.isArray(email.to) ? email.to.join(", ") : email.to}
              </div>
            </div>
            <div className="pt-3 border-t whitespace-pre-wrap">
              {email.body}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};