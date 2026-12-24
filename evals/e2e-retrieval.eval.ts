import { createAgent } from '@/app/api/chat/agent';
import { MyMessage } from '@/app/api/chat/route';
import { convertToModelMessages, stepCountIs } from 'ai';
import { evalite } from 'evalite';
import { createUIMessageFixture } from './create-ui-message-fixture';
import { deepseekChat,embeddingModel } from '../shared/model';
import { messagesToText } from '@/app/utils';
import { answerCorrectness } from 'evalite/scorers';
evalite.each([
  {
    name:'deepseek v4flash',
    input:deepseekChat
  },
])('搜索信息 / 查找资料',{
  data: [
    // evals/e2e-retrieval.eval.ts
    // 新增：多跳查询，需要查找并关联多条信息
    {
      input: createUIMessageFixture<MyMessage>(
        "赵鑫在回复贷款预审邮件时提出了哪两个问题，张经理给出了怎样的答复？"
      ),
      expected: "赵鑫询问能否延后提交材料以及线上征信报告是否有效。张经理告知他可以延后三天，带公章的线上征信报告可以使用。",
    },
    {
      input: createUIMessageFixture<MyMessage>(
        "是谁把合同修订版发给林顾问，林顾问对哪一条有顾虑，最后结果是什么？"
      ),
      expected: "王经理把合同修订版发给林顾问。林顾问担心违约金比例偏高，沟通后客户同意这份合同，可以准备线下签约。",
    },
    {
      input: createUIMessageFixture<MyMessage>(
        "陈博最初预约的看房时间是什么时候，他提出了什么改期请求，同时问了房屋什么风险问题？"
      ),
      expected: "陈博原本预约 3 月 15 日下午两点看房，他希望改到 3 月 16 日上午十点，并且询问这套房子有没有抵押记录。",
    },
    {
      input: createUIMessageFixture<MyMessage>(
        "赵鑫完成贷款咨询之后，哪个机构给他发了过户通知，过户预约日期是哪天？"
      ),
      expected: "公证处给赵鑫发送了过户通知，过户预约时间定在 4 月 15 日。",
    },
    {
      input: createUIMessageFixture<MyMessage>(
        "赵鑫先后咨询了哪两份电子材料，这两份电子版是否都被认可？"
      ),
      expected: "赵鑫咨询了线上征信报告和完税凭证，带有公章或电子签章的两份电子版都可以使用。",
    },
    {
      input: createUIMessageFixture<MyMessage>(
        "王经理发来的新版购房合同修改了哪两项内容，客户最后是否接受修改后的条款？"
      ),
      expected: "新版合同修改了交房时间和违约金条款，经过协商，客户接受了违约金相关条款。",
    },
    {
      input: createUIMessageFixture<MyMessage>(
        "销售确认陈博新的看房时间之后，告知了陈博这套房源什么产权情况？"
      ),
      expected: "销售确认新看房时间，并告诉陈博这套房源没有抵押，产权干净。",
    },

    // 新增：筛选查询，用于测试日期范围和邮件数量统计
    {
      input: createUIMessageFixture<MyMessage>(
        "在 2026 年 3 月 10 日至 3 月 13 日之间一共有多少封邮件？"
      ),
      expected: "2026 年 3 月 10 日至 3 月 13 日之间一共有 6 封邮件。",
    },
    {
      input: createUIMessageFixture<MyMessage>(
        "全部邮件里由 zhao.xin@qq.com 发出的邮件一共有多少封？"
      ),
      expected: "zhao.xin@qq.com 一共发出 2 封邮件。",
    },

  ],
  task:async (input,model)=>{
    const agent = createAgent({
      memories:[],
      relatedChats:[],
      model:model,
      stopWhen:stepCountIs(10),
      messages:input,
      mcpTools:{}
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
  },
  scorers:[
    {
      scorer:({input,output,expected})=>{
        return answerCorrectness({
          question:input.map(messagesToText).join('\n'),
          answer:output.text,
          reference:expected,
          model:deepseekChat,
          embeddingModel:embeddingModel
        })
      }
    }
  ]
})
