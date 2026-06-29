import { useCallback, useEffect, useMemo, useState } from 'react'
import Box from '@mui/material/Box'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import Chip from '@mui/material/Chip'
import Link from '@mui/material/Link'
import Alert from '@mui/material/Alert'
import CircularProgress from '@mui/material/CircularProgress'
import IconButton from '@mui/material/IconButton'
import Tooltip from '@mui/material/Tooltip'
import RefreshRoundedIcon from '@mui/icons-material/RefreshRounded'
import StorageRoundedIcon from '@mui/icons-material/StorageRounded'
import ChevronRightRoundedIcon from '@mui/icons-material/ChevronRightRounded'
import OpenInNewRoundedIcon from '@mui/icons-material/OpenInNewRounded'

import { ip } from '../api.js'
import { useStore } from '../store.js'
import { useToast } from '../hooks/useToast.js'
import { useStatusProbe } from '../hooks/useStatusProbe.js'
import { domainToUrl } from '../lib/resultFormatters.js'
import { friendlyError } from '../lib/errors.js'
import { monoFont } from '../theme.js'
import PageHeader from '../components/PageHeader.jsx'
import SectionCard from '../components/SectionCard.jsx'
import RunButton from '../components/RunButton.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import EmptyState from '../components/EmptyState.jsx'
import ListRow, { ListPanel } from '../components/ListRow.jsx'

const typeColor = { backend: 'primary', frontend: 'secondary', static: 'default' }

// Map a discover app record → a health StatusBadge state.
function appHealth(a) {
  const svc = a.service_state
  if (a.managed === 'missing') return { status: 'unknown', label: 'Not deployed' }
  if (svc === 'active') return { status: 'online', label: 'Running' }
  if (svc) return { status: 'offline', label: svc }
  return { status: 'online', label: 'Served' } // frontend/static, deployed
}

export default function Dashboard({ goTo }) {
  const servers = useStore((s) => s.servers)
  const toast = useToast()

  // probeAll / map are stable (useCallback); only `map` changes.
  const { map: serverStatus, probeAll: probeServers } = useStatusProbe()

  const [selected, setSelected] = useState(null) // server alias whose deployments are shown
  const [deps, setDeps] = useState({ loading: false, apps: null, error: null })

  // Server reachable? — a plain TCP connect to its SSH port. No SSH, no auth, no prompt.
  const checkServer = (s) => async () => {
    const r = await ip().system.pingHost(s.host, s.port || 22)
    return r?.ok
      ? { status: 'online', detail: r.ms != null ? `${r.ms} ms` : undefined }
      : { status: 'offline', detail: r?.error || 'unreachable' }
  }

  const refreshServers = useCallback(
    () => probeServers(servers.map((s) => ({ key: s.alias, fn: checkServer(s) }))),
    [servers, probeServers]
  )

  // Auto-probe once per dataset — keyed on a stable signature string, NOT array identity,
  // so a probe's setState can't re-trigger the effect (avoids the checking→online loop).
  const serverSig = useMemo(() => servers.map((s) => s.alias).join('|'), [servers])
  useEffect(() => {
    if (servers.length) refreshServers()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverSig])

  // Live drill-down: ask the engine what's actually deployed on this server (SSH).
  const loadDeployments = useCallback(async (alias) => {
    setSelected(alias)
    setDeps({ loading: true, apps: null, error: null })
    try {
      const res = await ip().ops.run({ op: 'discover', params: { server: alias } })
      if (res.status !== 'success') {
        setDeps({ loading: false, apps: null, error: res.error || res.parseError || 'Discovery failed.' })
        return
      }
      const data = res.data
      const entry = Array.isArray(data) ? (data.find((e) => e.server === alias) ?? data[0]) : null
      setDeps({ loading: false, apps: entry?.apps ?? [], error: null })
    } catch (e) {
      setDeps({ loading: false, apps: null, error: friendlyError(e) })
    }
  }, [])

  function refreshAll() {
    if (servers.length) refreshServers()
    if (selected) loadDeployments(selected)
  }

  const selectedServer = servers.find((s) => s.alias === selected)

  return (
    <>
      <PageHeader
        title="Dashboard"
        subtitle="Your servers and what's running on them. Reachability is read-only (TCP)."
        action={
          servers.length > 0 ? (
            <RunButton variant="outlined" startIcon={<RefreshRoundedIcon />} onClick={refreshAll}>
              Refresh
            </RunButton>
          ) : null
        }
      />

      {servers.length === 0 ? (
        <EmptyState
          icon={<StorageRoundedIcon />}
          title="No servers yet"
          message="Add a server to start deploying. Its reachability and deployments will show up here."
          action={<RunButton variant="contained" onClick={() => goTo('servers')}>Add a server</RunButton>}
        />
      ) : (
        <>
          <Typography variant="overline" sx={{ display: 'block', mb: 1 }}>
            Servers
          </Typography>
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
              gap: 2,
              mb: 3
            }}
          >
            {servers.map((s) => {
              const st = serverStatus[s.alias] || { status: 'checking' }
              const active = s.alias === selected
              return (
                <Box
                  key={s.alias}
                  onClick={() => loadDeployments(s.alias)}
                  sx={{
                    border: active ? '1.5px solid' : '1px solid',
                    borderColor: active ? 'primary.main' : 'divider',
                    borderRadius: 2.5,
                    bgcolor: 'background.paper',
                    p: 2,
                    cursor: 'pointer',
                    transition: 'border-color 120ms ease, background-color 120ms ease',
                    '&:hover': { borderColor: active ? 'primary.main' : 'rgba(17,24,39,0.22)' }
                  }}
                >
                  <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1}>
                    <Stack direction="row" alignItems="center" spacing={1} sx={{ minWidth: 0 }}>
                      <StorageRoundedIcon sx={{ fontSize: 18, color: 'primary.main', flexShrink: 0 }} />
                      <Typography variant="body1" fontWeight={700} noWrap>
                        {s.alias}
                      </Typography>
                    </Stack>
                    <StatusBadge status={st.status} detail={st.detail} />
                  </Stack>
                  {s.name && (
                    <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block', mt: 0.5 }}>
                      {s.name}
                    </Typography>
                  )}
                  <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mt: 1.25 }}>
                    <Typography variant="body2" sx={{ fontFamily: monoFont, color: 'text.secondary' }} noWrap>
                      {s.host}{s.port && s.port !== 22 ? `:${s.port}` : ''}
                    </Typography>
                    <Stack direction="row" alignItems="center" spacing={0.25} sx={{ color: active ? 'primary.main' : 'text.disabled' }}>
                      <Typography variant="caption" fontWeight={600}>
                        {active ? 'Viewing' : 'View deployments'}
                      </Typography>
                      <ChevronRightRoundedIcon sx={{ fontSize: 16 }} />
                    </Stack>
                  </Stack>
                </Box>
              )
            })}
          </Box>

          {selected && (
            <SectionCard
              emphasis
              title={`Deployments on ${selected}`}
              subtitle={selectedServer ? `${selectedServer.user}@${selectedServer.host}` : undefined}
              action={
                <Tooltip title="Re-scan this server">
                  <span>
                    <IconButton size="small" disabled={deps.loading} onClick={() => loadDeployments(selected)}>
                      <RefreshRoundedIcon fontSize="small" />
                    </IconButton>
                  </span>
                </Tooltip>
              }
            >
              {deps.loading ? (
                <Stack direction="row" alignItems="center" spacing={1.5} sx={{ py: 3, px: 1 }}>
                  <CircularProgress size={18} />
                  <Typography variant="body2" color="text.secondary">
                    Connecting to {selected} and scanning deployments…
                  </Typography>
                </Stack>
              ) : deps.error ? (
                <Alert severity="error">{deps.error}</Alert>
              ) : deps.apps && deps.apps.length > 0 ? (
                <ListPanel>
                  {deps.apps.map((a, i) => {
                    const h = appHealth(a)
                    const url = domainToUrl(a.domain)
                    return (
                      <ListRow
                        key={a.app}
                        last={i === deps.apps.length - 1}
                        right={<StatusBadge status={h.status} label={h.label} />}
                      >
                        <Stack direction="row" alignItems="center" spacing={1} sx={{ minWidth: 0 }}>
                          <Typography variant="body2" fontWeight={700} noWrap>
                            {a.app}
                          </Typography>
                          {a.type && a.type !== 'unknown' && (
                            <Chip size="small" color={typeColor[a.type] || 'default'} variant="outlined" label={a.type} />
                          )}
                        </Stack>
                        {a.domain && (
                          <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block', mt: 0.25 }}>
                            {url ? (
                              <Link href={url} target="_blank" rel="noreferrer" underline="hover" color="inherit">
                                {a.domain}
                                <OpenInNewRoundedIcon sx={{ fontSize: 11, ml: 0.4, verticalAlign: 'middle' }} />
                              </Link>
                            ) : (
                              a.domain
                            )}
                          </Typography>
                        )}
                      </ListRow>
                    )
                  })}
                </ListPanel>
              ) : (
                <Typography variant="body2" color="text.secondary" sx={{ py: 2, px: 1 }}>
                  No deployments found on {selected}.
                </Typography>
              )}
            </SectionCard>
          )}
        </>
      )}
    </>
  )
}
