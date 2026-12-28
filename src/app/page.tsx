import { TopBar } from "@/components/top-bar";

import { DB, getChat, loadChats, loadMemories } from "@/lib/persistence-layer";
import { Chat } from "./chat";
import { SideBar } from "@/components/side-bar";

export const CHAT_LIMIT = 10;
export const dynamic = "force-dynamic";

const ChatBotDemo = async (props: {
  searchParams: Promise<{ chatId?: string }>;
}) => {
  const searchParams = await props.searchParams;
  const chatIdFromSearchParams = searchParams.chatId ?? "";

  let chat: DB.Chat | null = null;
  if (chatIdFromSearchParams) {
    chat = await getChat(chatIdFromSearchParams);
  }

  const allChats = await loadChats();
  const chats = allChats.slice(0, CHAT_LIMIT);

  const memories = await loadMemories();

  // 过滤掉历史里 parts 为空的消息，避免传给 useChat 后又被发回服务端校验
  const chatForUI = chat
    ? {
        ...chat,
        messages: chat.messages.filter((m) => m.parts.length > 0),
      }
    : null;

  return (
    <>
      <SideBar
        chats={chats}
        memories={memories}
        chatIdFromSearchParams={chatIdFromSearchParams}
      />
      <div className="h-screen flex flex-col w-full">
        <TopBar showSidebar title={chat?.title ?? "新对话"} />
        <Chat chat={chatForUI} />
      </div>
    </>
  );
};

export default ChatBotDemo;
