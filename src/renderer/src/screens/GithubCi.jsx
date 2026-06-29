import { useState } from 'react'
import Stack from '@mui/material/Stack'
import Box from '@mui/material/Box'
import Typography from '@mui/material/Typography'
import Button from '@mui/material/Button'
import Link from '@mui/material/Link'
import Chip from '@mui/material/Chip'
import Collapse from '@mui/material/Collapse'
import Alert from '@mui/material/Alert'
import CheckCircleRoundedIcon from '@mui/icons-material/CheckCircleRounded'
import CodeRoundedIcon from '@mui/icons-material/CodeRounded'
import OpenInNewRoundedIcon from '@mui/icons-material/OpenInNewRounded'
import ScienceRoundedIcon from '@mui/icons-material/ScienceRounded'
import AppsRoundedIcon from '@mui/icons-material/AppsRounded'
import StorageRoundedIcon from '@mui/icons-material/StorageRounded'
import { useStore } from '../store.js'
import { useOpRunner } from '../hooks/useOpRunner.js'
import PageHeader from '../components/PageHeader.jsx'
import PickList from '../components/PickList.jsx'
import RunButton from '../components/RunButton.jsx'
import OpLogConsole from '../components/OpLogConsole.jsx'
import CodeBlock from '../components/CodeBlock.jsx'
import JsonView from '../components/JsonView.jsx'
import ConfirmDialog from '../components/ConfirmDialog.jsx'
import { monoFont } from '../theme.js'

export default function GithubCi() {
  const apps = useStore((s) => s.apps)
  const servers = useStore((s) => s.servers)
  const queue = useStore((s) => s.queue)
  const [app, setApp] = useState('')
  const [server, setServer] = useState('')
  const [confirmOpen, setConfirmOpen] = useState(false)
  const { run, log, result, running, reset } = useOpRunner()

  const ready = app && server

  function dryRun() {
    reset()
    run({ op: 'github', params: { app, server, mode: 'plan' }, toast: 'Workflow dry run' })
  }
  function apply() {
    setConfirmOpen(false)
    run({ op: 'github', params: { app, server, mode: 'apply' }, toast: 'Push CI workflow' })
  }

  return (
    <>
      <PageHeader
        title="GitHub CI"
        subtitle="Generate a merge-to-deploy GitHub Actions workflow, then push it via PR."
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

      <Stack direction="row" spacing={1.5} justifyContent="flex-end" sx={{ mt: 2.5 }}>
        <RunButton
          variant="outlined"
          startIcon={<ScienceRoundedIcon />}
          loading={running}
          disabled={!ready}
          onClick={dryRun}
        >
          Dry run
        </RunButton>
        <RunButton
          variant="contained"
          loading={running}
          disabled={!ready || queue.busy}
          onClick={() => setConfirmOpen(true)}
        >
          Push via PR
        </RunButton>
      </Stack>

      <OpLogConsole lines={log} />

      {result && (
        <Box sx={{ mt: 2 }}>
          <GithubResultView result={result} />
        </Box>
      )}

      <ConfirmDialog
        open={confirmOpen}
        title={`Push CI workflow for ${app}?`}
        message="Generates .github/workflows and opens a pull request on the repo."
        confirmLabel="Push via PR"
        onConfirm={apply}
        onClose={() => setConfirmOpen(false)}
      />
    </>
  )
}

function Fact({ label, value, mono }) {
  if (value == null || value === '') return null
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography
        variant="caption"
        color="text.secondary"
        sx={{ display: 'block', textTransform: 'uppercase', letterSpacing: '0.04em', fontWeight: 700 }}
      >
        {label}
      </Typography>
      <Typography variant="body2" sx={{ fontFamily: mono ? monoFont : undefined, fontWeight: mono ? 600 : 500, wordBreak: 'break-word' }}>
        {value}
      </Typography>
    </Box>
  )
}

// Clean renderer for the github op. Plan mode → labels + YAML/doc code blocks.
// Apply mode → PR link + summary. Always offers a raw toggle.
function GithubResultView({ result }) {
  const [showRaw, setShowRaw] = useState(false)
  const d = result?.data

  if (result.status !== 'success') {
    return <Alert severity="error">{result.error || result.parseError || 'The workflow operation failed.'}</Alert>
  }

  const plan = d?.plan
  const prUrl = d?.pr_url || d?.pull_request_url

  return (
    <Box sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 2.5, bgcolor: 'background.paper', p: 2.5 }}>
      <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 2 }}>
        <Stack direction="row" alignItems="center" spacing={1}>
          {prUrl ? (
            <CheckCircleRoundedIcon fontSize="small" sx={{ color: 'success.main' }} />
          ) : (
            <CodeRoundedIcon fontSize="small" sx={{ color: 'text.secondary' }} />
          )}
          <Typography variant="subtitle1" fontWeight={700}>
            {prUrl ? 'Pull request opened' : 'Workflow preview'}
          </Typography>
          {plan && <Chip size="small" variant="outlined" label="dry run" />}
        </Stack>
        <Button
          size="small"
          color="inherit"
          startIcon={<CodeRoundedIcon fontSize="small" />}
          onClick={() => setShowRaw((v) => !v)}
          sx={{ color: 'text.secondary' }}
        >
          {showRaw ? 'Hide raw' : 'View raw'}
        </Button>
      </Stack>

      {/* APPLY: PR opened */}
      {prUrl && (
        <>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0,1fr))' }, gap: 1.5, mb: 2 }}>
            <Fact label="App" value={d.app} mono />
            <Fact label="Repo" value={d.repo} mono />
            <Fact label="PR branch" value={d.pr_branch} mono />
          </Box>
          {d.next_step && (
            <Alert severity="info" sx={{ mb: 2 }}>
              {d.next_step}
            </Alert>
          )}
          <Button
            variant="outlined"
            size="small"
            component={Link}
            href={prUrl}
            target="_blank"
            rel="noreferrer"
            endIcon={<OpenInNewRoundedIcon fontSize="small" />}
          >
            Open pull request
          </Button>
        </>
      )}

      {/* PLAN: workflow preview */}
      {plan && (
        <>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0,1fr))' }, gap: 1.5, mb: 2 }}>
            <Fact label="App" value={plan.app} mono />
            <Fact label="Server" value={plan.server} mono />
            <Fact label="Repo" value={plan.repo} mono />
            <Fact label="Base → PR branch" value={plan.base_branch && plan.pr_branch ? `${plan.base_branch} → ${plan.pr_branch}` : undefined} mono />
            <Fact label="Required GitHub secrets" value={plan.required_github_secrets} />
          </Box>

          {Array.isArray(plan.files_to_push) && plan.files_to_push.length > 0 && (
            <Box sx={{ mb: 2 }}>
              <Typography variant="caption" color="text.secondary" sx={{ textTransform: 'uppercase', letterSpacing: '0.04em', fontWeight: 700 }}>
                Files to push
              </Typography>
              <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap sx={{ mt: 0.75 }}>
                {plan.files_to_push.map((f, i) => (
                  <Chip key={i} size="small" variant="outlined" label={f.remote || f.local} sx={{ fontFamily: monoFont }} />
                ))}
              </Stack>
            </Box>
          )}

          {plan.workflow_yaml && (
            <Box sx={{ mb: 2 }}>
              <CodeBlock caption={`.github/workflows (deploy-${plan.app}.yml)`} text={plan.workflow_yaml} />
            </Box>
          )}
          {plan.deployment_doc && (
            <Box sx={{ mb: 1 }}>
              <CodeBlock caption="DEPLOYMENT.md" text={plan.deployment_doc} />
            </Box>
          )}

          <Alert severity="info" sx={{ mt: 1 }}>
            This was a dry run — nothing was pushed. Click <b>Push via PR</b> to open the pull request.
          </Alert>
        </>
      )}

      {/* Fallback for unexpected shapes */}
      {!prUrl && !plan && <JsonView data={d} />}

      <Collapse in={showRaw} unmountOnExit>
        <Box sx={{ mt: 2 }}>
          <JsonView data={d} />
        </Box>
      </Collapse>
    </Box>
  )
}
