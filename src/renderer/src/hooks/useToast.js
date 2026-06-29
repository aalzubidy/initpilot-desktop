import { useMemo } from 'react'
import { useStore } from '../store.js'

// Thin success/error/info helpers over the toast slice in the store.
// Usage: const toast = useToast(); toast.success('Deployed'); toast.error('Failed', detail)
export function useToast() {
  const push = useStore((s) => s.pushToast)
  return useMemo(
    () => ({
      success: (message, detail) => push({ severity: 'success', message, detail }),
      error: (message, detail) => push({ severity: 'error', message, detail }),
      info: (message, detail) => push({ severity: 'info', message, detail }),
      warning: (message, detail) => push({ severity: 'warning', message, detail })
    }),
    [push]
  )
}
