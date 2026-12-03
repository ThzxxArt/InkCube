import type { InkBridge } from '@inkcube/contract'

declare global {
  interface Window {
    ink: InkBridge
  }
}

export {}
