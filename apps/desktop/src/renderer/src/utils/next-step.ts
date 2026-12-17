export interface NextStepSuggestion {
  title: string
  description: string
  actionLabel: string
  to: string
}

export interface NextStepInput {
  projectId: string
  chapter: number
  stage: string
  totalChapters: number
}

/**
 * 底部“下一步”卡片的唯一推断逻辑。
 *
 * 它只负责导航建议，不直接执行写操作；因此按钮文案必须诚实地说“打开/去”，
 * 不能写成“提交”却只做路由跳转。归档后的下一步必须是下一章，而不是质量台。
 */
export function buildNextStep(input: NextStepInput): NextStepSuggestion {
  const { projectId, stage } = input
  if (!projectId) {
    return {
      title: '先创建一本书',
      description: '5 步开书向导会创建项目目录、SQLite 索引，并可选生成蓝图与章卡。',
      actionLabel: '打开开书向导',
      to: '/onboarding',
    }
  }

  const total = Math.max(1, Math.round(input.totalChapters || 1))
  const chapter = Math.max(1, Math.min(total, Math.round(input.chapter || 1)))
  const manuscript = (chapterNo: number): string => `/p/${projectId}/manuscript/${chapterNo}`
  const command = `/p/${projectId}/command`

  switch (stage) {
    case 'idle':
      return {
        title: '开始 P0 立项检查',
        description: '检查预算、规则包与目录可写；失败在花费 token 之前发生。',
        actionLabel: '打开指挥台',
        to: command,
      }
    case 'P0':
      return {
        title: '提交 P0 门控',
        description: '在指挥台单章流水线提交立项完备性检查，通过后进入 P1。',
        actionLabel: '打开指挥台',
        to: command,
      }
    case 'P1':
      return {
        title: `生成第 ${chapter} 章世界规则`,
        description: '从账本切片生成本章硬规则、地点与禁止项。',
        actionLabel: '打开指挥台',
        to: command,
      }
    case 'P2':
      return {
        title: '确认章卡节拍',
        description: '章卡必须 5–8 拍，每拍含 goal / obstacle / turn。',
        actionLabel: '打开章卡表',
        to: `/p/${projectId}/outline`,
      }
    case 'P3':
      return {
        title: `写第 ${chapter} 章初稿`,
        description: '可手动编辑，或由执笔智能体按章卡生成后自动过门控。',
        actionLabel: '打开稿件台',
        to: manuscript(chapter),
      }
    case 'P4':
      return {
        title: `评审第 ${chapter} 章`,
        description: '15 维评分 + 3 段阅读证明；机检覆盖模型自评。',
        actionLabel: '去评审',
        to: manuscript(chapter),
      }
    case 'P5':
      return {
        title: '处理修订建议并重新评审 P4',
        description:
          '逐段接受或拒绝修订；正文变化后必须先重新评审 P4，通过后再进入 P6 一致性校验与 P7 账本同步。',
        actionLabel: '打开修订',
        to: manuscript(chapter),
      }
    case 'P6':
      return {
        title: `一致性校验第 ${chapter} 章`,
        description: '67 条机检 + 5 项语义检查，阻断清零后才能同步账本。',
        actionLabel: '去校验',
        to: manuscript(chapter),
      }
    case 'P7':
      return {
        title: '同步八类账本',
        description: '实体、伏笔、时间线、势力、能力、物品、称谓、禁忌。',
        actionLabel: '同步账本',
        to: manuscript(chapter),
      }
    case 'P8':
      return {
        title: '终审并生成摘要卡',
        description: 'P8 定稿 10 字段摘要卡与 handoff，P9 只落盘。',
        actionLabel: '去定稿',
        to: manuscript(chapter),
      }
    case 'P9':
      return {
        title: `归档第 ${chapter} 章`,
        description: '七步事务提交；G-C 抽查通过后才能继续下一章。',
        actionLabel: '去归档',
        to: manuscript(chapter),
      }
    case 'done':
      if (chapter < total) {
        const next = chapter + 1
        return {
          title: `继续写第 ${next} 章`,
          description: `第 ${chapter} 章已归档；打开下一章继续，或回指挥台看全书进度。`,
          actionLabel: `打开第 ${next} 章`,
          to: manuscript(next),
        }
      }
      return {
        title: `全书 ${total} 章已归档`,
        description: '可以到质量台复核趋势与异常章，或导出投稿包。',
        actionLabel: '打开质量台',
        to: `/p/${projectId}/quality`,
      }
    default:
      return {
        title: '打开指挥台',
        description: '查看阶段轨、门控灯带与下一步。',
        actionLabel: '打开指挥台',
        to: command,
      }
  }
}
