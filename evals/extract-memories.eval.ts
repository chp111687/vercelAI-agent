import { extractMemoriesInner } from "@/app/api/chat/extract-memories";
import { MyMessage } from "@/app/api/chat/route";
import { evalite } from "evalite";
import { createUIMessageFixture } from "./create-ui-message-fixture";
import { ollamaChat,deepseekChat } from "../shared/model";
evalite.each([
  { name: "qwen3.5:9b", input: ollamaChat },
  { name: "deepseek v4 flash", input: deepseekChat },
])("当记忆为空",{
  data:[
    {
      input:createUIMessageFixture<MyMessage>(
        "我是一个鹅厂工程师"
      )
    }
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
      description: "新增数量应为 1",
      scorer: ({ output }) => {
        return output.additions.length === 1 ? 1 : 0;
      },
    },
  ],
})