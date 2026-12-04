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

onBeforeUnmount(() => {
  editor.value?.destroy()
})
</script>

<template>
  <div class="ink-editor">
    <editor-content :editor="editor" />
  </div>
</template>
