import { loadEmails } from "@/app/search";
import { z} from "zod";
import { tool } from "ai";

export const filterEmailsTool = tool({
  description: "可按照**发件人、收件人、日期范围或文本内容**等精确条件筛选邮件。仅返回邮件元数据及摘要片段；如需获取指定邮件的完整内容，请使用 `getEmails` 工具。",
  inputSchema:z.object({
    from:z.string().optional().describe("按发件人邮箱 / 姓名筛选（支持部分匹配，不区分大小写）"),
    to:z.string().optional().describe("按收件人邮箱 / 姓名筛选（支持部分匹配，不区分大小写）"),
    contains:z.string().optional().describe("按邮件内容筛选（支持部分匹配，不区分大小写）"),
    before:z.string().optional().describe("筛选此 ISO 8601 时间戳之前的邮件（示例：`2024-01-01T00:00:00Z`）"),
    after:z.string().optional().describe("筛选此 ISO 8601 时间戳之后的邮件（示例：`2024-01-01T00:00:00Z`）"),
    limit:z.number().default(10).describe("限制返回的邮件数量（默认：10）"),
  }),
  execute:async ({from,to,contains,before,after,limit})=>{
    console.log('要查找的邮件:',{from,to,contains,before,after,limit});
    const emails = await loadEmails();
    let filtered = emails;
    if(from){
      // 不区分大小写
      const fromLower = from.toLowerCase();
      // 部分匹配
      filtered = filtered.filter(email => email.from.toLowerCase().includes(fromLower));
    }
    if(to){
      // 不区分大小写
      const toLower = to.toLowerCase();
      // 部分匹配
      filtered = filtered.filter(email => {
        // 收件人可能是数组或字符串
        const toStr = Array.isArray(email.to) ? email.to.join(" ") : email.to;
        // 不区分大小写
        return toStr.toLowerCase().includes(toLower);
      });
    }
    if(contains){
      // 不区分大小写
      const containsLower = contains.toLowerCase();
      // 部分匹配
      filtered = filtered.filter(email => {
        // 不区分大小写
        return email.subject.toLowerCase().includes(containsLower) ||
          email.body.toLowerCase().includes(containsLower);
      });
    }
    if(before){
      filtered = filtered.filter(email => email.timestamp < before);
    }
    if(after){
      filtered = filtered.filter(email => email.timestamp > after);
    }
    const result = filtered.slice(0, limit)
    console.log('找到邮件:',filtered.length,'返回邮件:',result.length);
    return {
      emails: result.map((email) => {
        // 截取邮件内容摘要
        const snippet = email.body.slice(0, 150).trim() + (email.body.length > 150 ? "..." : "");
        return {
          id: email.id,
          threadId: email.threadId,
          subject: email.subject,
          from: email.from,
          to: email.to,
          timestamp: email.timestamp,
          snippet,
        };
      }),
    }
  }
})