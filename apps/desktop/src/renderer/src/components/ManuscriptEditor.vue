<script setup lang="ts">
import { onBeforeUnmount, watch } from 'vue'
import { EditorContent, useEditor } from '@tiptap/vue-3'
import StarterKit from '@tiptap/starter-kit'
import { Markdown } from '@tiptap/markdown'

const props = withDefaults(
  defineProps<{
    modelValue: string
    readonly?: boolean
  }>(),
  { readonly: false },
)
const emit = defineEmits<{ 'update:modelValue': [value: string]; blur: [] }>()

const editor = useEditor({
  content: props.modelValue,
  contentType: 'markdown',
  extensions: [StarterKit, Markdown.configure({ indentation: { style: 'space', size: 2 } })],
  editable: !props.readonly,
  editorProps: {
    attributes: { class: 'ink-editor-content' },
    handleDOMEvents: {
      blur: () => {
        emit('blur')
        return false
      },
    },
  },
  onUpdate: ({ editor }) => {
    emit('update:modelValue', editor.getMarkdown())
  },
})

watch(
  () => props.modelValue,
  (value) => {
    if (editor.value && value !== editor.value.getMarkdown()) {
      editor.value.commands.setContent(value, { contentType: 'markdown' })
    }
  },
)

watch(
  () => props.readonly,
  (readonly) => {
    editor.value?.setEditable(!readonly)
  },
)

function scrollToQuote(quote: string): boolean {
  if (!editor.value || !quote) return false
  const text = editor.value.getText()
  if (!text.includes(quote)) return false
  const doc = editor.value.state.doc
  let from = -1
  let to = -1
  doc.descendants((node, pos) => {
    if (from >= 0 || !node.isText || !node.text) return
    const local = node.text.indexOf(quote)
    if (local >= 0) {
      from = pos + local
      to = from + quote.length
    }
  })
  if (from < 0) return false
  editor.value.chain().focus().setTextSelection({ from, to }).scrollIntoView().run()
  return true
}

defineExpose({ scrollToQuote })

onBeforeUnmount(() => {
  editor.value?.destroy()
})
</script>

<template>
  <div class="ink-editor">
    <editor-content :editor="editor" />
  </div>
</template>
