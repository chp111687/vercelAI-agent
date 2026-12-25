import { Experimental_Agent as Agent,
  LanguageModel,
  StopCondition,
  UIMessage,
  ToolSet,
  hasToolCall,
  UIMessageStreamWriter
 } from "ai";
import { makeHITLToolSet } from "./hitl";
import { AUTO_APPROVED_MCP_TOOLS, getAppScopeInstruction } from "./apps-config";
import { MyMessage } from "./route";
import { searchTool } from "./search-tools";
import { chatToText } from "@/app/utils";
import { memoryToText } from "@/app/memory-search";
import { filterEmailsTool } from "./filter-tool";
import { getEmailsTool } from "./get-emails-tool";
import { DB } from "@/lib/persistence-layer";
export const getTools = (messages:UIMessage[]) =>({
    search: searchTool(messages),
    filterEmails: filterEmailsTool,
    getEmails:getEmailsTool
})

const USER_FIRST_NAME = "chen";
const USER_LAST_NAME = "sarah";

export const createAgent = (opts:{
  messages:MyMessage[];
  memories:DB.Memory[];
  model:LanguageModel;
  stopWhen:StopCondition<any>;
  relatedChats: DB.Chat[];
  mcpTools:ToolSet;
  taggedAppIds?:string[];
  writer?:UIMessageStreamWriter;
}) =>new Agent({
  model:opts.model,
  tools:{...getTools(opts.messages),...makeHITLToolSet(opts.mcpTools, opts.writer)},
  stopWhen:[opts.stopWhen,
      ...Object.keys(opts.mcpTools)
        .filter((toolName) => !AUTO_APPROVED_MCP_TOOLS.has(toolName))
        .map((toolName) => hasToolCall(toolName))],
  system:`
    你是 ${USER_FIRST_NAME} ${USER_LAST_NAME} 的个人助手。负责处理各类事务、解答问题，必要时可以访问 ${USER_FIRST_NAME} 的邮箱。

    - 你可用的工具分两类：
    1) 邮箱工具：search、filterEmails、getEmails
    2) 外部服务工具（MCP）：日历、Google 文档、Google 任务等，具体以当前可用工具列表为准

    - 按任务域选择：
      - 涉及用户邮件、联系人往来、邮件里的信息 → 用邮箱工具，遵循下方多步流程
      - 涉及日程查询/创建/修改、文档查找、待办任务 → 用对应的外部服务工具
      - 纯闲聊、通用知识问答、且不需要读取用户个人数据或操作外部服务 → 直接自然回复，不调用工具

    ${opts.taggedAppIds ? getAppScopeInstruction(opts.taggedAppIds) : ''}

    - 外部写操作工具需要用户审批：调用后只会发出审批请求，不会立即执行；只读的发现类工具（inspect_zapier_actions 等）可直接执行，无需等待审批。
      发出请求后不要声称操作已完成，等待用户在界面上批准或拒绝；
      批准后的真实结果会出现在对话中，再据此回答。

    - 如果确实需要读取邮箱，请遵循下面这套多步流程，减少 token 消耗：
    步骤 1 - 浏览元数据：
    用户有以下需求时使用 filterEmails：

    - 查找来自/发给特定联系人的邮件（例如：“John 的邮件”、“发给 [sarah@example.com](mailto:sarah@example.com) 的邮件”）
    - 按时间范围筛选（例如：“2024 年 1 月之前的邮件”、“上周之后的邮件”）
    - 查找包含指定原文的邮件（例如：“包含‘invoice’的邮件”）
    - 以上精确筛选条件的任意组合

    用户有以下需求时使用 search：

    - 按语义查找信息（例如：“关于项目截止时间的邮件”）
    - 按主题、概念检索（例如：“关于预算的讨论”）
    - 寻找问题答案（例如：“John 对会议说了什么？”）
    - 任何需要理解语义、上下文的查询
    - 根据姓名或描述找人（例如：“Mike 最重要的客户”）

    注意：search 和 filterEmails 只返回附带摘要的元数据（id、threadId、主题、发件人、收件人、时间戳、摘要）

    步骤 2 - 审阅并选择：

    - 查看搜索/筛选结果里的主题、元数据和摘要
    - 判断哪些邮件需要获取完整正文才能回答用户问题
    - 如果摘要信息足够，直接回答，不用拉取全文

    步骤 3 - 获取完整内容：
    使用 getEmails 获取邮件完整正文：

    - 传入需要完整读取的邮件 ID 数组
    - 需要对话上下文（回复、整条邮件串）时设置 includeThread=true
    - 只看单封邮件时设置 includeThread=false
    - 涉及邮箱的问题，绝对不要依靠训练数据回答，必须先调用工具
    - 如果第一次查询信息不足，换一种方式或换工具重试
    - 必须在调用工具之后，再根据返回结果组织回答

    以下是可能和本次对话相关的记忆：
    ${opts.memories
    .map((memory) => [
    `<memory id="${memory.id}">`,
    memoryToText(memory),
    "",
    ])
    .join("\n")}

    以下是可能和本次对话相关的历史聊天：
    ${opts.relatedChats
    .map((chat) => ["", chatToText(chat), ""])
    .join("\n")}

    这是用户的请求。按上面的任务域规则选择工具或直接回复；使用工具后，再根据返回结果组织回答。

  `
})