import { createI18n } from 'vue-i18n'

export const messages = {
  'zh-CN': {
    app: {
      name: '墨方',
      tagline: '模型负责写，引擎负责裁决',
      command: '命令面板',
      nightRun: '夜航',
      cost: '成本',
      settings: '设置',
    },
    nav: {
      shelf: '书架',
      command: '指挥台',
      manuscript: '稿件台',
      outline: '章卡表',
      world: '设定集',
      quality: '质量台',
      trace: '轨迹台',
      plugins: '插件台',
      settings: '设置',
    },
    common: {
      next: '下一步',
      open: '打开',
      create: '新建项目',
      import: '导入稿件',
      sample: '示例项目',
      archived: '已归档',
      chapters: '章',
      score: '均分',
      words: '字数',
      budget: '预算',
      noData: '暂无数据',
    },
  },
  'en-US': {
    app: {
      name: 'InkCube',
      tagline: 'The model writes; the engine decides',
      command: 'Command',
      nightRun: 'Night run',
      cost: 'Cost',
      settings: 'Settings',
    },
    nav: {
      shelf: 'Shelf',
      command: 'Command',
      manuscript: 'Manuscript',
      outline: 'Outline',
      world: 'Worldbook',
      quality: 'Quality',
      trace: 'Trace',
      plugins: 'Plugins',
      settings: 'Settings',
    },
    common: {
      next: 'Next step',
      open: 'Open',
      create: 'New project',
      import: 'Import',
      sample: 'Sample project',
      archived: 'Archived',
      chapters: 'chapters',
      score: 'Average score',
      words: 'Words',
      budget: 'Budget',
      noData: 'No data',
    },
  },
} as const

export const i18n = createI18n({
  legacy: false,
  locale: 'zh-CN',
  fallbackLocale: 'en-US',
  messages,
})
