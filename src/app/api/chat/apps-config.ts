import {
  Calendar,
  CheckSquare,
  type LucideIcon,
} from 'lucide-react';
import type { ToolSet } from 'ai';
import type { MyMessage } from './route';

//ai使用的工具或应用类型定义
export type AppDefinition = {
  id: string;
  name: string;
  icon: LucideIcon;
  toolPrefix: string;
  selectedApi: string;
};
//包含 Calendar 和 Tasks 应用。toolPrefix 对应旧版 Zapier MCP 的工具名前缀，selectedApi 对应新版 Zapier MCP 的 selected_api 参数。
export const availableApps: AppDefinition[] = [
  {
    id: 'calendar',
    name: 'Calendar',
    icon: Calendar,
    toolPrefix: 'google_calendar_',
    selectedApi: 'GoogleCalendarCLIAPI',
  },
  {
    id: 'tasks',
    name: 'Tasks',
    icon: CheckSquare,
    toolPrefix: 'google_tasks_',
    selectedApi: 'GoogleTasksCLIAPI',
  },
];
//新版 Zapier MCP 不再为每个动作暴露独立工具，而是通过这些通用工具发现并执行动作（动作名作为 tool_name 参数传入）。
const ZAPIER_GENERIC_TOOLS = new Set([
  'inspect_zapier_actions',
  'execute_zapier_read_action',
  'execute_zapier_write_action',
  'get_zapier_skill',
  'list_zapier_connections',
  'list_zapier_skills',
  'discover_zapier_actions',
]);
//只读发现类工具不会改动用户数据，无需人工审批，可直接执行。
export const AUTO_APPROVED_MCP_TOOLS = new Set([
  'inspect_zapier_actions',
  'list_zapier_connections',
  'list_zapier_skills',
  'discover_zapier_actions',
  'get_zapier_skill',
]);
//接收一个 `ToolSet` 和 `appIds` 数组，只返回所选应用相关的工具，确保智能体只看到所选应用的工具。
export const filterToolsByApp = (
  tools: ToolSet,
  appIds:string[]
): ToolSet => {
  if(appIds.length===0){
    return {}
  }
  //获取所选应用 ID 对应的工具前缀。
  const prefixes = availableApps
    .filter((app) => appIds.includes(app.id))
    .map((app) => app.toolPrefix);

  const filteredTools: ToolSet = {};
  for (const [toolName, tool] of Object.entries(tools)) {
    if (
      ZAPIER_GENERIC_TOOLS.has(toolName) ||
      prefixes.some((prefix) => toolName.startsWith(prefix))
    ) {
      filteredTools[toolName] = tool;
    }
  }
  //仅包含与所选应用匹配的工具。

  return filteredTools
}
//生成应用范围约束，告诉模型新版 Zapier MCP 应该操作哪些应用。
export const getAppScopeInstruction = (appIds: string[]): string => {
  const selectedApps = availableApps.filter((app) => appIds.includes(app.id));
  if (selectedApps.length === 0) {
    return '';
  }
  const allowedApis = selectedApps
    .map((app) => `${app.name}(selected_api=${app.selectedApi})`)
    .join('、');
  return [
    `当前用户只启用了以下外部应用：${allowedApis}。`,
    '使用 Zapier MCP 工具（inspect_zapier_actions / execute_zapier_read_action / execute_zapier_write_action）时，只能传入上述 selected_api，禁止操作其他应用。',
    '先调用 inspect_zapier_actions 查看该应用可用的 action、tool_name 与参数，再调用 execute_zapier_read_action 或 execute_zapier_write_action 执行；tool_name（如 google_tasks_create_task）是参数值，不是独立的 MCP 工具名。',
  ].join('\n');
}
//从类型为 `"data-app-tag"` 的消息数据部分提取唯一的应用 ID。这让我们能记住某个对话中选了哪些应用。
export const parseAppIdsFromMessage = (
  message:MyMessage | undefined
):string[]=>{
  if(!message){
    return []
  }
  const appIds = message.parts.filter((part) => part.type === "data-app-tag").map((part) => part.data.appId);
  return[...new Set(appIds)]
}
//从最近的用户消息中解析应用标签，这样工具审批等不带标签的消息也能沿用当前所选应用。
export const parseAppIdsFromMessages = (
  messages: MyMessage[] | undefined
):string[]=>{
  if(!messages){
    return []
  }
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (message.role !== 'user') {
      continue;
    }
    const appIds = parseAppIdsFromMessage(message);
    if (appIds.length > 0) {
      return appIds;
    }
  }
  return []
}