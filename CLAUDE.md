# CLAUDE.md

本文件用于在操作本仓库代码时，为 Claude Code（claude.ai/code）提供指引。

## 开发命令

- **包管理器**：所有包操作均使用 `pnpm`
- **启动开发服务器**：`pnpm run dev`（使用 Turbopack，运行于 http://localhost:3000）
- **构建**：`pnpm run build`（使用 Turbopack）
- **启动生产环境**：`pnpm start`

## 架构

这是一个基于 Next.js 15 的 AI 聊天应用，使用 Vercel AI SDK 接入 Anthropic 的 Claude。

### 关键技术

- **框架**：Next.js 15（App Router）
- **AI SDK**：Vercel AI SDK（`ai` 包），配合 `@ai-sdk/anthropic` 与 `@ai-sdk/react`
- **模型**：Claude Sonnet 4.5
- **流式输出**：使用 `streamText` API 进行 UI 消息流式传输
- **Markdown 渲染**：使用 `streamdown`
- **UI**：Radix UI 组件 + Tailwind CSS 4

### 目录结构

- `src/app/api/chat/route.ts` - 聊天 API 接口，使用 `streamText` 接入 Anthropic
- `src/app/page.tsx` - 主聊天界面，使用 `useChat` Hook
- `src/components/ai-elements/` - 可复用的 AI 聊天 UI 组件（会话、消息、提示输入、回复、推理、来源等）
- `src/components/ui/` - 通用 Radix UI 组件

### API 路由模式

聊天接口（`/api/chat`）通过 `safeValidateUIMessages` 校验 UI 消息，将其转换为模型消息，并以开启来源与推理的方式流式返回响应：

```typescript
return result.toUIMessageStreamResponse({
  sendSources: true,
  sendReasoning: true,
});
```

### 消息分片（Parts）系统

消息包含一个 `parts` 数组，可容纳多种类型：
- `text` - 普通文本内容
- `reasoning` - 来自 Claude 的扩展思考内容
- `source-url` - 回复中引用的 URL

UI 会对每种分片类型进行差异化渲染。

### 组件架构

AI 元素是可组合的原子组件：
- **Conversation**：带滚动管理的容器
- **Message / MessageContent**：单条消息气泡
- **PromptInput**：复杂输入组件，含附件、模型选择与提交控制
- **Response**：对 `Streamdown` 的封装，用于带语法高亮的 Markdown 渲染
- **Reasoning**：可折叠的扩展思考块
- **Sources**：可折叠的来源引用

### 样式模式

使用基于对象的函数参数（遵循本 CLAUDE.md 的约定），并通过 `@/lib/utils` 中的 `cn()` 工具配合 `tailwind-merge` 实现条件类名。
