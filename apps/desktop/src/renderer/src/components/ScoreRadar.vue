<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import * as echarts from 'echarts'
import { useUiStore } from '@/stores/ui'

const props = defineProps<{
  values: Record<string, number>
  max: Record<string, number>
}>()

const ui = useUiStore()
const element = ref<HTMLDivElement | null>(null)
let chart: echarts.ECharts | undefined

function cssVar(name: string, fallback: string): string {
  if (typeof document === 'undefined') return fallback
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback
}

function render(): void {
  if (!chart) return
  const ids = Object.keys(props.values)
  const text2 = cssVar('--ink-text-2', ui.isDark ? '#A7A69F' : '#4D4B44')
  const line = cssVar('--ink-line', ui.isDark ? '#262B33' : '#D8D3C7')
  const accent = cssVar('--ink-accent', ui.isDark ? '#C8A15A' : '#8A5C22')
  chart.setOption({
    backgroundColor: 'transparent',
    tooltip: {},
    radar: {
      indicator: ids.map((id) => ({ name: id, max: props.max[id] ?? 100 })),
      radius: '62%',
      splitNumber: 4,
      axisName: { color: text2, fontSize: 11 },
      splitLine: { lineStyle: { color: line } },
      splitArea: {
        areaStyle: {
          color: ['transparent', ui.isDark ? 'rgba(255,255,255,0.02)' : 'rgba(0,0,0,0.02)'],
        },
      },
      axisLine: { lineStyle: { color: line } },
    },
    series: [
      {
        type: 'radar',
        data: [{ value: ids.map((id) => props.values[id] ?? 0) }],
        symbolSize: 4,
        lineStyle: { color: accent, width: 1.5 },
        itemStyle: { color: accent },
        areaStyle: { color: `${accent}2e` },
      },
    ],
  })
}

onMounted(() => {
  if (!element.value) return
  chart = echarts.init(element.value)
  render()
})

watch([() => props.values, () => ui.isDark], render, { deep: true })

onBeforeUnmount(() => {
  chart?.dispose()
})
</script>

<template>
  <div ref="element" class="score-radar" role="img" aria-label="15 维质量雷达图" />
</template>
