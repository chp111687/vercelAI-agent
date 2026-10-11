# 个人助理 - 项目仓库

这是 [**用 TypeScript 构建个人助理**](https://www.aihero.dev/cohorts/build-your-own-ai-personal-assistant-in-typescript) 工作坊的项目工作区。你将在此实现技能训练中学到的各项技术，逐步搭建出一个可用的 AI 助手。

## 你将构建什么

在本工作坊中，你将为助手添加以下能力：

- **混合检索系统**（BM25 + 语义向量 + 排序融合）用于搜索 547 封邮件
- **记忆系统**，包含语义召回、工作记忆与情景学习
- **智能体工具**，采用元数据优先的检索模式
- **评测框架**，基于工具调用测试与 LLM 裁判评分
- **人在回路（Human-in-the-loop）**审批系统，用于有破坏性的操作
- **MCP 集成**，用于接入外部工具

## 工作坊结构

- **技能训练**：在独立仓库中学习技术
- **项目实战**：在此实现这些技术
- **迭代**：学习 → 构建 → 测试

## 快速开始

### 环境准备

- Node.js（v20 或更高版本）
- pnpm 包管理器
- AI 服务商的 API 密钥（Google / Anthropic / OpenAI）
- 已完成 AI SDK v5 速成课（工作坊前置要求）

### 安装

1. 安装依赖：

```bash
pnpm install
```

2. 配置环境变量（`.env.local`）：

```bash
GOOGLE_GENERATIVE_AI_API_KEY=your_key_here
ANTHROPIC_API_KEY=your_key_here  # 可选
OPENAI_API_KEY=your_key_here      # 可选
```

3. 启动开发服务器：

```bash
pnpm run dev
```

4. 打开 [http://localhost:3000](http://localhost:3000)

## 项目结构

初始脚手架包含：

- `/src/app/api/chat/route.ts` - 基础聊天接口（你将在此加入智能体与工具）
- `/src/components/ai-elements/` - 聊天 UI 组件（消息、回复、推理等）
- `/src/lib/persistence-layer.ts` - 聊天记录与记忆的持久化层
- `/data/emails.json` - 用于检索练习的 547 封邮件
- `/data/db.local.json` - 聊天与记忆的本地存储

你将在工作坊中添加：

- 搜索算法（BM25、向量嵌入、RRF）
- 智能体工具（搜索、过滤、获取邮件）
- 记忆的抽取与检索
- 人在回路系统
- 评测（Evals）

## 技术栈

- **框架**：Next.js 15（App Router + Turbopack）
- **AI SDK**：Vercel AI SDK v5（提供商无关）
- **模型**：Google Gemini 2.5 Flash（默认）、Claude、GPT-4
- **UI**：Radix UI + Tailwind CSS 4
- **TypeScript**：全量类型安全

## 可用脚本

- `pnpm run dev` - 启动开发服务器（Turbopack）
- `pnpm run build` - 构建生产版本
- `pnpm start` - 启动生产服务器
