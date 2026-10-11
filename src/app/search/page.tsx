import { TopBar } from "@/components/top-bar";
import { SearchInput } from "./search-input";
import { EmailList } from "./email-list";
import { SearchPagination } from "./search-pagination";
import { PerPageSelector } from "./per-page-selector";
import fs from "fs/promises";
import path from "path";
import { loadChats, loadMemories } from "@/lib/persistence-layer";
import { CHAT_LIMIT } from "../page";
import { SideBar } from "@/components/side-bar";
import { searchWithBM25, loadEmails } from "../search";

interface Email {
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



export default async function SearchPage(props: {
  searchParams: Promise<{ q?: string; page?: string; perPage?: string }>;
}) {
  const searchParams = await props.searchParams;
  const query = searchParams.q || "";
  const page = Number(searchParams.page) || 1;
  const perPage = Number(searchParams.perPage) || 10;

  const allEmails = await loadEmails();
  // 使用BM25算法进行搜索
  const emailsWithScroes = await searchWithBM25(
    query.toLowerCase().split(" "),
    allEmails
  );
  
  // 转换邮件格式以适配展示需求
  const transformedEmails = emailsWithScroes
    .map(({ email,score }) => ({
      id: email.id,
      from: email.from,
      subject: email.subject,
      preview: email.body.substring(0, 100) + "...",
      content: email.body,
      date: email.timestamp,
      score: score,
    }))
    .sort((a, b) => b.score - a.score); // 按得分排序

  // 根据搜索关键词过滤邮件 改为根据得分过滤邮件
  const filteredEmails = query
    ? transformedEmails.filter((email) => email.score > 0)
    : transformedEmails;

  const totalPages = Math.ceil(filteredEmails.length / perPage);
  const startIndex = (page - 1) * perPage;
  const paginatedEmails = filteredEmails.slice(
    startIndex,
    startIndex + perPage
  );
  const allChats = await loadChats();
  const chats = allChats.slice(0, CHAT_LIMIT);
  const memories = await loadMemories();

  return (
    <>
      <SideBar chats={chats} memories={memories} chatIdFromSearchParams={""} />
      <div className="h-screen flex flex-col w-full">
        <TopBar showSidebar={true} title="数据" />
        <div className="flex-1">
          <div className="max-w-4xl mx-auto xl:px-2 px-6 py-6">
            <div className="mb-6">
              <p className="text-sm text-muted-foreground">
                浏览你的邮件归档
              </p>
            </div>

            <div className="flex md:items-center md:justify-between gap-4 flex-col md:flex-row">
              <SearchInput initialQuery={query} currentPerPage={perPage} />
              <PerPageSelector currentPerPage={perPage} query={query} />
            </div>

            <div className="mt-6">
              <div className="flex items-center justify-between mb-3">
                <p className="text-sm text-muted-foreground">
                  {query ? (
                    <>
                      找到 {filteredEmails.length} 条与 &ldquo;
                      {query}
                      &rdquo; 相关的结果
                    </>
                  ) : (
                    <>找到 {filteredEmails.length} 封邮件</>
                  )}
                </p>
              </div>
              <EmailList emails={paginatedEmails} />
              {totalPages > 1 && (
                <div className="mt-6">
                  <SearchPagination
                    currentPage={page}
                    totalPages={totalPages}
                    query={query}
                    perPage={perPage}
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
