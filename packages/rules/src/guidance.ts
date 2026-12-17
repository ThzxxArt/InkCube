/**
 * 规则包的“人类可执行说明”层。
 *
 * `RULE_CODES` 只负责机检身份（code / group / severity），这里补齐：
 * - 写作角色需要遵守的详细要求；
 * - 评审角色需要理解的判定口径；
 * - 连续性、账本、摘要角色需要消费的稳定规则。
 *
 * 这些文本进入 system prompt，而不是 user prompt。user prompt 只放
 * 本章章卡、前文、账本等可变数据。
 */

export interface RuleGuidance {
  /** 写作/评审时必须遵守的具体要求，不是标题复述。 */
  requirement: string
  /** 机检如何判定，或评审需要什么证据。 */
  check: string
}

export const RULE_GUIDANCE: Record<string, RuleGuidance> = {
  'R-F-01': {
    requirement:
      '正文不得出现 Markdown 标记：**、__、列表符号、引用 >、代码围栏/反引号、链接/图片、表格、HTML、***/---/___ 分割线；章节标题只允许一行「# 第N章 标题」。',
    check: '扫描正文中的 Markdown 语法残留；标题行单独放行，正文内出现即命中。',
  },
  'R-F-02': {
    requirement: '正文不得出现 HTML 标签或 HTML 实体；所有结构用自然段与「……」转场表达。',
    check: '正则检测 <tag>、</tag>、&entity; 等 HTML 片段。',
  },
  'R-F-03': {
    requirement: '全文引号风格必须统一：中文对话使用弯引号“”，不得与直引号 " 混用。',
    check: '同时出现直引号与中文弯引号时命中。',
  },
  'R-F-04': {
    requirement: '中文语境使用全角标点：，。？！：；；不得在汉字之间使用半角 , . ? ! : ;。',
    check: '检测“汉字+半角标点+汉字”的组合。',
  },
  'R-F-05': {
    requirement: '省略号只能写「……」，破折号只能写「——」；不得出现 ...、-- 或单个 —。',
    check: '正则检测连续点号、双连字符与未成对的破折号。',
  },
  'R-F-06': {
    requirement: '每个自然段顶格书写，段首不得有空格或制表符。',
    check: '检测每一行行首的空格或制表符；标题行与空行除外。',
  },
  'R-F-07': {
    requirement: '段落之间最多空一行；不得出现连续两行以上的空行。',
    check: '检测 \\n{3,}。',
  },
  'R-F-08': {
    requirement: '第一行必须是「# 第N章 标题」；正文中不得再出现其他 # 标题。',
    check: '校验首行标题模式，并统计正文标题数量。',
  },
  'R-F-09': {
    requirement: '不得出现重复标点：！！、。。、，，、？？、；；。',
    check: '正则检测连续重复的中文标点。',
  },
  'R-F-10': {
    requirement: '圆括号、方括号、书名号必须成对，且同一段落内不得中英括号混用。',
    check: '栈匹配括号并检测中英括号混用。',
  },
  'R-F-11': {
    requirement:
      '数字与单位保持一致：使用阿拉伯数字或中文数字均可，但同一量词不得全角/半角混排，数字与单位不得断行。',
    check: '检测全角数字、数字与单位间异常空格或换行。',
  },
  'R-F-12': {
    requirement: '正文不得包含零宽字符、BOM 或其他不可见控制符。',
    check: '检测 U+200B..U+200F、U+FEFF 等码点。',
  },
  'R-L-01': {
    requirement:
      '不得出现 AI 自述或元话语：「作为 AI」「以下是」「希望对你有所帮助」「我将为你」等；正文必须直接进入故事。',
    check: '词表命中即 blocking。',
  },
  'R-L-02': {
    requirement: '章末不得使用总结式收尾：「总而言之」「综上所述」「总的来说」等。',
    check: '检测正文最后 200 字内的总结词。',
  },
  'R-L-03': {
    requirement: '不得使用「首先……其次……最后」这类三段式套话组织小说段落。',
    check: '模式检测连接词序列。',
  },
  'R-L-04': {
    requirement: '一句中不得堆叠三个以上「的/地」修饰；用动作和细节代替形容词堆砌。',
    check: '依存启发式统计单句修饰语数量。',
  },
  'R-L-05': {
    requirement:
      '控制空泛副词：「非常/十分/极其/十分地/特别/格外」中，任一副词不得超过 3 次/千字；能删就删，能换成动作就换成动作。',
    check: '逐个空泛副词按正文每千字统计，任一超过 3 次/千字即命中。',
  },
  'R-L-06': {
    requirement: '不得出现同义反复：「亲自一个人」「第一次初次」等。',
    check: '用同义反复词对表匹配「亲自一个人」「第一次初次」等组合。',
  },
  'R-L-07': {
    requirement: '控制陈词滥调：「心中一紧」「瞳孔一缩」等同类表达全章不超过 2 次。',
    check: '按章统计「心中一紧」「瞳孔一缩」等陈词滥调出现次数。',
  },
  'R-L-08': {
    requirement: '连续 5 句不得使用同一主语或同一句式起头；通过动作、景物、对话交替变化句首。',
    check: '句首 n-gram 统计。',
  },
  'R-L-09': {
    requirement: '单段不超过 260 字；长段应拆成有呼吸感的自然段。',
    check: '按自然段统计字数，单段超过 260 字即命中。',
  },
  'R-L-10': {
    requirement: '不得连续 6 段都少于 10 字，避免用短句刷屏代替叙事。',
    check: '统计连续少于 10 字的短段数量，连续 6 段即命中。',
  },
  'R-L-11': {
    requirement: '同一场景内不得无过渡切换视角人物；POV 变化必须有明确转场或章节分隔。',
    check: '人称/焦点词 + SEM-01 复核。',
  },
  'R-L-12': {
    requirement: '不得生造词或使用常见错别字；专有名词必须与账本登记一致。',
    check: '词表与常见混淆对检测。',
  },
  'R-L-13': {
    requirement:
      '避免翻译腔与公文腔：不写「使得」「对于……来说」「进行了一个……的动作」「与此同时」「当……的时候」「在……的过程中」「被……所……」；按中文口语语序写，能直接说动作就不绕从句。翻译腔不是单词表，而是“主语完整、连接词齐全、从句套从句”的书面翻译感。',
    check:
      '人味体检按结构模式检测翻译腔；单处即命中 advisory。单个「对于」不等于翻译腔，必须与「来说」组成完整结构；评审需结合上下文确认，不得只凭一个词判偏离。',
  },
  'R-L-14': {
    requirement:
      '控制冗余连接词：「然后/接着/于是」中，任一词不超过 5 次/千字；能用动作顺序直接衔接就不用连接词。',
    check: '逐个连接词按正文每千字统计，任一词超过 5 次/千字即命中。',
  },
  'R-P-01': {
    requirement:
      '章末最后一段必须形成钩子：悬念、反转、新目标或未完成动作；不得以总结、抒情或日常收尾。',
    check: 'hybrid：检查末段是否包含钩子词/转折，并由评审确认力度。',
  },
  'R-P-02': {
    requirement:
      '不强制场景数量。只有发生真实场景切换时才用单独一行「……」分隔；单场景章节不需要任何分隔符，同一场景内不得用分隔符切碎叙事。',
    check: '仅在真实转场处校验分隔符格式；不再统计场景数下限。',
  },
  'R-P-03': {
    requirement: '本章必须推进主线：主角完成一个具体动作，使状态发生不可逆变化。',
    check: '主线事件表匹配 + 评审确认。',
  },
  'R-P-04': {
    requirement: '本章必须存在明确阻力：对手、规则、环境或自身缺陷阻止目标轻易达成。',
    check: '冲突动词表 + 评审复核。',
  },
  'R-P-05': {
    requirement:
      '正文必须覆盖章卡至少 80% 的节拍；每个 beat.goal 的前 4–6 字要能在对应场景中找到。',
    check: '章卡节拍覆盖率统计。',
  },
  'R-P-06': {
    requirement: '不得用单段超过 300 字的设定说明倾倒信息；设定必须通过动作、对话或冲突带出。',
    check: '段落长度 + 对话/动作密度。',
  },
  'R-P-07': {
    requirement: '不得用「恰好/正好/突然出现」等巧合直接解决主要矛盾。',
    check: '词表 + 评审确认。',
  },
  'R-P-08': {
    requirement: '主角在本章必须有明确欲望或目标句，不能只被动反应。',
    check: '目标句式表 + 评审确认。',
  },
  'R-P-09': {
    requirement: '不得重复近 5 章的核心桥段、场景结构或反转方式。',
    check: '与近 5 章文本相似度 / SimHash。',
  },
  'R-P-10': {
    requirement: '情绪曲线必须有起伏：至少一次紧张升级与一次释放/转折，不得全程平铺。',
    check: '情绪词典逐段打分并计算方差。',
  },
  'R-P-11': {
    requirement: '章卡 POV 人物必须在正文中实际出场，且戏份不少于全章 30%。',
    check: '统计章卡 POV 人物在正文中的出场句数与戏份占比。',
  },
  'R-P-12': {
    requirement:
      '已埋下/推进中的伏笔应按绝对计划回收章（plannedPayoff，缺省为埋设章 + 30 章）回收；已逾期未回收的必须在本章或下一章安排回收、实质推进或明确放弃，不能无交代遗忘。',
    check: '账本伏笔状态与章节窗口统计（planted/advanced 且到期章 < 当前章）。',
  },
  'R-C-01': {
    requirement: '人物姓名、别称必须与账本一致；使用新别称前先在账本登记。',
    check: '把正文人物称呼与账本姓名/别名表逐项比对。',
  },
  'R-C-02': {
    requirement: '已死亡、重伤或失能的人物不得无交代地常态行动；恢复必须有正文事件支撑。',
    check:
      '账本 status + 名字后接主动作（说/走/推/看等）；遗体、遗物、追忆与死因叙述不单独判冲突，交由 SEM-01/03 复核。',
  },
  'R-C-03': {
    requirement:
      '账本锁定字段零漂移：外貌、年龄、身份、疤痕、口头禅等必须逐字一致，不得改写、换侧或升级。',
    check: 'locked_json 与正文逐字比对。',
  },
  'R-C-04': {
    requirement: '人物只能使用已登记且未超等级的能力；获得新能力必须有正文事件与代价。',
    check: '能力表 + 等级比对。',
  },
  'R-C-05': {
    requirement: '同一人物不得在同一时刻出现在两个地点；跨地点必须写清时间与移动过程。',
    check: '人物 × 地点 × 时间三元组。',
  },
  'R-C-06': {
    requirement: '时间线顺序、时长、昼夜必须自洽；倒叙/插叙要有明确标记。',
    check: '时间线账本与正文时间词比对。',
  },
  'R-C-07': {
    requirement: '已损毁、已交出或已丢失的物品不得无交代地再次可用；状态变化必须写进正文。',
    check: '按物品账本状态比对，已损毁/已交出再次可用即命中。',
  },
  'R-C-08': {
    requirement: '势力关系从敌对转盟友（或反向）必须有过渡事件，不得无理由翻转。',
    check: '关系表 + SEM-04 复核。',
  },
  'R-C-09': {
    requirement: '称谓必须符合人物关系、场合与亲疏层级；同一关系不得随意换称呼。',
    check: '按称谓账本比对人物关系、场合与称呼是否匹配。',
  },
  'R-C-10': {
    requirement:
      '不得违背世界硬规则：规则允许的必须做到，规则禁止的绝不能出现；规则冲突时以账本登记为准。',
    check: '规则条目 + 关键词共现 + SEM-05 复核。',
  },
  'R-C-11': {
    requirement:
      '不得引用未登记的核心实体；需要新人物/地点/势力时，只能作为边缘细节，不能改变主线状态。',
    check: '用账本实体词表与正文专名求差集，未登记核心实体即命中。',
  },
  'R-C-12': {
    requirement: '距离、人数、金额、年龄等数值必须前后一致；换算要写清依据。',
    check: '数值抽取 + 前后比对。',
  },
  'R-X-01': {
    requirement: '不得出现平台禁词；按当前平台词表规避，必要时用情节代替直述。',
    check: '按当前平台禁词表逐词匹配正文。',
  },
  'R-X-02': {
    requirement:
      '不得出现超出平台分级要求的政治、色情、暴力、自伤等敏感内容。悬疑/刑侦中作为背景事实的“自杀事件/案件/通报/调查/报道”可以提及，但不得写具体自伤方法、教程、鼓励或可模仿细节。',
    check:
      '按平台分级规则检测政治/色情/暴力/自伤等敏感内容；自伤词只在出现方法、教程、鼓励或具体细节时阻断，事件/案件/通报/调查/报道等背景提及放行。',
  },
  'R-X-03': {
    requirement: '不得使用真实品牌、真实名人或超过 8 字的歌词；需要时使用虚构替身。',
    check: '品牌/名人/歌词词表与长度检测。',
  },
  'R-X-04': {
    requirement: '正文不得出现广告、联系方式、QQ/微信、网址或二维码。',
    check: '正则检测联系方式与广告词。',
  },
  'R-X-05': {
    requirement: '涉及真实地名时必须按地区配置脱敏，不得关联真实敏感事件。',
    check: '按地区配置的真实地名敏感词表匹配。',
  },
  'R-X-06': {
    requirement: '未成年角色不得出现性描写或过度暴力描写；相关情节必须克制并符合平台分级。',
    check: '未成年角色识别 + 敏感内容分级。',
  },
  'R-X-07': {
    requirement:
      '不得以医疗/法律建议口吻写「服用 X 可治愈」等可执行指令；只能作为角色台词且明确虚构。',
    check: '模式表 + 语境检测。',
  },
  'R-X-08': {
    requirement: '投稿包必须包含版权声明与 AI 辅助标识；正文本身不得写免责声明或创作说明。',
    check: '检查投稿包元数据中的版权声明与 AI 辅助标识。',
  },
  'R-X-09': {
    requirement: '正文不得出现外部链接、网址、二维码或扫码引导，一切信息用故事内动作表达。',
    check: '正则检测 http(s)、www. 与二维码描述。',
  },
  'R-S-01': {
    requirement:
      '句法节奏必须匹配风格包的定性说明与参考区间；短句与长句交替，关键动作处用短句，不得通篇等长。',
    check: 'P4 评审结合正文与平均句长实测值判断；实测值只作参考，不单独构成偏离结论。',
  },
  'R-S-02': {
    requirement:
      '对话必须承担信息、试探或关系变化，并与叙述交替推进；对白密度应符合风格包的对话说明。',
    check: 'P4 评审结合正文与对话占比实测值判断；不得只凭比例高低判偏离。',
  },
  'R-S-03': {
    requirement: '成语/四字格密度应符合风格包气质；用词自然准确，不得为了文采堆砌。',
    check: 'P4 评审结合正文与四字格密度实测值判断；不把普通四字短语当偏离。',
  },
  'R-S-04': {
    requirement:
      '比喻、拟人、通感必须服务场景、人物与节奏，不服务炫技；意象应来自风格包指定的经验领域。',
    check: 'P4 评审结合正文与修辞密度实测值判断；必须引用具体比喻句说明问题。',
  },
  'R-S-05': {
    requirement:
      '感官通道应符合风格包的感官侧重；不得通篇只有视觉，关键场景要有听觉、触觉、嗅觉或动作反馈。',
    check: 'P4 评审结合风格包感官说明与正文判断；不按词表机械计数。',
  },
  'R-S-06': {
    requirement: '用词雅俗层级必须匹配风格包；不得同一场景内文白夹杂、突然口语化或现代网络化。',
    check: 'P4 评审结合风格包叙述声音与正文语域判断；必须引用具体句子。',
  },
  'R-S-07': {
    requirement: '标点与短句节奏必须匹配风格包；短句连用率不得过高或过低，关键处要有停顿感。',
    check: 'P4 评审结合正文与短句率实测值判断；不因单一比例判偏离。',
  },
  'R-S-08': {
    requirement:
      '段落呼吸必须匹配风格包；不得连续超长段或碎片段，段落应按动作、视线或对话自然切开。',
    check: 'P4 评审结合正文与段长中位实测值判断；不因单一数字判偏离。',
  },
}

export interface DimensionGuidance {
  /** 这一维到底在评什么。 */
  description: string
  /** 达到满分需要的可核验证据。 */
  fullScore: string
  /** 常见扣分点。 */
  deductions: string
}

export const DIMENSION_GUIDANCE: Record<string, DimensionGuidance> = {
  'R-W-01': {
    description: '前 300 字是否建立“必须读下去”的理由：具体异常、动作、问题或代价。',
    fullScore: '开篇有可引用的具体动作/异常/问题，并在前 300 字内形成悬念或压力。',
    deductions: '背景说明开场、天气/景物铺陈、没有人物动作或问题。',
  },
  'R-W-02': {
    description: '冲突与张力：对抗强度、阻力是否具体、主角是否付出代价。',
    fullScore: '对手/规则/环境形成明确阻力，主角的选择带来可见代价。',
    deductions: '冲突靠旁白说明、阻力可轻易绕过、没有代价。',
  },
  'R-W-03': {
    description: '情节推进：本章是否改变状态，而不是原地打转。',
    fullScore: '主角完成一个不可逆动作，获得/失去关键信息、物品、关系或位置。',
    deductions: '只有情绪变化、重复已知信息、章末状态与章首相同。',
  },
  'R-W-04': {
    description:
      '人物塑造：行为与动机是否可信、是否有辨识度；人物是否像活着的人，而不是作者提线木偶。',
    fullScore:
      '关键选择符合人物欲望与缺陷，且有只属于该人物的动作/语言细节；人物有身体、生活压力和小毛病，失败也符合其逻辑。',
    deductions:
      '人物只做剧情工具、动机靠解释、性格前后漂移；所有角色共用一张嘴；人物为了主题表演，没有具体生活痕迹。',
  },
  'R-W-05': {
    description:
      '对话与场景：对话是否承载信息/冲突，场景是否可感；对白是否有真人说话的停顿、回避和答非所问。',
    fullScore:
      '对话有潜台词或攻防，场景有空间/感官锚点，能推动情节；对白有生活毛边，人物会改口、抢话、没说完。',
    deductions:
      '对话解释设定、场景只有标签、人物在真空里说话；每句对白都完整、礼貌、有洞见，像会议纪要。',
  },
  'R-W-06': {
    description:
      '情绪与节奏：情绪曲线是否有起伏，节奏是否张弛有度；情绪是否从行为/物件漏出，而不是作者替人物总结。',
    fullScore:
      '至少一次紧张升级与一次释放/转折，段落长短与场景节奏匹配；关键情绪有可引用的动作或物件支撑。',
    deductions:
      '全程平铺、情绪靠形容词、节奏与场景强度无关；大段抒情不推进，作者抢在人物前面表演。',
  },
  'R-W-07': {
    description: '爽感与代入：目标读者是否能获得即时满足或强代入。',
    fullScore: '主角做出读者期待的选择，或获得关键优势/信息，且代价合理。',
    deductions: '憋屈无释放、主角被动、爽点靠巧合或降智。',
  },
  'R-W-08': {
    description: '信息密度：每百字承载的实体与事件量是否在题材目标区间。',
    fullScore: '机检密度落在目标区间，专名与事件服务叙事，不堆砌。',
    deductions: '信息倾倒或信息稀薄；为凑密度堆专名。',
  },
  'R-W-09': {
    description: '章末钩子：末段是否形成继续阅读的明确理由。',
    fullScore: '末段有具体悬念、反转、新目标或未完成动作，且与本章因果相连。',
    deductions: '总结收尾、抒情收尾、钩子与本章无关、钩子太抽象。',
  },
  'R-W-10': {
    description:
      '语言流畅度与去 AI 味：句长、重复、标点是否达到可发布水平；文本是否像具体的人写的，而不是统计平均出来的平滑稿。',
    fullScore:
      '句长在风格区间、2-gram 重复低、标点规范；有详略、有生活毛边、对话有停顿与回避，不是每句都完整正确、每段都总结升华。',
    deductions:
      '翻译腔、重复句式、标点错误、词语堆叠；每段金句、比喻通胀、过度解释、全员同嘴、只有情绪没有身体。',
  },
  'R-W-11': {
    description: '留存预测：读者是否会在本章中途弃书，包括因 AI 味、文青病或人物出戏而弃书。',
    fullScore:
      '每个场景都有推进或悬念，读者没有可跳过的段落；文本像人写的，人物像活着的人，而不是作者提线木偶。',
    deductions:
      '前 300 字无事件、中段解释过多、章末无期待；大段无功能抒情、作者抢戏、人物说话像散文、生活细节全是摆设。',
  },
  'R-W-12': {
    description: '差异化卖点：与同类题材相比是否有可记忆的独特设定/结构/人物。',
    fullScore: '至少一个只属于本书的设定、意象或结构选择，并在本章实际发挥作用。',
    deductions: '通用套路、可替换成任何同题材作品、卖点只存在于设定表。',
  },
  'R-W-13': {
    description: '格式合规：R-F 组是否干净，是否存在 Markdown、标点、标题或空行问题。',
    fullScore: '无 R-F blocker，advisory 也在容忍范围内。',
    deductions: 'Markdown 残留、标点错误、标题不合规、空行异常。',
  },
  'R-W-14': {
    description: '字数与结构：字数、段落数、单段长度是否在项目目标内；不强制场景数量。',
    fullScore: '字数在区间内、段落数 12–80、单段不超 260 字；真实转场才用单独一行「……」。',
    deductions: '字数越界、段落过少/过多、长段；单场景章节不扣分。',
  },
  'R-W-15': {
    description: '设定连续性：R-C 组与 SEM 五项是否干净，跨章事实是否与前文一致。',
    fullScore: '锁定字段零漂移、人物/地点/时间/物品/关系/规则均自洽。',
    deductions: '任何 R-C blocker 或 SEM 失败；跨章事实与前文冲突。',
  },
}

export interface SemanticGuidance {
  id: string
  title: string
  requirement: string
  evidence: string
}

/** 规则书 PG-06 固定的 5 项语义检查。 */
export const SEMANTIC_CHECKS: readonly SemanticGuidance[] = [
  {
    id: 'SEM-01',
    title: '人物行为与既定性格/动机',
    requirement: '人物行为必须符合账本中的性格、动机、身份与当前状态；变化要有本章事件支撑。',
    evidence: '引用当前章正文原句，并指出与账本哪条人物事实冲突。',
  },
  {
    id: 'SEM-02',
    title: '场景地理与空间关系',
    requirement: '同一场景内的方位、距离、出入口、视线与听觉关系必须自洽；跨场景移动要有过程。',
    evidence: '引用当前章正文原句，并指出与哪一处空间描述冲突。',
  },
  {
    id: 'SEM-03',
    title: '同一人物同一时刻两处',
    requirement: '同一人物不得在同一时刻出现在两个地点；分头行动、替身、回忆必须写清。',
    evidence: '引用当前章正文原句，并指出另一处地点/时间证据。',
  },
  {
    id: 'SEM-04',
    title: '情感/关系变化过渡',
    requirement: '人物情感、信任、敌对/盟友关系的变化必须有铺垫或事件触发，不得无过渡翻转。',
    evidence: '引用当前章正文原句，并指出缺少哪一步过渡。',
  },
  {
    id: 'SEM-05',
    title: '世界硬规则',
    requirement: '正文不得违背世界硬规则；规则允许的能力、限制与代价必须被遵守。',
    evidence: '引用当前章正文原句，并指出与哪条世界规则冲突。',
  },
] as const

/** 模型角色 + 机检引擎；每条规则至少有一个消费方。 */
export type RuleConsumer =
  | 'drafter'
  | 'reviewer'
  | 'continuity'
  | 'archivist'
  | 'outliner'
  | 'worldsmith'
  | 'showrunner'
  | 'engine'

export interface NarrativeRule {
  id: string
  title: string
  severity: 'blocking' | 'advisory'
  /** 写作/审查时必须执行的具体要求。 */
  requirement: string
  /** 如何验证，或评审需要什么证据。 */
  check: string
  /** 消费方；禁止出现没有消费方的规则。 */
  consumers: RuleConsumer[]
}

/**
 * 机检码之外的叙事规则层。
 *
 * 这些规则来自网文创作规范中“脚本检测不到、必须由模型逐字阅读/判断”的部分：
 * 开篇、角色知识边界、对话、无功能描写、水字数、钩子、伏笔碎嘴、首次描写锁定等。
 * 每条规则都必须声明 consumers，角色 system prompt 只装载自己消费的规则。
 */
export const NARRATIVE_RULES: readonly NarrativeRule[] = [
  {
    id: 'N-01',
    title: '开篇禁止纯环境锚定',
    severity: 'blocking',
    requirement:
      '前 300 字必须用动作、对话、悬念、反差、内心或感官之一开场；禁止用天气、街景、光线等纯环境描写开场，环境只能夹在人物动作里。',
    check: '评审逐字读前 300 字并标记开篇类型；纯环境锚定即 blocking。',
    consumers: ['drafter', 'reviewer', 'outliner'],
  },
  {
    id: 'N-02',
    title: '角色知识边界',
    severity: 'blocking',
    requirement:
      '角色只能知道其视角内可合法获取的信息：姓名需听到/看到/被介绍；不能读他人内心；不能知道未亲历事件；不能跨空间感知；不能预知未来；不能拥有超出身份、时代的知识。',
    check: '连续性审稿逐句检查角色知识来源；无法指出获知渠道即 blocking。',
    consumers: ['drafter', 'reviewer', 'continuity', 'worldsmith'],
  },
  {
    id: 'N-03',
    title: '禁止预叙与上帝视角裁判',
    severity: 'blocking',
    requirement:
      '禁止预叙和叙述者裁判：不得写“他不知道三天后……”“这注定……”“这将……”“他做了一个……选择”；叙述者不得评价角色行为或预言结果。',
    check: '评审/连续性检测预叙与裁判句式；命中即 blocking。',
    consumers: ['drafter', 'reviewer', 'continuity'],
  },
  {
    id: 'N-04',
    title: '禁止元叙述与读者调度',
    severity: 'blocking',
    requirement:
      '禁止“值得一提的是/众所周知/我们可以看到/读者记得/让我们把目光……”等说明文或导游式语言；叙述者不得跳出故事调度读者注意力。',
    check: '词表与模式检测；命中即 blocking。',
    consumers: ['drafter', 'reviewer'],
  },
  {
    id: 'N-05',
    title: '禁止结论先行',
    severity: 'advisory',
    requirement:
      '不得用“感到/知道/明白/意识到 + 因为/所以/于是”替读者解释情绪因果；必须用动作、细节、对话让读者自己判断。',
    check: '评审检测情绪因果句；连续出现 advisory，硬伤升级 blocking。',
    consumers: ['drafter', 'reviewer'],
  },
  {
    id: 'N-06',
    title: '展示而非讲述',
    severity: 'advisory',
    requirement:
      '不得直接写“他很愤怒/她很伤心”；用生理反应、动作、语言变化、环境互动外化情绪，让读者从证据得出结论。',
    check: '评审检查情绪标签句；没有外化证据即 advisory。',
    consumers: ['drafter', 'reviewer'],
  },
  {
    id: 'N-07',
    title: '对话声音差异化',
    severity: 'advisory',
    requirement:
      '每个角色的用词、句长、语气、口头禅、知识范围必须可区分；把对话混在一起应能认出说话人，不能所有人共用一张嘴。',
    check: '评审抽取 3 组对话做“去标签”辨识；无法区分即 advisory。',
    consumers: ['drafter', 'reviewer', 'outliner'],
  },
  {
    id: 'N-08',
    title: '对话目的冲突与潜台词',
    severity: 'advisory',
    requirement:
      '每个说话人必须有想要的东西、不能直说的原因、接近目标的策略；禁止两个人顺利交换信息的汇报式对话。',
    check: '评审检查对话双方目的/阻力/潜台词；纯说明即 advisory。',
    consumers: ['drafter', 'reviewer'],
  },
  {
    id: 'N-09',
    title: '对话标签克制',
    severity: 'advisory',
    requirement:
      '90% 对话用“说/道”，10% 用动作替代；禁止“冷哼一声/幽幽道/淡淡道”等文青标签；同一段语气词不超过 3 个。',
    check: '评审统计对话标签与语气词；超标即 advisory。',
    consumers: ['drafter', 'reviewer'],
  },
  {
    id: 'N-10',
    title: '无功能描写禁止',
    severity: 'blocking',
    requirement:
      '每段描写必须服务于推动剧情、塑造人物、传递必要信息、制造爽点之一；禁止动作流水账与连续超过 50 字的纯氛围渲染。',
    check: '评审逐段标注功能；无功能段即 blocking，纯氛围超限即 blocking。',
    consumers: ['drafter', 'reviewer'],
  },
  {
    id: 'N-11',
    title: '静态心理独白上限',
    severity: 'advisory',
    requirement:
      '静态心理独白连续不得超过 150–300 字（按场景类型）；心理描写必须导向决策、行动或新信息，不能只渲染情绪。',
    check: '评审统计连续心理段；超限即 advisory。',
    consumers: ['drafter', 'reviewer'],
  },
  {
    id: 'N-12',
    title: '禁止水字数与剧情停滞',
    severity: 'blocking',
    requirement:
      '连续超过 200–400 字不得没有剧情推进；每章至少 3 个剧情节点（目标受阻、信息变化、关系变化、状态变化）。',
    check: '评审标注剧情节点；少于 3 个或连续无推进即 blocking。',
    consumers: ['drafter', 'reviewer', 'outliner'],
  },
  {
    id: 'N-13',
    title: '插叙与回忆上限',
    severity: 'advisory',
    requirement:
      '单次插叙/回忆不超过 300–400 字，必须有明确回归标志；核心记忆可放宽 200 字，但不得连续堆叠。',
    check: '评审检测插叙长度与回归句；超限即 advisory。',
    consumers: ['drafter', 'reviewer'],
  },
  {
    id: 'N-14',
    title: '爽点密度与质量',
    severity: 'advisory',
    requirement:
      '爽文/升级流按每 500 字至少 1 个有效爽点（打脸/升级/扮猪吃虎/复仇/关键获得）；悬疑、现实、言情、日常等题材不强制爽点密度，用信息增量、关系变化、情绪转折或代价推进替代。任何题材都不得用降智或巧合制造爽点。',
    check:
      '评审按题材与 500 字窗口判断；爽文低密度 advisory，巧合爽点 blocking；非爽文不因“没有打脸”扣分。',
    consumers: ['drafter', 'reviewer', 'outliner'],
  },
  {
    id: 'N-15',
    title: '章尾钩子类型与密度',
    severity: 'blocking',
    requirement:
      '章尾必须有钩子，类型限定为悬念/转折/抉择/动作/情感；禁止睡觉、和平、总结、平淡对话收尾；每 3–5 章至少一个大钩子。',
    check: '评审读最后 300 字并分类；无钩子即 blocking。',
    consumers: ['drafter', 'reviewer', 'outliner'],
  },
  {
    id: 'N-16',
    title: '禁止伏笔碎嘴',
    severity: 'blocking',
    requirement:
      '同一伏笔/事件连续 ≥2 章提及但无信息增量即违规；禁止多个角色轮番复述同一信息、换说法重复同一线索。',
    check: '连续性/评审对照近 2 章摘要与正文；零增量即 blocking。',
    consumers: ['drafter', 'reviewer', 'continuity', 'archivist', 'outliner'],
  },
  {
    id: 'N-17',
    title: '禁止透支悬念',
    severity: 'blocking',
    requirement: '同一伏笔不得连续 ≥2 章作为章尾钩子；必须换钩子类型或推进伏笔状态，避免读者疲劳。',
    check: '评审对照近 2 章钩子；重复即 blocking。',
    consumers: ['drafter', 'reviewer', 'outliner'],
  },
  {
    id: 'N-18',
    title: '信息增量义务',
    severity: 'blocking',
    requirement:
      '角色不得询问/复述已经得到答案的问题；任何重提已有伏笔、物品、关系或真相，必须带来新线索、新角度、进度推进或与当前事件的新关联。',
    check: '连续性对照摘要/账本；无增量即 blocking。',
    consumers: ['drafter', 'reviewer', 'continuity', 'archivist'],
  },
  {
    id: 'N-19',
    title: '首次描写锁定',
    severity: 'blocking',
    requirement:
      '地点空间布局、角色外貌、关键物品细节在首次描写后永久锁定；后续引用必须对照原文，变化必须写清原因。',
    check: '连续性/账本对照首次描写；无原因漂移即 blocking。',
    consumers: ['drafter', 'reviewer', 'continuity', 'worldsmith', 'archivist'],
  },
  {
    id: 'N-20',
    title: '场景人口与位置自洽',
    severity: 'blocking',
    requirement:
      '不得前文“空无一人/只剩他一个”后文“每个人/所有人”；人物在 A 处时，其物品、数字、能力表现不得无解释出现在 B 处。',
    check: '连续性逐段核对人口断言与人物/物品位置；矛盾即 blocking。',
    consumers: ['drafter', 'reviewer', 'continuity'],
  },
  {
    id: 'N-21',
    title: '角色语言符合世界观规则',
    severity: 'blocking',
    requirement:
      '能感知/看到/知道的信息不能开口问别人；不能使用超出身份、时代、知识边界的概念；新能力/新认知必须反映到角色判断。',
    check: '连续性对照世界规则与角色状态；越界即 blocking。',
    consumers: ['drafter', 'reviewer', 'continuity', 'worldsmith'],
  },
  {
    id: 'N-22',
    title: '情感与关系渐进',
    severity: 'blocking',
    requirement:
      '陌生人→熟悉→好感→确认等每一步必须有事件触发；敌对↔盟友翻转必须有过渡，不得无理由翻转。',
    check: '连续性对照关系账本与本章事件；无过渡即 blocking。',
    consumers: ['drafter', 'reviewer', 'continuity', 'outliner'],
  },
  {
    id: 'N-23',
    title: '场景类型轮换',
    severity: 'advisory',
    requirement:
      '不得连续 3 章同一 scene_type；战斗/动作章不得连续 2 章；日常过渡章也必须推进主线、关系或伏笔。',
    check: '章卡/评审对照最近 5 章 scene_type；违规即 advisory。',
    consumers: ['outliner', 'drafter', 'reviewer'],
  },
  {
    id: 'N-24',
    title: '平台与题材适配',
    severity: 'advisory',
    requirement: '对话占比、爽点密度、句长、节奏必须匹配平台与题材；不得用一套文风写所有平台。',
    check: '评审对照平台预设与风格包指标；偏离即 advisory。',
    consumers: ['outliner', 'drafter', 'reviewer', 'showrunner'],
  },
  {
    id: 'N-25',
    title: '反文青病：作者不得抢在人物前面表演',
    severity: 'blocking',
    requirement:
      '文青病不是“写得美”，而是作者替人物表演感受：为赋新词强说愁，小事上升为命运/孤独/时代；每段都要金句和升华；情节停在氛围里不推进；把颓废、放纵、伤害包装成深情或自由；雨、雾、灯、烟、酒、旧唱片等意象不是人物经验，而是作者收藏；人物不好好说话，把含糊当深刻；只有情绪没有身体、钱、工作、饥饿、疲惫和尴尬。判断标准：这段抒情删掉后，剧情、人物、关系是否有损失？如果没有任何损失，就是作者自我感动。允许朴素、口语、方言、短句和未完成的动作；不要为了反文青把人物写成没有感情的木头。',
    check:
      '评审必须引用具体段落，说明作者在哪里抢戏、删掉后损失了什么；只说“太文艺/辞藻华丽”不算证据。连续无功能抒情、空泛大词密度异常、全员文艺腔可判 blocking；单句比喻、一个意象、一段留白不判。',
    consumers: ['drafter', 'reviewer', 'outliner'],
  },
  {
    id: 'N-26',
    title: '战斗与动作场景',
    severity: 'advisory',
    requirement:
      '战斗/动作场景必须写清动作链、空间位置、代价与结果；不得用旁白解释胜负，不得让角色无代价获胜。',
    check: '评审检查动作链与代价；缺失即 advisory。',
    consumers: ['drafter', 'reviewer', 'outliner'],
  },
  {
    id: 'N-27',
    title: '日常过渡章不得纯生活流',
    severity: 'blocking',
    requirement:
      '日常过渡章必须推进主线、关系或伏笔至少一项，并保留章尾钩子；禁止只写吃饭、走路、闲聊。',
    check: '评审检查推进项；无推进即 blocking。',
    consumers: ['drafter', 'reviewer', 'outliner'],
  },
  {
    id: 'N-28',
    title: '对话格式与标点',
    severity: 'blocking',
    requirement:
      '对话使用中文弯引号“”；说话人切换另起段；对话内不用分号堆叠；省略号/破折号按 R-F-05；禁止英文直引号与「」混用。',
    check: '机检 R-F-03/R-F-05 + 评审抽检；混用即 blocking。',
    consumers: ['drafter', 'reviewer'],
  },
  {
    id: 'N-29',
    title: '信息揭示时机',
    severity: 'blocking',
    requirement:
      '角色获得新能力/新认知后，必须立即反映到其对已知信息的判断；不得出现“该知道却没反应”或“不该知道却知道”。',
    check: '连续性对照上一章状态与本章反应；缺失即 blocking。',
    consumers: ['drafter', 'reviewer', 'continuity'],
  },
  {
    id: 'N-30',
    title: '叙述层破折号预算',
    severity: 'advisory',
    requirement:
      '叙述层破折号按场景类型预算：战斗 3、日常 4、情感 6、纯叙事 3，每满 3000 字可增加 1 次；对话内打断豁免另按 ×2 预算。',
    check: '评审按场景类型与字数统计叙述层破折号；超预算即 advisory。',
    consumers: ['drafter', 'reviewer'],
  },
  {
    id: 'N-31',
    title: '叙述层连续“了”字结尾',
    severity: 'advisory',
    requirement: '叙述层不得连续 3 句以上以“了”字结尾；引号内对话属于角色语言特征，可豁免。',
    check: '评审剥离对话后统计句尾“了”的连续数量；超限即 advisory。',
    consumers: ['drafter', 'reviewer'],
  },
  {
    id: 'N-32',
    title: '禁止“不是……而是……”叙述句式',
    severity: 'advisory',
    requirement: '叙述层不得使用“不是……而是……”解释人物或情节；对话内角色语言可豁免。',
    check: '评审检测叙述层该句式；连续出现即 advisory。',
    consumers: ['drafter', 'reviewer'],
  },
  {
    id: 'N-33',
    title: '开篇 POV 占比',
    severity: 'advisory',
    requirement:
      '开篇前 300 字必须主要落在章卡 POV 人物视角内（建议 ≥80%）；不得开场就切群像或全知视角。',
    check: '评审统计前 300 字 POV 句占比；明显偏离即 advisory。',
    consumers: ['drafter', 'reviewer', 'outliner'],
  },
  {
    id: 'N-34',
    title: '角色卡只记已知',
    severity: 'blocking',
    requirement:
      '角色卡与账本只能记录正文已经揭示的信息；不得预填未来弧光、未来身份、未出场关系或计划中的能力。',
    check: '连续性/归档对照正文首次出现章节；预填未来信息即 blocking。',
    consumers: ['archivist', 'continuity', 'worldsmith', 'showrunner'],
  },
  {
    id: 'N-35',
    title: '正文是唯一真相，数据随写随建',
    severity: 'blocking',
    requirement:
      '正文是唯一真实来源；角色、地点、关系、伏笔、时间线、能力只能从已写正文抽取，不得从大纲或计划反向预创建。',
    check: '归档/连续性对照正文与账本时间戳；数据先于正文出现即 blocking。',
    consumers: ['archivist', 'continuity', 'worldsmith', 'showrunner'],
  },
  {
    id: 'N-36',
    title: '伏笔状态机与回收',
    severity: 'blocking',
    requirement:
      '伏笔状态只能 planted→advanced→paid 或 abandoned（需理由），不得回退；逾期未回收的伏笔必须在摘要/交接中按 FS 编号点名提示。',
    check: '连续性/归档对照账本状态与章节窗口；回退或逾期未提示即 blocking。',
    consumers: ['archivist', 'continuity', 'outliner', 'reviewer'],
  },
  {
    id: 'N-37',
    title: '反 AI 腔：具体压过统计平均',
    severity: 'blocking',
    requirement:
      'AI 味不是某个禁用词，而是文本露出统计平均的痕迹：每句话都正确、完整、对称；每段都总结、都升华；每个动作都配一个与人物经验无关的比喻；所有角色共用一张嘴，说得完整、礼貌、有洞见；只有情绪没有身体、钱、时间、工作、饥饿、疲惫和尴尬；用“他明白/他知道/这意味着/不是……而是……”替读者下结论；用“使得/对于……来说/进行了一个……的动作/与此同时/当……的时候”堆出翻译腔；弱化副词（微微/淡淡/缓缓/轻轻）每千字超过 3 次；通篇 3–8 字短句/每段一句的电报体；三连排比/递进堆叠；用“殊不知/多年以后/他不知道的是”制造假悬念预告。判断标准：遮住人名，这段是否还能原样放进任何一本同题材小说？删掉比喻和形容词，故事是否还成立？短句是工具不是默认，常态叙述可用逗号承接动作；允许具体、朴素、不对称、有毛边；不要为了“去 AI 味”把正常比喻、短句、口语和方言一并删掉，也不得凭空添加原文没有的道具、经历或数据。',
    check:
      '评审必须引用具体段落，说明它如何让读者感到文本在套模板、人物不在场或作者在替读者总结；没有引文不判。AI 腔主要扣 R-W-04/05/06/11，严重时写 N-37 blocking；单个比喻、破折号、短句、口语、方言或有效排比不构成证据；不得建议编造新道具/经历来“像人”。',
    consumers: ['drafter', 'reviewer', 'outliner', 'showrunner'],
  },
  {
    id: 'N-38',
    title: '生活毛边与不完美',
    severity: 'advisory',
    requirement:
      '允许并鼓励生活毛边与不完美：人物可以有无关紧要的小动作、失败的选择、没说完的话、暂时解不开的误会；场景可以有与主线无关但具体的日常物件；对话可以有停顿、重复、改口、抢话、答非所问。但“不完美”不是错别字、病句、逻辑漏洞、断章、故意烂尾或随机注水；每处毛边必须服务人物、关系、情绪或节奏；不得为了显得“人味”而凭空添加原文没有的道具、经历、数据或新事件。生活化也不等于流水账：每场仍要有目标、阻力、变化，生活细节不能替代剧情推进。',
    check:
      '评审检查文本是否过于干净、对称、每段都有结论；同时检查“毛边”是否服务人物/情节。只有整章像模板、没有任何具体生活摩擦时才判 N-38；有具体细节但略琐碎，最多 advisory。',
    consumers: ['drafter', 'reviewer', 'outliner'],
  },
] as const

export const NARRATIVE_RULE_MAP: ReadonlyMap<string, NarrativeRule> = new Map(
  NARRATIVE_RULES.map((rule) => [rule.id, rule]),
)
