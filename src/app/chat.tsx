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
} from "@/components/ai-elements/tool";

import { Fragment, startTransition, useEffect, useState } from "react";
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

  const ref = useFocusWhenNoChatIdPresent(chatIdFromSearchParams);

  const handleSubmit = (message: PromptInputMessage) => {
    const hasText = Boolean(message.text);
    const hasAttachments = Boolean(message.files?.length);

    if (!(hasText || hasAttachments)) {
      return;
    }

    startTransition(() => {
      sendMessage(
        {
          text: message.text || "已通过附件发送",
          files: message.files,
        },
        {
          body: {
            id: chatIdInUse,
            model,
          },
        }
      );

      setInput("");

      if (!chatIdFromSearchParams) {
        router.push(`/?chatId=${chatIdInUse}`);
        setBackupChatId(crypto.randomUUID());
      }
    });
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