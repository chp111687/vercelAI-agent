import { DB,loadChats } from "@/lib/persistence-layer";
import { searchWithEmbeddings } from "./search";
import { chatToText,messageHistoryToQuery } from "./utils";
import { MyMessage } from "./api/chat/route";
const CHATS_TO_SEARCH = 3;

export const searchForRelatedChats = async (currentId:string,messages:MyMessage[]) => {
  //搜索其他会话中与当前消息历史相关的会话
  const allOtherChats = (await loadChats()).filter(chat => chat.id !== currentId);
  //将当前消息历史转换为查询向量
  const query = messageHistoryToQuery(messages);
  //使用嵌入搜索找到与当前消息历史相关的会话
  const relatedChats = await searchWithEmbeddings(query,allOtherChats,chatToText);
  return relatedChats.slice(0,CHATS_TO_SEARCH);
}