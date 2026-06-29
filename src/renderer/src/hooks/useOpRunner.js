import { useCallback, useEffect, useRef, useState } from 'react'
import { ip } from '../api.js'
import { useStore } from '../store.js'
import { friendlyError } from '../lib/errors.js'

// Runs a single engine op: streams its stderr lines (matched by opId), captures
// the structured result, and exposes cancel. The reusable core behind every
// screen that calls the engine.
//
// Optionally fires a toast on completion: pass { toast } to run() with a label,
// e.g. run({ op, params, toast: 'Deploy' }). Purely additive — screens opt in.
export function useOpRunner() {
  const [log, setLog] = useState([])
  const [result, setResult] = useState(null)
  const [running, setRunning] = useState(false)
  const opIdRef = useRef(null)
  const pushToast = useStore((s) => s.pushToast)

  useEffect(() => {
    return ip().events.onProgress((ev) => {
      if (ev.opId === opIdRef.current) setLog((l) => [...l, ev.line])
    })
  }, [])

  const run = useCallback(
    async ({ op, params, toast }) => {
      const opId = crypto.randomUUID()
      opIdRef.current = opId
      setLog([])
      setResult(null)
      setRunning(true)
      try {
        const r = await ip().ops.run({ opId, op, params })
        setResult(r)
        if (toast) emitToast(pushToast, toast, r)
        return r
      } catch (err) {
        const r = { status: 'failed', error: friendlyError(err), op, params }
        setResult(r)
        if (toast) emitToast(pushToast, toast, r)
        return r
      } finally {
        setRunning(false)
      }
    },
    [pushToast]
  )

  const cancel = useCallback(() => {
    if (opIdRef.current) ip().ops.cancel(opIdRef.current)
  }, [])

  const reset = useCallback(() => {
    setLog([])
    setResult(null)
  }, [])

  return { run, cancel, reset, log, result, running }
}

function emitToast(pushToast, label, result) {
  if (result?.status === 'success') {
    pushToast({ severity: 'success', message: `${label} succeeded` })
  } else {
    const detail = result?.error || result?.parseError || undefined
    pushToast({ severity: 'error', message: `${label} failed`, detail })
  }
}
