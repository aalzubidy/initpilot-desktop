import { useEffect, useMemo, useRef, useState } from 'react'
import Stack from '@mui/material/Stack'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Checkbox from '@mui/material/Checkbox'
import Typography from '@mui/material/Typography'
import Alert from '@mui/material/Alert'
import Collapse from '@mui/material/Collapse'
import Link from '@mui/material/Link'
import StorageRoundedIcon from '@mui/icons-material/StorageRounded'
import AppsRoundedIcon from '@mui/icons-material/AppsRounded'
import RocketLaunchIcon from '@mui/icons-material/RocketLaunch'
import ScienceRoundedIcon from '@mui/icons-material/ScienceRounded'

import { ip } from '../api.js'
import { useStore } from '../store.js'
import { useToast } from '../hooks/useToast.js'
import { friendlyError } from '../lib/errors.js'
import PageHeader from '../components/PageHeader.jsx'
import SectionCard from '../components/SectionCard.jsx'
import RunButton from '../components/RunButton.jsx'
import EmptyState from '../components/EmptyState.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import ListRow, { ListPanel } from '../components/ListRow.jsx'
import OpLogConsole from '../components/OpLogConsole.jsx'
import ResultView from '../components/ResultView.jsx'
import DeployPreflightDialog from '../components/DeployPreflightDialog.jsx'

const RUN_BADGE = {
  queued: { status: 'unknown', label: 'Queued' },
  running: { status: 'checking', label: 'Running' },
  success: { status: 'online', label: 'Success' },
  failed: { status: 'offline', label: 'Failed' },
  skipped: { status: 'unknown', label: 'Skipped' }
}

export default function Deploy({ goTo }) {
  const apps = useStore((s) => s.apps)
  const servers = useStore((s) => s.servers)
  const queue = useStore((s) => s.queue)
  const toast = useToast()

  const [selApps, setSelApps] = useState([])
  const [selServers, setSelServers] = useState([])
  const [runs, setRuns] = useState([]) // [{ app, server, key, status, result }]
  const [running, setRunning] = useState(false)
  const [mode, setMode] = useState(null) // 'plan' | 'apply'
  const [log, setLog] = useState([])
  const [expanded, setExpanded] = useState(null)
  // Preflight dialog state: null = closed
  const [preflight, setPreflight] = useState(null) // { open, busy, mode, pairs, decisions }
  const activeOpId = useRef(null)

  useEffect(() => {
    return ip().events.onProgress((ev) => {
      if (ev.opId === activeOpId.current) setLog((l) => [...l, ev.line])
    })
  }, [])

  const pairs = useMemo(() => {
    const out = []
    for (const app of selApps) for (const server of selServers) out.push({ app, server })
    return out
  }, [selApps, selServers])

  const ready = pairs.length > 0
  const allDone = runs.length > 0 && !running && runs.every((r) => r.status === 'success' || r.status === 'skipped') && runs.some((r) => r.status === 'success')

  function toggle(setter, list, value) {
    setter(list.includes(value) ? list.filter((v) => v !== value) : [...list, value])
  }

  // Launch the preflight dialog: open it in "busy" state, probe all selected
  // servers in parallel via discover, then populate per-pairing exists/error flags.
  async function startPreflight(runMode) {
    // Open immediately in loading state so the user sees something right away.
    setPreflight({ open: true, busy: true, mode: runMode, pairs: pairs.map((p) => ({ ...p })), decisions: {} })

    // One discover call per unique server — covers all selected apps on it.
    const uniqueServers = [...new Set(selServers)]
    const serverResults = await Promise.all(
      uniqueServers.map(async (server) => {
        try {
          const res = await ip().ops.run({ op: 'discover', params: { server } })
          if (res.status !== 'success') return { server, error: res.error || res.parseError || 'Discovery failed' }
          const data = res.data
          const entry = Array.isArray(data) ? (data.find((e) => e.server === server) ?? data[0]) : null
          const deployedApps = new Set((entry?.apps ?? []).filter((a) => a.managed !== 'missing').map((a) => a.app))
          return { server, deployedApps }
        } catch (e) {
          return { server, error: friendlyError(e) }
        }
      })
    )

    // Build a quick lookup: server → Set<appName> (or error string)
    const serverMap = Object.fromEntries(serverResults.map((r) => [r.server, r]))

    const enrichedPairs = pairs.map((p) => {
      const sr = serverMap[p.server]
      if (!sr) return { ...p, exists: false }
      if (sr.error) return { ...p, exists: false, checkError: sr.error }
      return { ...p, exists: sr.deployedApps.has(p.app) }
    })

    // Default decisions: existing apply pairs → 'skip' (safe, opt-in to override)
    const defaultDecisions = {}
    if (runMode === 'apply') {
      enrichedPairs.filter((p) => p.exists && !p.checkError).forEach((p) => {
        defaultDecisions[`${p.app}»${p.server}`] = 'skip'
      })
    }

    setPreflight({ open: true, busy: false, mode: runMode, pairs: enrichedPairs, decisions: defaultDecisions })
  }

  function toggleDecision(key, decision) {
    setPreflight((pf) => ({ ...pf, decisions: { ...pf.decisions, [key]: decision } }))
  }

  async function runMatrix(runMode, enrichedPairs, decisions) {
    setPreflight(null)
    setMode(runMode)
    setExpanded(null)
    const initial = enrichedPairs.map((p) => ({ ...p, key: `${p.app}»${p.server}`, status: 'queued', result: null }))
    setRuns(initial)
    setRunning(true)
    for (let i = 0; i < enrichedPairs.length; i++) {
      const { app, server, exists } = enrichedPairs[i]
      const key = `${app}»${server}`
      const decision = decisions[key] ?? 'skip'

      // Skip this pairing if the user chose to skip an existing deployment (apply only)
      if (runMode === 'apply' && exists && decision === 'skip') {
        setRuns((r) => r.map((x, idx) => (idx === i ? { ...x, status: 'skipped', result: null } : x)))
        toast.success(`${app} → ${server} skipped`)
        continue
      }

      setRuns((r) => r.map((x, idx) => (idx === i ? { ...x, status: 'running' } : x)))
      setLog([])
      const opId = crypto.randomUUID()
      activeOpId.current = opId

      // Override: delete the existing deployment first, then fall through to deploy.
      if (runMode === 'apply' && exists && decision === 'override') {
        let delRes
        try {
          delRes = await ip().ops.run({
            opId,
            op: 'manage',
            params: { app, server, subcmd: 'delete', extra: ['--confirm', app] }
          })
        } catch (e) {
          delRes = { status: 'failed', error: friendlyError(e) }
        }
        if (delRes.status !== 'success') {
          const res = { ...delRes, op: 'manage', params: { app, server } }
          setRuns((r) => r.map((x, idx) => (idx === i ? { ...x, status: 'failed', result: res } : x)))
          toast.error(`${app} → ${server} delete failed`, delRes.error || delRes.parseError)
          // Use a fresh opId for any subsequent ops so progress is not mixed.
          activeOpId.current = null
          continue
        }
        // Continue with a fresh opId for the redeploy.
        const redeployOpId = crypto.randomUUID()
        activeOpId.current = redeployOpId
      }

      let res
      try {
        res = await ip().ops.run({ opId: activeOpId.current, op: 'deploy', params: { app, server, mode: runMode } })
      } catch (e) {
        res = { status: 'failed', error: friendlyError(e), op: 'deploy', params: { app, server, mode: runMode } }
      }
      const ok = res.status === 'success'
      setRuns((r) => r.map((x, idx) => (idx === i ? { ...x, status: ok ? 'success' : 'failed', result: res } : x)))
      if (ok) toast.success(`${app} → ${server} ${runMode === 'plan' ? 'planned' : 'deployed'}`)
      else toast.error(`${app} → ${server} failed`, res.error || res.parseError)
    }
    activeOpId.current = null
    setRunning(false)
  }

  const noConfig = apps.length === 0 || servers.length === 0

  return (
    <>
      <PageHeader title="Deploy" subtitle="Pick application(s) and server(s), dry-run to preview, then deploy." />

      {noConfig ? (
        <EmptyState
          icon={<RocketLaunchIcon />}
          title="Nothing to deploy yet"
          message="You need at least one server and one deployment configured first."
          action={
            <Stack direction="row" spacing={1}>
              <RunButton variant="contained" onClick={() => goTo('servers')}>Add a server</RunButton>
              <RunButton variant="outlined" onClick={() => goTo('deployments')}>Add a deployment</RunButton>
            </Stack>
          }
        />
      ) : (
        <>
          <Stack direction={{ xs: 'column', md: 'row' }} spacing={2.5} alignItems="stretch">
            <PickPanel
              title="Applications"
              icon={<AppsRoundedIcon fontSize="small" />}
              items={apps.map((a) => ({ value: a.name, label: a.name, sub: a.domain || a.repo }))}
              selected={selApps}
              onToggle={(v) => toggle(setSelApps, selApps, v)}
              onAll={() => setSelApps(selApps.length === apps.length ? [] : apps.map((a) => a.name))}
              allOn={selApps.length === apps.length}
            />
            <PickPanel
              title="Servers"
              icon={<StorageRoundedIcon fontSize="small" />}
              items={servers.map((s) => ({ value: s.alias, label: s.alias, sub: `${s.user}@${s.host}` }))}
              selected={selServers}
              onToggle={(v) => toggle(setSelServers, selServers, v)}
              onAll={() => setSelServers(selServers.length === servers.length ? [] : servers.map((s) => s.alias))}
              allOn={selServers.length === servers.length}
            />
          </Stack>

          <SectionCard sx={{ mt: 2.5 }}>
            <Stack direction="row" spacing={1.5} alignItems="center" flexWrap="wrap" useFlexGap>
              <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                <Typography variant="body2" fontWeight={600}>
                  {ready
                    ? `${selApps.length} app${selApps.length === 1 ? '' : 's'} × ${selServers.length} server${
                        selServers.length === 1 ? '' : 's'
                      } = ${pairs.length} deploy${pairs.length === 1 ? '' : 's'}`
                    : 'Select at least one app and one server.'}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  Runs one at a time — you’ll see progress and a result after each.
                </Typography>
              </Box>
              <RunButton
                variant="outlined"
                startIcon={<ScienceRoundedIcon />}
                loading={running && mode === 'plan'}
                disabled={!ready || running}
                onClick={() => startPreflight('plan')}
              >
                Dry run
              </RunButton>
              <RunButton
                variant="contained"
                startIcon={<RocketLaunchIcon />}
                loading={running && mode === 'apply'}
                disabled={!ready || running || queue.busy}
                onClick={() => startPreflight('apply')}
              >
                Deploy
              </RunButton>
            </Stack>
            {queue.busy && !running && (
              <Alert severity="info" sx={{ mt: 2 }}>
                Another operation is running ({queue.current}). Deploy is disabled until it finishes.
              </Alert>
            )}
          </SectionCard>

          {running && (
            <Box sx={{ mt: 0.5, mb: 2 }}>
              <OpLogConsole lines={log} />
            </Box>
          )}

          {runs.length > 0 && (
            <SectionCard title={mode === 'plan' ? 'Dry-run results' : 'Deploy results'}>
              <ListPanel>
                {runs.map((r, i) => {
                  const b = RUN_BADGE[r.status]
                  const open = expanded === r.key
                  return (
                    <Box key={r.key}>
                      <ListRow
                        last={i === runs.length - 1 && !open}
                        onClick={r.result ? () => setExpanded(open ? null : r.key) : undefined}
                        right={<StatusBadge status={b.status} label={b.label} />}
                      >
                        <Typography variant="body2" fontWeight={600} noWrap>
                          {r.app} <Box component="span" sx={{ color: 'text.disabled' }}>→</Box> {r.server}
                        </Typography>
                        {r.result && (
                          <Typography variant="caption" color="text.secondary">
                            {open ? 'Hide details' : 'Show details'}
                          </Typography>
                        )}
                      </ListRow>
                      {r.result && (
                        <Collapse in={open} unmountOnExit>
                          <Box sx={{ p: 2, borderBottom: i === runs.length - 1 ? 'none' : '1px solid', borderColor: 'divider' }}>
                            <ResultView result={r.result} />
                          </Box>
                        </Collapse>
                      )}
                    </Box>
                  )
                })}
              </ListPanel>

              {allDone && mode === 'apply' && (
                <Alert severity="success" sx={{ mt: 2 }}>
                  All deploys finished. If an app uses a real domain, set its DNS next.{' '}
                  <Link component="button" type="button" onClick={() => goTo('dns')}>Show DNS record</Link>
                  {' · '}
                  <Link component="button" type="button" onClick={() => goTo('github')}>Set up CI</Link>
                </Alert>
              )}
            </SectionCard>
          )}
        </>
      )}

      <DeployPreflightDialog
        open={!!preflight?.open}
        mode={preflight?.mode ?? 'apply'}
        pairs={preflight?.pairs ?? []}
        decisions={preflight?.decisions ?? {}}
        busy={!!preflight?.busy}
        onToggle={toggleDecision}
        onConfirm={() => runMatrix(preflight.mode, preflight.pairs, preflight.decisions)}
        onClose={() => setPreflight(null)}
      />
    </>
  )
}

// A selectable list panel with a header icon + "select all" toggle.
function PickPanel({ title, icon, items, selected, onToggle, onAll, allOn }) {
  return (
    <Box sx={{ flex: 1, minWidth: 0 }}>
      <SectionCard
        title={
          <Stack direction="row" alignItems="center" spacing={0.75} component="span">
            <Box component="span" sx={{ color: 'primary.main', display: 'inline-flex' }}>{icon}</Box>
            <span>{title} ({selected.length}/{items.length})</span>
          </Stack>
        }
        action={
          <Button size="small" onClick={onAll}>
            {allOn ? 'Clear' : 'Select all'}
          </Button>
        }
        sx={{ mb: 0, height: '100%' }}
      >
        <ListPanel>
          {items.map((it, i) => {
            const on = selected.includes(it.value)
            return (
              <ListRow key={it.value} last={i === items.length - 1} onClick={() => onToggle(it.value)}>
                <Stack direction="row" alignItems="center" spacing={1} sx={{ minWidth: 0 }}>
                  <Checkbox checked={on} size="small" sx={{ p: 0.5 }} tabIndex={-1} />
                  <Box sx={{ minWidth: 0 }}>
                    <Typography variant="body2" fontWeight={600} noWrap>{it.label}</Typography>
                    {it.sub && (
                      <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>
                        {it.sub}
                      </Typography>
                    )}
                  </Box>
                </Stack>
              </ListRow>
            )
          })}
        </ListPanel>
      </SectionCard>
    </Box>
  )
}
