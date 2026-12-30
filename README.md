# 个人助理

本项目依托 Matt Pocock（AI Hero）的「[用 TypeScript 构建个人助理](https://www.aihero.dev/cohorts/build-your-own-ai-personal-assistant-in-typescript)」工作坊项目搭建，在其脚手架基础上完成了实现与改造。原项目以本地文件和本地模型运行，现在已改为云端模型、Neon 云端 PostgreSQL 数据库，并加入全站口令鉴权，可部署到 Vercel。

## 功能

- 邮件混合检索：BM25 关键词检索与向量语义检索并行，经 RRF 融合排序后由模型重排，返回最相关的文本块
- 邮件浏览页：按关键词搜索、分页、每页条数调整
- 长期记忆：对话结束后由模型抽取、更新或删除记忆，检索时按语义召回注入系统提示
- 情景反思：为每次对话生成标签、摘要、有效做法与需规避的问题，供后续相似对话参考
- 智能体工具：搜索、过滤、按需取邮件全文，采用元数据优先的调用方式
- 人在回路审批：对有外部影响的工具调用先请求确认
- MCP 集成：接入 Zapier 的外部工具
- 评测：基于 evalite 的检索与记忆抽取评测

## 技术栈

- 框架：Next.js 15.5.4（App Router、Turbopack）、React 19、TypeScript
- AI SDK：Vercel AI SDK v5（`@ai-sdk/openai` 兼容端点）
- 模型：阿里云百炼 `qwen4-max`（聊天）、`qwen3.7-text-embedding-flash`（向量）；DeepSeek 用于标题生成、反思与部分记忆抽取
- 数据库：Neon（Serverless PostgreSQL）+ Prisma 6.19.0
- UI：Radix UI、Tailwind CSS 4、streamdown
- 检索：okapibm25、@langchain/textsplitters

## 目录结构

```
src/app/
  page.tsx                 主聊天页（服务端读取会话与记忆）
  chat.tsx                 聊天界面，useChat 与工具渲染
  search.ts                邮件加载、切块、BM25、向量检索与 RRF、向量缓存
  search/page.tsx          邮件浏览页
  rerank.ts                 LLM 重排
  memory-search.ts          记忆语义召回
  message-search.ts          历史消息检索
  reflect-on-chat.ts         对话反思与摘要写回
  api/auth/route.ts         口令校验与 cookie 下发
  api/chat/route.ts         聊天接口与流生命周期
  api/chat/                 智能体、检索工具、记忆抽取、HITL、MCP 等
  login/page.tsx            口令登录页
src/lib/
  prisma.ts                 Prisma Client 单例
  persistence-layer.ts     会话与记忆的读写（原为本地 JSON，已改为 Prisma）
  auth.ts                   cookie 令牌派生
src/middleware.ts           全站口令鉴权
shared/model.ts              模型与端点的集中定义
prisma/schema.prisma         Chat、Memory、Email、EmbeddingCache 表定义
prisma/seed.ts               会话、记忆、邮件迁移脚本
prisma/seed-embeddings.ts    向量缓存迁移脚本
data/emails.json             邮件语料（565 条，559 个唯一 id）
data/db.local.json           迁移源（聊天与记忆的本地快照）
data/embeddings/             向量缓存迁移源（本地历史文件，运行时不再读写）
evals/                       评测用例
```

## 环境与启动

需要 Node.js 20 以上和 pnpm。在【项目根目录】执行：

```bash
pnpm install
```

`postinstall` 会自动执行 `prisma generate` 生成客户端。

在项目根目录创建 `.env`，配置以下变量：

| 变量 | 用途 |
| --- | --- |
| `APP_PASSWORD` | 全站访问口令；配置后访问任何页面都需先登录，未配置时放行 |
| `DATABASE_URL` | Neon 的 Pooled 连接串，由 `neon init` 或 Neon 控制台获取 |
| `DASHCOPE_API_KEY` | 阿里云百炼密钥 |
| `DASHCOPE_BASE_URL` | 百炼 OpenAI 兼容端点 `/compatible-mode/v1` |
| `DEEPSEEK_API_KEY` | DeepSeek 密钥，用于标题生成与反思 |
| `ZAPIER_MCP_URL` | Zapier MCP 地址，不接入外部工具可不填 |

`GEMINI_API_KEY`、`DATABASE_URL_UNPOOLED`、`NEON_BRANCH`、`NEON_BRANCH_ID`、`NEON_FUNCTION_HOST_SUFFIX` 由 Neon 接入时写入，当前代码不依赖。密钥不要提交进 Git，`.env*` 已被忽略。

数据库表由 Prisma 管理，旧数据可用迁移脚本导入：

```bash
pnpm db:push
pnpm db:seed
```

`db:seed` 是幂等的：从 `data/db.local.json` 导入会话与记忆，从 `data/emails.json` 导入邮件，主键冲突时跳过。当前库中为 22 条会话、14 条记忆、559 封邮件。

`db:seed:embeddings` 把 `data/embeddings/` 下的历史向量缓存批量导入 `EmbeddingCache` 表，同样幂等，首次部署前执行一次即可（当前已导入 523 条）。

启动开发服务器：

```bash
pnpm dev
```

打开 http://localhost:3000 ，若配置了 `APP_PASSWORD` 会先跳转 `/login`。

## 数据库

`prisma/schema.prisma` 定义四张表：

- `Chat`：`messages` 用 `Json` 列存完整消息数组，`llmSummary` 存对话摘要
- `Memory`：记忆标题、内容与时间戳
- `Email`：邮件语料，收件人、抄送、引用、标签等数组字段用 `Json` 列存
- `EmbeddingCache`：向量缓存，`key` 由模型名与内容哈希组成，向量数组存 `Json` 列

会话、标题、助手回复、记忆与摘要都在各自操作发生时经 `persistence-layer.ts` 直接写入数据库，没有定时同步。邮件是静态语料，运行时只读。向量缓存也存于数据库中：查库命中直接使用，未命中的按 20 条一批调用云端向量模型（`search.ts` 的 `BATCH_SIZE`），生成后批量写回；写缓存失败不影响本次检索。这样运行时不写本地文件，适配 Vercel 的只读文件系统。

## 部署

应用面向 Vercel 部署，数据库用 Neon 云端 PostgreSQL。部署前需将代码推到自己的私有仓库，并在 Vercel 项目的环境变量中填入上表各变量，尤其是 `APP_PASSWORD`，否则鉴权不生效。Vercel 构建命令为 `pnpm build`（`next build --turbopack`），`postinstall` 会生成 Prisma Client。

`data/embeddings/` 不进仓库，运行时也不需要它；向量缓存随数据库走，云端与本地共用同一份，冷启动不会重复生成。`postinstall` 会执行 `prisma generate`，`/api/chat/route.ts` 已设置 `maxDuration = 60`。

## 可用脚本

| 命令 | 作用 |
| --- | --- |
| `pnpm dev` | 启动开发服务器（Turbopack） |
| `pnpm build` | 生产构建 |
| `pnpm start` | 启动生产服务器 |
| `pnpm db:push` | 将 schema 同步到数据库并生成 Prisma Client |
| `pnpm db:seed` | 导入旧数据 |
| `pnpm db:seed:embeddings` | 导入历史向量缓存 |
| `pnpm dev:eval` | 以 watch 模式运行 evalite 评测 |
| `pnpm tsc --noEmit` | 类型检查 |
