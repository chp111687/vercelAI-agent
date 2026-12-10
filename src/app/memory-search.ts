import { loadMemories,DB } from "@/lib/persistence-layer";
import { MyMessage } from "./api/chat/route";
import { searchWithEmbeddings } from "./search";
import { messageHistoryToQuery } from "./utils";
export const memoryToText = (memory:DB.Memory)=>{
  return `${memory.title}:${memory.content}`;
}
export const searchMemories = async (opts:{messages:MyMessage[]})=>{
  const memories = await loadMemories();
  const query = messageHistoryToQuery(opts.messages);
  const results = await searchWithEmbeddings(
    query,
    memories,
    memoryToText,
  )
  return results;
}