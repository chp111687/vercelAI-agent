import { loadEmails } from "@/app/search";
import { tool } from "ai";
import { z } from "zod";
export const getEmailsTool = tool({
  description:"根据邮件 ID 获取指定邮件的完整内容。一般在搜索、筛选之后调用，用来读取邮件正文；还可以选择一并获取整条对话线程。",
  inputSchema:z.object({
    ids:z.array(z.string()).describe("用于获取完整内容的邮件 ID 数组"),
    includeThread:z.boolean().describe("是否一并获取整条对话线程，默认为 false").default(false)
  }),
  execute:async ({ids, includeThread})=>{
    console.log('需要查找邮件数据:',{ids,includeThread});
    const emails = await loadEmails();
    //根据id过滤出需要的内容
    let results = emails.filter(email=>ids.includes(email.id));
    //如果需要获取整条对话线程，则需要根据 threadId 进行过滤
    if(includeThread && results.length>0){
      const threadIds = results.map(email=>email.threadId);
      results = emails.filter(email=>threadIds.includes(email.threadId));
      results.sort((a,b)=>a.timestamp.localeCompare(b.timestamp)); //按时间戳排序
    }
    //返回结果
    return{
      emails:results.map(email=>({
        id: email.id,
        threadId: email.threadId,
        subject: email.subject,
        from: email.from,
        to: email.to,
        timestamp: email.timestamp,
        body: email.body,
        cc: email.cc,
        inReplyTo: email.inReplyTo,
        references: email.references,
      }))
    }
  }
})