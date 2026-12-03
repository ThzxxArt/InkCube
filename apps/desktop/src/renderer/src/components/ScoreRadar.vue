<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import * as echarts from 'echarts'

const props = defineProps<{
  values: Record<string, number>
  max: Record<string, number>
}>()

const element = ref<HTMLDivElement | null>(null)
let chart: echarts.ECharts | undefined

function render(): void {
  if (!chart) return
  const ids = Object.keys(props.values)
  chart.setOption({
    backgroundColor: 'transparent',
    tooltip: {},
    radar: {
      indicator: ids.map((id) => ({ name: id, max: props.max[id] ?? 100 })),
      radius: '62%',
      splitNumber: 4,
      axisName: { color: '#A7A69F', fontSize: 10 },
      splitLine: { lineStyle: { color: '#262B33' } },
      splitArea: { areaStyle: { color: ['transparent', 'rgba(255,255,255,0.02)'] } },
      axisLine: { lineStyle: { color: '#262B33' } },
    },
    series: [
      {
        type: 'radar',
        data: [{ value: ids.map((id) => props.values[id] ?? 0) }],
        symbolSize: 4,
        lineStyle: { color: '#C8A15A', width: 1.5 },
        itemStyle: { color: '#C8A15A' },
        areaStyle: { color: 'rgba(200,161,90,0.18)' },
      },
    ],
  })
}

onMounted(() => {
  if (!element.value) return
  chart = echarts.init(element.value)
  render()
})

watch(() => props.values, render, { deep: true })

onBeforeUnmount(() => {
  chart?.dispose()
})
</script>

<template>
  <div ref="element" class="score-radar" role="img" aria-label="15 维质量雷达图" />
</template>
