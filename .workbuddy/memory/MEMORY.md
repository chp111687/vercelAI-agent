# 项目长期笔记

## 项目背景
- 来源：AI Hero workshop「用 TypeScript 构建个人助理」脚手架（Next.js 15 + Vercel AI SDK v5 + Radix UI + Tailwind 4）
- README.md / CLAUDE.md 目前为整篇英文文档
- 用户希望把英文注释/文档逐步中文化
- 状态（2026-10-02）：必做部分已完成（README/CLAUDE 整篇 + 10 个业务代码文件注释）。脚手架注释（prompt-input.tsx、ui/sidebar.tsx）与注释掉的代码按用户约定保持英文不动。
- UI 文案中文化（2026-10-03）：仅翻业务自有文件（src/app/* 与 src/components/{side-bar,top-bar,theme-toggle}），邮件数据集 emails.json 与第三方脚手架（ui/、ai-elements/）保持英文不动；tsc 通过。

## 注释中文化范围（2026-10-02 扫描结论）
- 扫描 61 个 ts/tsx 文件，约 12 个含描述性英文注释（合计约 67 条）
- 业务自有代码（优先中文化）：persistence-layer.ts(20)、actions/memories.ts(4)、api/chat/route.ts(2)、memory-list.tsx(2)、add-memory-modal.tsx(1)、search/page.tsx(2)、search/per-page-selector.tsx(1)、ai-elements/branch.tsx(2)、reasoning.tsx(3)、web-preview.tsx(1)
- 第三方脚手架（可选）：src/components/ai-elements/prompt-input.tsx(17 条注释，来自 shadcn/ai-elements 库)、src/components/ui/sidebar.tsx(12)
- 不需改：src/components/ui/ 下其余 19 个 Radix 基础组件（基本无注释）；side-bar.tsx 中 L47-48 是被注释掉的代码非描述性注释
