import { createAgent } from '@/app/api/chat/agent';
import { MyMessage } from '@/app/api/chat/route';
import { convertToModelMessages, stepCountIs } from 'ai';
import { evalite } from 'evalite';
import { createUIMessageFixture } from './create-ui-message-fixture';
import { deepseekChat } from '../shared/model';
evalite.each([
  {
    name:'deepseek v4flash',
    input:deepseekChat
  },
])('搜索信息 / 查找资料',{
  data: [
    {
      input: createUIMessageFixture<MyMessage>(
        '我买的是哪一套房子？地址是什么？',
      ),
      expected:
        '你在曼彻斯特乔尔顿区维多利亚林苑 42 号买了一套房子，邮编 M21 9EH。',
    },
  ],
  task:async (input,model)=>{
    const agent = createAgent({
      memories:[],
      relatedChats:[],
      model:model,
      stopWhen:stepCountIs(10),
      messages:input
    });
    const result =await agent.generate({
      messages:convertToModelMessages(input)
    })
    return {
      text:result.text,
      toolCall:result.steps.map((step)=>step.toolCalls)
    }
  },
  columns:({input,output,expected})=>{
    return [
    {
      label:'输入',
      value:input
    },
    {
      label:'摘要',
      value:output.text
    },
    {
      label:'工具调用',
      value:output.toolCall
    },
    {
      label:'期望',
      value:expected
    }
  ]
}
})
