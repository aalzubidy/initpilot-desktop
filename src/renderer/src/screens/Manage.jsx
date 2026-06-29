import { useState } from 'react'
import Stack from '@mui/material/Stack'
import Box from '@mui/material/Box'
import Typography from '@mui/material/Typography'
import TextField from '@mui/material/TextField'
import FormControlLabel from '@mui/material/FormControlLabel'
import Checkbox from '@mui/material/Checkbox'
import Alert from '@mui/material/Alert'
import Chip from '@mui/material/Chip'
import ToggleButton from '@mui/material/ToggleButton'
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup'
import AppsRoundedIcon from '@mui/icons-material/AppsRounded'
import StorageRoundedIcon from '@mui/icons-material/StorageRounded'
import { useStore } from '../store.js'
import { useOpRunner } from '../hooks/useOpRunner.js'
import PageHeader from '../components/PageHeader.jsx'
import SectionCard from '../components/SectionCard.jsx'
import PickList from '../components/PickList.jsx'
import RunButton from '../components/RunButton.jsx'
import OpLogConsole from '../components/OpLogConsole.jsx'
import ResultView from '../components/ResultView.jsx'
import ConfirmDialog from '../components/ConfirmDialog.jsx'

const READONLY = new Set(['status', 'logs'])
const SIMPLE_MUTATING = new Set(['restart', 'stop', 'start', 'enable', 'disable'])

// Actions grouped for the chooser. Order/membership mirrors the engine's manage subcommands.
const ACTION_GROUPS = [
  { label: 'Read-only', actions: ['status', 'logs'] },
  { label: 'Lifecycle', actions: ['restart', 'stop', 'start', 'enable', 'disable'] },
  { label: 'Advanced', actions: ['rollback', 'delete'] }
]

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1)

export default function Manage() {
  const apps = useStore((s) => s.apps)
  const servers = useStore((s) => s.servers)
  const queue = useStore((s) => s.queue)
  const refreshConfig = useStore((s) => s.refreshConfig)

  const [app, setApp] = useState('')
  const [server, setServer] = useState('')
  const [subcmd, setSubcmd] = useState('status')
  const [lines, setLines] = useState(100)
  const [errorsOnly, setErrorsOnly] = useState(false)
  const [commit, setCommit] = useState('')
  const [pending, setPending] = useState(null) // { params, title, message, requireText }

  const { run, log, result, running } = useOpRunner()
  const ready = app && server
  const isMutating = SIMPLE_MUTATING.has(subcmd) || subcmd === 'delete' || subcmd === 'rollback'
  const blocked = queue.busy && isMutating

  function logsExtra() {
    const e = []
    if (lines) e.push('--lines', String(lines))
    if (errorsOnly) e.push('--errors-only')
    return e
  }

  async function go(extra, confirm) {
    const params = { app, server, subcmd, extra }
    if (confirm) {
      setPending({ params, ...confirm })
      return
    }
    await run({ op: 'manage', params, toast: subcmd })
    if (subcmd === 'delete' && result?.status !== 'failed') refreshConfig()
  }

  function primaryAction() {
    if (subcmd === 'logs') return go(logsExtra())
    if (READONLY.has(subcmd)) return go([])
    if (SIMPLE_MUTATING.has(subcmd))
      return go([], { title: `${subcmd} ${app}?`, message: `Run ${subcmd} on "${app}" (${server}).`, confirmLabel: subcmd })
    if (subcmd === 'delete')
      return go(['--confirm', app], {
        title: `Delete ${app} from ${server}?`,
        message: 'Removes the Caddy block, systemd service, web root, config, logs and state on the server.',
        requireText: app,
        confirmLabel: 'Delete',
        confirmColor: 'error'
      })
    // rollback preview (read-only)
    return go(commit ? [commit] : [])
  }

  async function confirmPending() {
    const p = pending
    setPending(null)
    await run({ op: 'manage', params: p.params, toast: p.params.subcmd })
    if (p.params.subcmd === 'delete') await refreshConfig()
  }

  function applyRollback() {
    go([...(commit ? [commit] : []), '--apply', '--confirm', app], {
      title: `Apply rollback of ${app}?`,
      message: `Roll back "${app}" to ${commit || 'the previous commit'} and redeploy.`,
      requireText: app,
      confirmLabel: 'Roll back'
    })
  }

  return (
    <>
      <PageHeader
        title="Manage"
        subtitle="Day-2 operations. Status & logs are read-only; the rest serialize behind the queue."
      />

      <Stack direction={{ xs: 'column', md: 'row' }} spacing={2.5} alignItems="stretch">
        <PickList
          title="Application"
          icon={<AppsRoundedIcon fontSize="small" />}
          items={apps.map((a) => ({ value: a.name, label: a.name, sub: a.domain || a.repo }))}
          value={app}
          onChange={setApp}
        />
        <PickList
          title="Server"
          icon={<StorageRoundedIcon fontSize="small" />}
          items={servers.map((s) => ({ value: s.alias, label: s.alias, sub: `${s.user}@${s.host}` }))}
          value={server}
          onChange={setServer}
        />
      </Stack>

      <SectionCard
        title="Action"
        action={
          <Chip
            size="small"
            variant="outlined"
            color={READONLY.has(subcmd) ? 'success' : 'warning'}
            label={READONLY.has(subcmd) ? 'read-only' : 'mutating'}
          />
        }
        sx={{ mt: 2.5 }}
      >
        <Stack spacing={2}>
          {ACTION_GROUPS.map((g) => (
            <Box key={g.label}>
              <Typography variant="overline" sx={{ display: 'block', mb: 0.75 }}>
                {g.label}
              </Typography>
              <ToggleButtonGroup
                exclusive
                size="small"
                value={subcmd}
                onChange={(_e, v) => v && setSubcmd(v)}
                sx={{ flexWrap: 'wrap', gap: 1, '& .MuiToggleButton-root': { border: '1px solid', borderColor: 'divider', borderRadius: '8px !important' } }}
              >
                {g.actions.map((a) => (
                  <ToggleButton key={a} value={a}>
                    {cap(a)}
                  </ToggleButton>
                ))}
              </ToggleButtonGroup>
            </Box>
          ))}

          {subcmd === 'logs' && (
            <Stack direction="row" spacing={2} alignItems="center">
              <TextField type="number" label="Lines" value={lines}
                onChange={(e) => setLines(e.target.value)} sx={{ width: 120 }} />
              <FormControlLabel control={<Checkbox checked={errorsOnly}
                onChange={(e) => setErrorsOnly(e.target.checked)} />} label="Errors only" />
            </Stack>
          )}

          {subcmd === 'rollback' && (
            <TextField label="Commit (optional)" value={commit}
              onChange={(e) => setCommit(e.target.value)} placeholder="previous commit if blank" sx={{ maxWidth: 320 }} />
          )}

          {blocked && (
            <Alert severity="info">Another operation is running ({queue.current}). Mutating actions are disabled.</Alert>
          )}

          <Stack direction="row" spacing={1} justifyContent="flex-end">
            {subcmd === 'rollback' && (
              <RunButton variant="outlined" color="warning" loading={running} disabled={!ready || queue.busy} onClick={applyRollback}>
                Apply rollback
              </RunButton>
            )}
            <RunButton variant="contained" loading={running} disabled={!ready || blocked} onClick={primaryAction}>
              {subcmd === 'rollback' ? 'Preview rollback' : `Run ${subcmd}`}
            </RunButton>
          </Stack>
        </Stack>
      </SectionCard>

      <OpLogConsole lines={log} />

      {result && (
        <Box sx={{ mt: 2 }}>
          <ResultView result={result} />
        </Box>
      )}

      <ConfirmDialog
        open={!!pending}
        title={pending?.title || ''}
        message={pending?.message}
        requireText={pending?.requireText}
        confirmLabel={pending?.confirmLabel}
        confirmColor={pending?.confirmColor}
        onConfirm={confirmPending}
        onClose={() => setPending(null)}
      />
    </>
  )
}
