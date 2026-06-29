import { useState } from 'react'
import Stack from '@mui/material/Stack'
import Box from '@mui/material/Box'
import Typography from '@mui/material/Typography'
import IconButton from '@mui/material/IconButton'
import Tooltip from '@mui/material/Tooltip'
import Button from '@mui/material/Button'
import Collapse from '@mui/material/Collapse'
import Alert from '@mui/material/Alert'
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined'
import CodeRoundedIcon from '@mui/icons-material/CodeRounded'
import AppsRoundedIcon from '@mui/icons-material/AppsRounded'
import StorageRoundedIcon from '@mui/icons-material/StorageRounded'
import { useStore } from '../store.js'
import { useOpRunner } from '../hooks/useOpRunner.js'
import PageHeader from '../components/PageHeader.jsx'
import PickList from '../components/PickList.jsx'
import RunButton from '../components/RunButton.jsx'
import JsonView from '../components/JsonView.jsx'
import { monoFont } from '../theme.js'

export default function Dns() {
  const apps = useStore((s) => s.apps)
  const servers = useStore((s) => s.servers)
  const [app, setApp] = useState('')
  const [server, setServer] = useState('')
  const { run, result, running } = useOpRunner()

  return (
    <>
      <PageHeader
        title="DNS"
        subtitle="The DNS record an app's domain needs (offline — reads local config only)."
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

      <Stack direction="row" justifyContent="flex-end" sx={{ mt: 2.5 }}>
        <RunButton
          variant="contained"
          loading={running}
          disabled={!app || !server}
          onClick={() => run({ op: 'dns', params: { app, server }, toast: 'DNS lookup' })}
        >
          Show record
        </RunButton>
      </Stack>

      {result && (
        <Box sx={{ mt: 1 }}>
          <DnsRecordView result={result} />
        </Box>
      )}
    </>
  )
}

// Focused DNS renderer: Type / Host / Value / TTL only, with the long host hint
// tucked behind an info icon. Falls back gracefully for the "no record" case.
function DnsRecordView({ result }) {
  const [showRaw, setShowRaw] = useState(false)
  const d = result?.data

  if (result.status !== 'success') {
    return (
      <Alert severity="error">
        {result.error || result.parseError || 'DNS lookup failed.'}
      </Alert>
    )
  }

  if (!d || typeof d !== 'object' || d.dns_required === false) {
    return (
      <Alert severity="info">
        {d?.reason || 'No DNS record needed — this app is served without a domain that requires one.'}
      </Alert>
    )
  }

  const r = d.record || {}
  const cells = [
    { label: 'Type', value: r.type, help: null },
    { label: 'Host', value: r.host, help: d.host_field_help },
    { label: 'Value', value: r.value, help: null },
    { label: 'TTL', value: r.ttl != null ? String(r.ttl) : null, help: null }
  ].filter((c) => c.value != null)

  return (
    <Box sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 2.5, bgcolor: 'background.paper', p: 2.5 }}>
      <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 2 }}>
        <Typography variant="subtitle1" fontWeight={700}>
          DNS record
        </Typography>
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

      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: { xs: 'repeat(2, minmax(0,1fr))', sm: 'repeat(4, minmax(0,1fr))' },
          gap: 2
        }}
      >
        {cells.map((c) => (
          <Box key={c.label} sx={{ minWidth: 0 }}>
            <Stack direction="row" alignItems="center" spacing={0.5}>
              <Typography
                variant="caption"
                color="text.secondary"
                sx={{ textTransform: 'uppercase', letterSpacing: '0.04em', fontWeight: 700 }}
              >
                {c.label}
              </Typography>
              {c.help && (
                <Tooltip title={c.help} arrow>
                  <IconButton size="small" sx={{ p: 0 }} tabIndex={-1}>
                    <InfoOutlinedIcon sx={{ fontSize: 14, color: 'text.disabled' }} />
                  </IconButton>
                </Tooltip>
              )}
            </Stack>
            <Typography sx={{ fontFamily: monoFont, fontWeight: 600, wordBreak: 'break-word', mt: 0.25 }}>
              {c.value}
            </Typography>
          </Box>
        ))}
      </Box>

      <Collapse in={showRaw} unmountOnExit>
        <Box sx={{ mt: 2 }}>
          <JsonView data={d} />
        </Box>
      </Collapse>
    </Box>
  )
}
