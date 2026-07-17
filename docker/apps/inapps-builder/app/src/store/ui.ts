// UI transitorio: toasts, modal de diseños y "nonce" para reiniciar el preview.
import { create } from 'zustand'

export type ToastKind = 'ok' | 'err' | 'info'
export interface Toast {
  id: number
  msg: string
  kind: ToastKind
}

interface UIState {
  toasts: Toast[]
  designsOpen: boolean
  previewNonce: number
  toast: (msg: string, kind?: ToastKind) => void
  dismiss: (id: number) => void
  setDesignsOpen: (open: boolean) => void
  bumpPreview: () => void
}

let seq = 1

export const useUI = create<UIState>((set) => ({
  toasts: [],
  designsOpen: false,
  previewNonce: 0,
  toast: (msg, kind = 'ok') => {
    const id = seq++
    set((s) => ({ toasts: [...s.toasts, { id, msg, kind }] }))
    setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), 3800)
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  setDesignsOpen: (open) => set({ designsOpen: open }),
  bumpPreview: () => set((s) => ({ previewNonce: s.previewNonce + 1 })),
}))
