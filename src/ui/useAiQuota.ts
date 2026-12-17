import { useCallback, useEffect, useState } from 'react'
import { loadAiQuota, type QuotaRow } from '../data/ai'
import { quotaLabel } from '../domain/aiQuota'
import { useApp } from './appContext'

// What's left of each AI allowance. Empty (and no request made) when AI reading is off.
export function useAiQuota() {
  const { consents } = useApp()
  const [rows, setRows] = useState<QuotaRow[]>([])
  const [version, setVersion] = useState(0)

  useEffect(() => {
    if (!consents.ai) return
    let cancelled = false
    loadAiQuota()
      .then((r) => { if (!cancelled) setRows(r) })
      .catch(() => { /* the label is a nicety; AI calls still report limits themselves */ })
    return () => { cancelled = true }
  }, [consents.ai, version])

  const refresh = useCallback(() => setVersion((v) => v + 1), [])
  const remaining = useCallback((action: string) => rows.find((r) => r.action === action)?.remaining ?? null, [rows])
  const label = useCallback(
    (action: string) => {
      const row = rows.find((r) => r.action === action)
      return row ? quotaLabel(action, row.remaining, row.period) : null
    },
    [rows],
  )
  return { enabled: consents.ai, remaining, label, refresh }
}
