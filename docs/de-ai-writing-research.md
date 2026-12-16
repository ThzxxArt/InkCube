# 去 AI 味写作方案调研（v0.1.64 输入）

> 调研日期：2026-12-16 ｜ 用途：为 InkCube v0.1.64 的「人味体检 2.0 + 定点去 AI 味精修」提供外部实践依据。
> 结论先行：**去 AI 味不是删词表，而是保住事实与声口的前提下，做表达层的精确编辑。**

## 1. 调研范围

本次重点阅读了 2025–2026 年间可公开访问的中文写作/网文改稿方案与英文 fiction humanize 实践：

- 《消除“罪证”：给写作去除“AI味”的不完全手册（2026版）》（36氪，2026-06）：强调提供作者样本/风格锚点、用对照反馈微调，并给出“保留原文要点、加入口语连接、允许轻微冗余”等提示词方向。
- ZenStory《去AI味怎么改：AI小说三遍改稿，删到哪该停》（2026-12）：提出**故事层 → 用笔层 → 表达层**的三层改稿顺序、**删除测试**（删掉这句是否损失伏笔/信息/人物/因果/声口/节奏）、“不要在去味时编造原文没有的道具/手续/动作”，以及“不要把文本删成抽干内心的电报提纲”。
- 开源中文网文规则集 `novel-writer/references/anti-ai-writing.md`：给出 10 类中文 AI 写作模式（高频词、弱化副词、意义膨胀、万能结论、论文体、书面连词、三连排比、解释腔/上帝视角/安排感等）；特别指出**短句是工具不是默认**：常态叙述用逗号承接 2–4 个动作/信息（逗号间约 8–12 字，整句约 20–30 字），通篇 3–8 字短句反而是另一种模板（电报体）。
- 马良写作博客《从“AI味”到“人味”》《AI写网文的模板味怎么改》（2026）：总结万能开头、连接词过度、句长均匀、情感词过于正确、排比成瘾、缺乏口语、段落总分总等特征；改法是补具体处境，不是换近义词；改完要逐段对照事实与词义是否漂移。
- 灵笔教程《让作品更有“人味”：去 AI 味的原理与实践》（2026-07）：采用**精确编辑（search/replace）模式**逐段给出修改方案，让作者逐条接受/拒绝；相比整章重写，改动可见、保留写得好的部分、风险可控。
- 英文实践（WriteHuman、Inkshift、KudoNovel《AI Slop Index》2026-10 等）：burstiness（句长/节奏波动）、specificity（具体名词/数字/感官）、对话中断与答非所问、打破对称段落、减少过度解释与“不是 X，而是 Y”等；同时指出固定词表会过时，前沿模型会规避旧套话但保留“统计平均感”。
- 维基百科《Signs of AI writing》相关整理（经中文文章转述）：过度对称、三段式排比、模糊归因、升华式结尾、破折号/对偶滥用等；同时强调单一线索不能证明作者身份。

## 2. 对 InkCube 现状的映射

v0.1.59 已落地人味写作指南、N-25/N-37/N-38、人味体检 1.0 与 P4/P5 体检块；v0.1.63 已补齐规则包断言与预算/写锁。对比本次调研，仍有四个可落地缺口：

| 调研结论 | v0.1.63 现状 | v0.1.64 落地 |
| --- | --- | --- |
| 去味应做**逐字精确编辑**，而不是整章重写 | P5 只有整章建议修订，缺少“只改表达层”的可见修改对 | 新增 humanizer 角色 + `suggestHumanPolish` / `applyHumanPolish`；稿件台「去 AI 味」逐条勾选，CLI `inkcube polish`，JSON 逐字修改对 |
| **preservation-first**：不得编造原文没有的道具/经历/数据 | 修订边界有“不新增事件”，但人味指南与体检提醒未覆盖“为显得人味而编造细节” | 写入 humanizer 规程、执笔/评审人味指南、P5 修订边界、N-37/N-38 口径与体检格式提醒 |
| 2026 新一代 AI 味：弱化副词、电报体短句、三连排比、假悬念预告 | 体检覆盖翻译腔、套话、大词、句长 CV、对白毛边等；缺少弱化副词密度、上帝视角预告、三连排比、短句/段落均匀度 | 人味体检 2.0 增加 `weak-modifier` / `omniscient` / `parallel` 命中与短句占比/连续短句/段长 CV/单句成段比例；全部保持“只作参考，不是门控” |
| **短句是工具不是默认**，删除测试与三层顺序 | 指南强调长短句交替，但没有防止“去味去成电报体” | 执笔/评审/humanizer 规程增加“常态逗号长句、短句留关键重拍”、删除测试、故事→用笔→表达三层顺序、风格声口优先 |

## 3. 明确不采纳的方案

- **不新增 AI 检测分数或门控**：调研一致指出词表/检测器会过时且误伤正常修辞；InkCube 仍由 P4 结合引文判断，人味体检只作提示。
- **不做整章自动“去味重写”**：会改变剧情事实与人物声口，且无法逐条审计；改为逐字 search/replace + 逐条接受/拒绝 + revision 落盘。
- **不强制删除比喻、破折号、短句、口语、方言**：保留风格包与人物声口优先；单个特征不构成证据。
- **不引入外部改写服务或新依赖**：复用现有 OpenCode/OpenAI/Anthropic Provider 与结构化修复链路，保持离线可用与本地优先。

## 4. 参考来源

- 36氪《消除“罪证”：给写作去除“AI味”的不完全手册（2026版）》：<https://m.36kr.com/p/3824601267196037>
- ZenStory《去AI味怎么改：AI小说三遍改稿，删到该停》：<https://zenstory.ai/zh/oh-story/revise-ai-prose>
- `novel-writer` 开源去 AI 味写作约束：<https://github.com/dyf1234567/novel-writer/blob/main/references/anti-ai-writing.md>
- 马良写作《从“AI味”到“人味”》：<https://maliangwriter.com/blog/reduce-ai-detection-web-novel-guide>
- 马良写作《AI 写网文的模板味怎么改》：<https://maliangwriter.com/blog/ai-web-novel-template-voice-fix/>
- AI 灵笔《让作品更有“人味”：去 AI 味的原理与实践》：<https://ailingbi.com/tutorials/humanize-writing>
- 郭曜郎《去 AI 味的方法：两条改稿线，五类提示交给程式》：<https://paulkuo.tw/zh-cn/articles/de-ai-method/>
- `webnovel-handbook` AI 写作指导：<https://github.com/miserylee/webnovel-handbook/blob/main/docs/core-writing/06-ai-writing-guidelines.md>
- WriteHuman《How to Prompt LLMs for Voice That Feels Human》：<https://writehuman.ai/blog/how-to-prompt-llms-for-human-voice>
- KudoNovel Research《The AI Slop Index》（2026-10）：<https://kudonovel.com/research/ai-slop-index>
- Wikipedia《Signs of AI writing》：<https://en.wikipedia.org/wiki/Wikipedia:Signs_of_AI_writing>

## 5. 验收口径

1. 人味体检新指标可在单测中稳定复现，对话内弱化副词/对比句按原有原则豁免。
2. 定点精修只接受唯一可定位、不重叠、不改标题、不新增标题的修改；失效条目进入 rejected，不写正文。
3. 真实模型探针验证“修改前→修改后”核心人味指标改善、人物/物件/地点/编号事实仍在、草稿与 revision 一致。
4. 不改变现行 67 条机检码、15 门控、15 维 150 分与规则包 `1.1.1` 的判定结果。
