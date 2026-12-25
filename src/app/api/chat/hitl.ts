import { convertToModelMessages,ModelMessage,modelMessageSchema,ToolSet,UIMessageStreamWriter } from "ai";
import { MyMessage } from "./route";
import { AUTO_APPROVED_MCP_TOOLS } from "./apps-config";
//工具审批决策
export type ToolApprovalDecision = 
  | {
    type: "approve";
  }
  | {
    type: "reject";
    reason: string;
  }
//工具审批请求
export type ToolRequiringApproval = {
  id: string;
  name: string;
  input: unknown;
};
//工具审批数据部分
export type ToolApprovalDataParts={
  'approval-request':{
    tool:ToolRequiringApproval
  }
  'approval-decision':{
    toolId: string;
    decision: ToolApprovalDecision;
  }
  'approval-result':{
    output:unknown;
    toolId: string;
  }
}
//工具审批错误
export type HITLError = {
  message: string;
  status: number;
};
//工具审批结果
export type HITLDecisionsToProcess = {
  tool: ToolRequiringApproval;
  decision: ToolApprovalDecision;
};

//转换消息历史 包含工具审批数据部分
export const annotateMessageHistory = (
  messages: MyMessage[],
): ModelMessage[] => {
  const modelMessages = convertToModelMessages<MyMessage>(
    messages,
    {
      convertDataPart(part) {
        if (part.type === 'data-approval-request') {
          return {
            type: 'text',
            text: `The assistant requested to run the tool: ${
              part.data.tool.name
            } with input: ${JSON.stringify(part.data.tool.input)}`,
          };
        }
        if (part.type === 'data-approval-decision') {
          if (part.data.decision.type === 'approve') {
            return {
              type: 'text',
              text: 'The user approved the tool.',
            };
          }
          return {
            type: 'text',
            text: `The user rejected the tool: ${part.data.decision.reason}`,
          };
        }

        if (part.type === 'data-approval-result') {
          return {
            type: 'text',
            text: `The tool returned this result: ${JSON.stringify(
              part.data.output,
            )}`,
          };
        }
      },
    },
  );

  return modelMessages;
};
//查找需要处理的决策
export const findDecisionsToProcess = (opts: {
  mostRecentUserMessage: MyMessage;
  mostRecentAssistantMessage: MyMessage | undefined;
}): HITLError | HITLDecisionsToProcess[] => {
  const { mostRecentUserMessage, mostRecentAssistantMessage } =
    opts;

  // If there's no assistant message, nothing to process
  //如果没有assistant消息,什么也不处理
  if (!mostRecentAssistantMessage) {
    return [];
  }

  // Get all tool requests from assistant
  //从assistant获取所有工具请求
  const tools = mostRecentAssistantMessage.parts
    .filter((part) => part.type === 'data-approval-request')
    .map((part) => part.data.tool);

  // Get all user decisions
  //! 获取所有用户决策
  const decisions = new Map(
    mostRecentUserMessage.parts
      .filter((part) => part.type === 'data-approval-decision')
      .map((part) => [part.data.toolId, part.data.decision]),
  );

  const decisionsToProcess: HITLDecisionsToProcess[] = [];

  for (const tool of tools) {
    const decision = decisions.get(tool.id);

    // User must decide on all tools before continuing
    //用户必须在继续之前对所有工具做出决定
    if (!decision) {
      return {
        message: `No decision found for tool ${tool.id}`,
        status: 400,
      };
    }

    decisionsToProcess.push({
      tool,
      decision,
    });
  }

  return decisionsToProcess;
};
//执行工具审批决策
export const executeHITLDecisions = async(opts:{
  decisions:HITLDecisionsToProcess[];
  writer:UIMessageStreamWriter<MyMessage>;
  MCPTools:ToolSet;
  messages:MyMessage[];
})=>{
  for(const {tool,decision} of opts.decisions){
    if(decision.type==='approve'){
      const result = await opts.MCPTools[tool.name].execute?.(tool.input,{
        messages: convertToModelMessages(opts.messages),
        toolCallId:'foo',
      })
      const messagePart = {
        type:'data-approval-result' as const,
        data:{
          output:result,
          toolId:tool.id,
        }
      }
      opts.writer.write(messagePart)
      opts.messages[opts.messages.length-1].parts.push(messagePart)
    }
  }
  return opts.messages
}
//转换工具集 转换成ai可用的工具
export const makeHITLToolSet = (
  tools: ToolSet,
  writer:UIMessageStreamWriter<MyMessage> | undefined,
)=>{
  const toolEntries = Object.entries(tools);
  const newTools:ToolSet = {};
  for(const [toolName,tool] of toolEntries){
    if (AUTO_APPROVED_MCP_TOOLS.has(toolName)) {
      newTools[toolName] = tool;
      continue;
    }
    newTools[toolName] = {
      ...tool,
      execute:async(input)=>{
        writer?.write({
          type:'data-approval-request',
          data:{
            tool:{
              id:crypto.randomUUID(),
              name:toolName,
              input,
            }
          }
        })
        return "Requested tool execution";
      }
    }
  }
  return newTools
}