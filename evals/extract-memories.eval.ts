import { extractMemoriesInner } from "@/app/api/chat/extract-memories";
import { MyMessage } from "@/app/api/chat/route";
import { evalite } from "evalite";
import { createUIMessageFixture } from "./create-ui-message-fixture";
import { ollamaChat,deepseekChat,embeddingModel } from "../shared/model";
import { answerCorrectness } from "evalite/scorers";

evalite.each([
  { name: "qwen3.5:9b", input: ollamaChat },
  { name: "deepseek v4 flash", input: deepseekChat },
])("当记忆为空",{
  data:[
    {
      input:createUIMessageFixture<MyMessage>(
        "我是一个鹅厂工程师"
      )
    },
    {
      input: createUIMessageFixture<MyMessage>(
        "我需要给李敏发邮件沟通项目截止时间。"
      ),
      expected: null,
    },
    {
      input: createUIMessageFixture<MyMessage>(
      "我在鹅厂做产品经理。我喜欢攀岩和弹吉他，主要使用的编程语言是 TypeScript。"
      ),
      expected:
      "用户在鹅厂担任产品经理。用户喜欢攀岩和弹吉他。用户主要使用的编程语言是 TypeScript。",
    },
    {
      input: createUIMessageFixture<MyMessage>(
      "能帮我看下这个 bug 吗？我今天有点累。对了，我养了一只叫麦麦的金毛，所有软件都偏好深色模式。"
      ),
      expected:
      "用户养了一只名叫麦麦的金毛。用户所有应用都偏好深色模式。",
    },
    {
    input: createUIMessageFixture<MyMessage>(
      "你好，我需要帮忙处理我的 React 项目。",
      "没问题，很乐意帮忙！是什么问题？",
      "我正在开发一个数据看板，在杭州远程办公。",
      "很不错！你在做哪一类看板？",
      "用来追踪健身目标。我很喜欢马拉松，一周训练五天，同时坚持素食。",
      "听起来很棒！你用的是什么技术栈？",
      "Next.js 和 TypeScript，我已经做了八年全栈开发。"
      ),
      expected:
      "用户正在开发一个追踪健身目标的数据看板。用户在杭州远程办公。用户是拥有八年经验的全栈开发者。用户热爱马拉松，每周训练五天。用户坚持素食。",
    },
  ],
  task: async (input,model) =>{
    const {additions,deletions,updates} = await extractMemoriesInner({
      messages:input,
      memories:[],
      model:model,  
    });
    return {additions,deletions,updates}
  },
  scorers: [
    {
      name: "Updates",
      description: "更新数量应为 0",
      scorer: ({output}) => {
        return output.updates.length === 0 ? 1 : 0;
      },
    },
    {
      name: "Deletions",
      description: "删除数量应为 0",
      scorer: ({ output }) => {
        return output.deletions.length === 0 ? 1 : 0;
      },
    },
    {
      name: "Additions",
      description: "新增内容忠实度",
      //如果未给出预期新增内容，则检查模型是否没有生成额外内容。
      scorer: ({ output,input,expected }) => {
        if(expected === null){
          return output.additions.length === 0 ? 1 : 0;
        }
        //如果给出了预期新增内容，则检查模型是否生成了正确的内容。
        return answerCorrectness({
          model:deepseekChat,
          embeddingModel:embeddingModel,
          //将预期新增内容转换为字符串
          answer:output.additions.map(({title,content})=>(`${title}:${content}`)).join("\n"),
          reference:expected,
          question:'给定下面的对话以及预期要存入记忆的新增内容，请判断该新增内容是否符合对话原文与预期记忆项。注意：只有持久记忆才是预期存入的内容。'
        })
      },
    },
  ],
})