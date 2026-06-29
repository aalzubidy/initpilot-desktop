import { useEffect, useMemo, useState } from 'react'
import Box from '@mui/material/Box'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import TextField from '@mui/material/TextField'
import InputAdornment from '@mui/material/InputAdornment'
import Dialog from '@mui/material/Dialog'
import DialogTitle from '@mui/material/DialogTitle'
import DialogContent from '@mui/material/DialogContent'
import DialogActions from '@mui/material/DialogActions'
import Button from '@mui/material/Button'
import SearchRoundedIcon from '@mui/icons-material/SearchRounded'
import HistoryRoundedIcon from '@mui/icons-material/HistoryRounded'
import DeleteSweepRoundedIcon from '@mui/icons-material/DeleteSweepRounded'

import { ip } from '../api.js'
import { useToast } from '../hooks/useToast.js'
import { friendlyError } from '../lib/errors.js'
import PageHeader from '../components/PageHeader.jsx'
import RunButton from '../components/RunButton.jsx'
import EmptyState from '../components/EmptyState.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import ListRow, { ListPanel } from '../components/ListRow.jsx'
import OpLogConsole from '../components/OpLogConsole.jsx'
import ConfirmDialog from '../components/ConfirmDialog.jsx'

// success/failed → StatusBadge state, mirroring Deploy.jsx's RUN_BADGE.
const STATUS_BADGE = {
  success: { status: 'online', label: 'Success' },
  failed: { status: 'offline', label: 'Failed' }
}

function fmtTime(ms) {
  if (!ms) return ''
  return new Date(ms).toLocaleString()
}

function fmtDuration(ms) {
  if (ms == null) return ''
  if (ms < 1000) return `${ms} ms`
  const s = ms / 1000
  if (s < 60) return `${s.toFixed(1)} s`
  const m = Math.floor(s / 60)
  return `${m}m ${Math.round(s - m * 60)}s`
}

export default function DeploymentsHistory() {
  const toast = useToast()
  const [runs, setRuns] = useState([])
  const [query, setQuery] = useState('')
  const [detail, setDetail] = useState(null) // full run record
  const [confirmClear, setConfirmClear] = useState(false)
  const [clearing, setClearing] = useState(false)

  async function reload() {
    try {
      setRuns(await ip().history.list())
    } catch (e) {
      toast.error('Could not load history', friendlyError(e))
    }
  }

  useEffect(() => {
    reload()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return runs
    return runs.filter((r) =>
      [r.app, r.server, r.status].filter(Boolean).join(' ').toLowerCase().includes(q)
    )
  }, [runs, query])

  async function openDetail(id) {
    try {
      setDetail(await ip().history.get(id))
    } catch (e) {
      toast.error('Could not load deployment', friendlyError(e))
    }
  }

  async function clear() {
    setClearing(true)
    try {
      await ip().history.clear()
      setConfirmClear(false)
      await reload()
      toast.success('Deployment history cleared')
    } catch (e) {
      toast.error('Could not clear history', friendlyError(e))
    } finally {
      setClearing(false)
    }
  }

  return (
    <>
      <PageHeader
        title="Deployments History"
        subtitle="Every real deploy you've run, with the script output captured at that time."
        action={
          runs.length > 0 ? (
            <RunButton
              variant="outlined"
              color="error"
              startIcon={<DeleteSweepRoundedIcon />}
              onClick={() => setConfirmClear(true)}
            >
              Clear history
            </RunButton>
          ) : null
        }
      />

      {runs.length === 0 ? (
        <EmptyState
          icon={<HistoryRoundedIcon />}
          title="No deployments yet"
          message="Once you run a real deploy, it'll show up here — click any row to see its output."
        />
      ) : (
        <>
          <TextField
            fullWidth
            size="small"
            placeholder="Search history by app, server or status…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            sx={{ mb: 2 }}
            InputProps={{
              startAdornment: (
                <InputAdornment position="start">
                  <SearchRoundedIcon fontSize="small" color="disabled" />
                </InputAdornment>
              )
            }}
          />

          <ListPanel>
            {filtered.map((r, i) => {
              const b = STATUS_BADGE[r.status] || { status: 'unknown', label: r.status || 'Unknown' }
              return (
                <ListRow
                  key={r.id}
                  last={i === filtered.length - 1}
                  onClick={() => openDetail(r.id)}
                  right={<StatusBadge status={b.status} label={b.label} />}
                >
                  <Typography variant="body2" fontWeight={600} noWrap>
                    {r.app} <Box component="span" sx={{ color: 'text.disabled' }}>→</Box> {r.server}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {fmtTime(r.finishedAt)}
                    {r.durationMs != null && ` · ${fmtDuration(r.durationMs)}`}
                  </Typography>
                </ListRow>
              )
            })}
          </ListPanel>
        </>
      )}

      <DetailDialog run={detail} onClose={() => setDetail(null)} />

      <ConfirmDialog
        open={confirmClear}
        title="Clear deployment history?"
        message="This permanently removes every recorded deploy and its captured output. This cannot be undone."
        confirmLabel={clearing ? 'Clearing…' : 'Clear history'}
        confirmColor="error"
        onConfirm={clear}
        onClose={() => setConfirmClear(false)}
      />
    </>
  )
}

// Detail view: a fact grid plus the captured stdout/stderr from that run.
function DetailDialog({ run, onClose }) {
  const open = run != null
  const facts = run && [
    ['App', run.app],
    ['Server', run.server],
    ['Status', STATUS_BADGE[run.status]?.label || run.status],
    ['Exit code', run.exitCode != null ? String(run.exitCode) : undefined],
    ['Started', fmtTime(run.startedAt)],
    ['Finished', fmtTime(run.finishedAt)],
    ['Duration', fmtDuration(run.durationMs)]
  ]
  const stdoutLines = run?.stdout ? run.stdout.split('\n') : []
  const stderrLines = run?.stderr ? run.stderr.split('\n') : []

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle>
        {run ? `${run.app} → ${run.server}` : ''}
      </DialogTitle>
      <DialogContent>
        {run && (
          <Stack spacing={2.5}>
            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: { xs: '1fr 1fr', sm: 'repeat(4, minmax(0, 1fr))' },
                gap: 1.5
              }}
            >
              {facts
                .filter(([, v]) => v != null && v !== '')
                .map(([label, value]) => (
                  <Box key={label} sx={{ minWidth: 0 }}>
                    <Typography
                      variant="caption"
                      color="text.secondary"
                      sx={{ display: 'block', textTransform: 'uppercase', letterSpacing: '0.04em', fontWeight: 600 }}
                    >
                      {label}
                    </Typography>
                    <Typography variant="body2" fontWeight={500} sx={{ wordBreak: 'break-word' }}>
                      {value}
                    </Typography>
                  </Box>
                ))}
            </Box>

            {run.error && (
              <Box>
                <Typography variant="caption" color="error" sx={{ fontWeight: 700 }}>
                  Error
                </Typography>
                <Typography variant="body2" color="error" sx={{ wordBreak: 'break-word' }}>
                  {run.error}
                </Typography>
              </Box>
            )}

            {stdoutLines.length > 0 && (
              <Box>
                <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700, display: 'block', mb: 0.75 }}>
                  Output
                </Typography>
                <OpLogConsole lines={stdoutLines} maxHeight={320} />
              </Box>
            )}

            {stderrLines.length > 0 && (
              <Box>
                <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700, display: 'block', mb: 0.75 }}>
                  Error output
                </Typography>
                <OpLogConsole lines={stderrLines} maxHeight={220} />
              </Box>
            )}

            {stdoutLines.length === 0 && stderrLines.length === 0 && (
              <Typography variant="body2" color="text.secondary">
                No script output was captured for this run.
              </Typography>
            )}
          </Stack>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Close</Button>
      </DialogActions>
    </Dialog>
  )
}
