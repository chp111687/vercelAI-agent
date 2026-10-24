# 项目长期笔记

## 项目背景
- 来源：AI Hero workshop「用 TypeScript 构建个人助理」脚手架（Next.js 15 + Vercel AI SDK v5 + Radix UI + Tailwind 4）
- README.md / CLAUDE.md 目前为整篇英文文档
- 用户希望把英文注释/文档逐步中文化
- 状态（2026-10-02）：必做部分已完成（README/CLAUDE 整篇 + 10 个业务代码文件注释）。脚手架注释（prompt-input.tsx、ui/sidebar.tsx）与注释掉的代码按用户约定保持英文不动。
- UI 文案中文化（2026-10-03）：仅翻业务自有文件（src/app/* 与 src/components/{side-bar,top-bar,theme-toggle}），邮件数据集 emails.json 与第三方脚手架（ui/、ai-elements/）保持英文不动；tsc 通过。

## 依赖版本约束（AI SDK v5，重要）
- 核心 `ai@5.x` 用 provider 规范 **v2**（对应 `@ai-sdk/provider@2.x` / `provider-utils@3.x`）。
- 同线 provider 必须都是 2.x：`@ai-sdk/google@2.x`、`@ai-sdk/anthropic@2.x`、`@ai-sdk/react@2.x`、**`@ai-sdk/openai@2.x`**（如 2.0.135）。
- ⚠️ 踩坑（2026-10-14）：用户 `pnpm add @ai-sdk/openai`（未指定版本）拉到了 **4.x**（provider 规范 v4，属 AI SDK 6 一代），与 `ai@5` 不兼容 → `embedMany({model})` 报「`EmbeddingModelV4` 不能赋给 `EmbeddingModelV2`」。
- 修复：package.json 固定 `"@ai-sdk/openai": "^2.0.135"` 后重装。（3.x=规范 v3、4.x=规范 v4，都不行。）
- 方法名以 2.x 为准：`openai().textEmbeddingModel(id)`（返回 `EmbeddingModelV2`，**未弃用**）、`openai().chat(id)`（返回 `LanguageModelV2`）。**2.x 没有 `embeddingModel` 方法**（那是 4.x 的叫法）。
- 教训：给 AI SDK 装 provider 包，务必确认与核心 `ai` 同代，别裸装 latest。
- 换 `node_modules` 版本后若编辑器仍报旧错（指向已不存在的 `index.d.ts` 行号）：那是 **VS Code TS 服务器旧缓存**，`TypeScript: Restart TS Server` / Reload Window 即可；以命令行 `tsc --noEmit` 结果为准。
- 大版本配对全表：`ai@4`↔openai **1.x**(规范 v1)、`ai@5`↔openai **2.x**(v2)、`ai@6`↔openai **3.x**(v3)。
- ⚠️ pnpm 换版本后会**残留旧大版本的孤立包**（如 `node_modules/.pnpm/@ai-sdk+provider@4.0.26`、`@ai-sdk+provider-utils@5.0.58`），锁文件已不含但磁盘还在 → 编辑器仍可能解析到 v4 类型。需手动 `rm -rf` 才能彻底干净。判断缓存/残骸证据：报错行号指向的参数类型文件。
- 改**用户正开在编辑器里的文件**后，务必让其 `File: Revert File` 再保存，否则其未保存旧缓冲区会在 Ctrl+S 时覆盖你的修改。

## 注释中文化范围（2026-10-02 扫描结论）
- 扫描 61 个 ts/tsx 文件，约 12 个含描述性英文注释（合计约 67 条）
- 业务自有代码（优先中文化）：persistence-layer.ts(20)、actions/memories.ts(4)、api/chat/route.ts(2)、memory-list.tsx(2)、add-memory-modal.tsx(1)、search/page.tsx(2)、search/per-page-selector.tsx(1)、ai-elements/branch.tsx(2)、reasoning.tsx(3)、web-preview.tsx(1)
- 第三方脚手架（可选）：src/components/ai-elements/prompt-input.tsx(17 条注释，来自 shadcn/ai-elements 库)、src/components/ui/sidebar.tsx(12)
- 不需改：src/components/ui/ 下其余 19 个 Radix 基础组件（基本无注释）；side-bar.tsx 中 L47-48 是被注释掉的代码非描述性注释

## 模型迁移与流式陷阱（2026-10-24）
- 主模型已从 Google Gemini 迁到本地 Ollama（`shared/model.ts`：qwen3.5:9b + bge-m3，OpenAI 兼容端点 `localhost:11434/v1`，provider 用 `@ai-sdk/openai@2.x` 的 `.chat()` / `.textEmbeddingModel()`）。
- ⚠️ **坑1：execute 里 await 必须包 try/catch**。`generate-title.ts` 残留 `google(...)` 无 Key → reject → `route.ts` 的 `await generateTitlePromise` 炸掉 createUIMessageStream 的 execute → 流静默关闭（表现：工具能执行但前端无回复、标题卡 "Generating title..."）。已修复：标题改用 ollamaChat + try/catch。
- ⚠️ **坑2（更重要）：AI SDK v5 `streamText` 默认 `stopWhen: stepCountIs(1)` 只跑一步**，工具结果不会回传给模型生成最终回答——必须显式 `stopWhen: [stepCountIs(N)]` 才有多步工具调用。v5 没有 `maxSteps` 参数（TS 会报不存在）。已用对照实验实锤：无 stopWhen 时工具调用后 text=0 字符（finishReason=tool-calls），加了之后正常输出。
- 教训：换模型后全局搜残留的 `google(` 调用；改代码别顺手删"看不懂"的配置（stopWhen 当时就看错了）；流内错误默认被吞，用 `streamText({ onError })` 打印。
- 调试利器：直接查 `data/db.local.json` 里保存的消息 parts，能看出流死在哪一步；写临时脚本用项目同款依赖做对照实验最可靠。
- 调试日志：`search-tools.ts` 打印 BM25/Embedding/最终返回数；`route.ts` 打印流生命周期与 streamText 错误。
