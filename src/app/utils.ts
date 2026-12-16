import { MyMessage } from "./api/chat/route";
import { DB } from "@/lib/persistence-layer";

export const messagePartsToText = (parts:MyMessage["parts"])=>{
  // 将消息的 parts 转换为纯文本字符串
  return parts.map((part)=>{
    if(part.type === "text"){
      return part.text;
    }
  }).filter((s)=> typeof s === "string").join("\n");
}
// 将消息数组转换为纯文本字符串
export const messagesToText = (messages:MyMessage)=>{
  return `${messages.role}:${messagePartsToText(messages.parts)}`;
}
/**
 * 接收消息历史，返回可用于语义搜索的查询语句
 *
 * 会把最新一条消息重复加入两次，提高它在搜索结果中的权重
 */
export const messageHistoryToQuery  = (messages:MyMessage[])=>{
  //取出最后一条消息作为查询，前面的消息作为上下文
  const mostMessages = messages[messages.length - 1];
  // 将消息数组转换为纯文本字符串拼接成查询字符串
  const query = [...messages,mostMessages].map((message)=>messagesToText(message)).join("\n");
  return query;
}
export const chatToText = (chat:DB.Chat)=>{
  //标题
  const frontmatter = [`Title: ${chat.title}`];
  const summary = chat.llmSummary ? [
    `Summary: ${chat.llmSummary}`,
    `What Worked Well: ${chat.llmSummary.whatWorkedWell}`,
    `What To Avoid: ${chat.llmSummary.whatToAvoid}`,
    `Tags: ${chat.llmSummary.tags.join(", ")}`,
  ] : [];
  const messages = chat.messages.map(messagesToText).join("\n");
  return [...frontmatter, ...summary, messages].join("\n");
}