/// <reference types="vite/client" />

import type { InkBridge } from '@inkcube/contract'

declare global {
  interface Window {
    ink: InkBridge
  }
}

declare module '*.vue' {
  import type { DefineComponent } from 'vue'
  const component: DefineComponent<Record<string, unknown>, Record<string, unknown>, unknown>
  export default component
}

export {}
