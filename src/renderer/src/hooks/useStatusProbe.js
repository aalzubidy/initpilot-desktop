import { useCallback, useState } from 'react'

// Runs liveness probes over a set of keyed items with a small concurrency cap,
// tracking per-item state: { status: 'checking'|'online'|'offline'|'unknown', detail? }.
// The probe fn returns the resolved state object for that key.
export function useStatusProbe() {
  const [map, setMap] = useState({})

  const setOne = useCallback((key, val) => {
    setMap((m) => ({ ...m, [key]: val }))
  }, [])

  const probe = useCallback(
    async (key, fn) => {
      setOne(key, { status: 'checking' })
      try {
        const r = await fn()
        setOne(key, r || { status: 'unknown' })
      } catch (e) {
        setOne(key, { status: 'offline', detail: String(e?.message || e) })
      }
    },
    [setOne]
  )

  // Run a batch of { key, fn } entries with bounded concurrency.
  const probeAll = useCallback(
    async (entries, concurrency = 4) => {
      let i = 0
      const next = async () => {
        while (i < entries.length) {
          const e = entries[i++]
          await probe(e.key, e.fn)
        }
      }
      await Promise.all(Array.from({ length: Math.min(concurrency, entries.length) }, next))
    },
    [probe]
  )

  return { map, probe, probeAll }
}
