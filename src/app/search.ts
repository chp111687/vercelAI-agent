import BM25 from "okapibm25";
import fs from "fs/promises";
import path from "path";

export interface Email {
  id: string;
  threadId: string;
  from: string;
  to: string | string[];
  cc?: string[];
  subject: string;
  body: string;
  timestamp: string;
  inReplyTo?: string;
  references?: string[];
  labels?: string[];
  arcId?: string;
  phaseId?: number;
}
export async function  searchWithBM25( keywords: string[],emails: Email[]){
  //把每封邮件的主题和正文拼接成一个字符串数组
  const corpus = emails.map(email => `${email.subject} ${email.body}`);
  //使用BM25算法计算每封邮件的得分
  const scores:number[] = (BM25 as any)(corpus, keywords);
  //把邮件得分映射到邮件对象上
  const results = scores
    .map((score, index) => ({ score,email: emails[index] }))
    //根据得分排序
    .sort((a, b) => b.score - a.score);
  return results;
}
//加载邮件
export async function loadEmails(): Promise<Email[]> {
  const filePath = path.join(process.cwd(),"data", "emails.json");
  const fileContents = await fs.readFile(filePath, "utf8");
  return JSON.parse(fileContents) as Email[];
}