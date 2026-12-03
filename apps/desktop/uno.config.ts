import { defineConfig, presetUno } from 'unocss'

export default defineConfig({
  presets: [presetUno()],
  theme: {
    colors: {
      ink: {
        bg0: 'var(--ink-bg-0)',
        bg1: 'var(--ink-bg-1)',
        bg2: 'var(--ink-bg-2)',
        line: 'var(--ink-line)',
        text1: 'var(--ink-text-1)',
        text2: 'var(--ink-text-2)',
        text3: 'var(--ink-text-3)',
        accent: 'var(--ink-accent)',
        accent2: 'var(--ink-accent-2)',
        ok: 'var(--ink-ok)',
        warn: 'var(--ink-warn)',
        danger: 'var(--ink-danger)',
      },
    },
  },
  shortcuts: {
    'ink-panel': 'bg-[var(--ink-bg-1)] border border-[var(--ink-line)] rounded-[10px]',
    'ink-muted': 'text-[var(--ink-text-2)]',
    'ink-chip':
      'inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-[var(--ink-line)] text-xs text-[var(--ink-text-2)]',
  },
})
