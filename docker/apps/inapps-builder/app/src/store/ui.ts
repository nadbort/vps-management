// UI transitorio: toasts, modal de diseños y "nonce" para reiniciar el preview.
import { create } from 'zustand'

export type ToastKind = 'ok' | 'err' | 'info'
export interface Toast {
  id: number
  msg: string
  kind: ToastKind
}

export type View = 'dashboard' | 'builder'

interface UIState {
  toasts: Toast[]
  designsOpen: boolean
  previewNonce: number
  view: View
  toast: (msg: string, kind?: ToastKind) => void
  dismiss: (id: number) => void
  setDesignsOpen: (open: boolean) => void
  bumpPreview: () => void
  setView: (view: View) => void
}

let seq = 1

export const useUI = create<UIState>((set) => ({
  toasts: [],
  designsOpen: false,
  previewNonce: 0,
  view: 'dashboard',
  toast: (msg, kind = 'ok') => {
    const id = seq++
    set((s) => ({ toasts: [...s.toasts, { id, msg, kind }] }))
    setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), 3800)
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  setDesignsOpen: (open) => set({ designsOpen: open }),
  bumpPreview: () => set((s) => ({ previewNonce: s.previewNonce + 1 })),
  setView: (view) => set({ view }),
}))
