import { useEffect, useState } from 'react'
import Box from '@mui/material/Box'
import AppBar from '@mui/material/AppBar'
import Toolbar from '@mui/material/Toolbar'
import Typography from '@mui/material/Typography'
import Tabs from '@mui/material/Tabs'
import Tab from '@mui/material/Tab'
import Button from '@mui/material/Button'
import Chip from '@mui/material/Chip'
import CircularProgress from '@mui/material/CircularProgress'
import Stack from '@mui/material/Stack'
import Tooltip from '@mui/material/Tooltip'
import RocketLaunchIcon from '@mui/icons-material/RocketLaunch'
import LockOutlinedIcon from '@mui/icons-material/LockOutlined'

import { ip } from './api.js'
import { useStore } from './store.js'
import Toaster from './components/Toaster.jsx'
import VaultGate from './screens/VaultGate.jsx'
import Dashboard from './screens/Dashboard.jsx'
import Servers from './screens/Servers.jsx'
import Deployments from './screens/Deployments.jsx'
import Deploy from './screens/Deploy.jsx'
import DeploymentsHistory from './screens/DeploymentsHistory.jsx'
import Manage from './screens/Manage.jsx'
import Dns from './screens/Dns.jsx'
import GithubCi from './screens/GithubCi.jsx'

const NAV = [
  { key: 'dashboard', label: 'Dashboard', el: Dashboard },
  { key: 'servers', label: 'Servers', el: Servers },
  { key: 'deployments', label: 'Applications', el: Deployments },
  { key: 'deploy', label: 'Deploy', el: Deploy },
  { key: 'history', label: 'History', el: DeploymentsHistory },
  { key: 'manage', label: 'Manage', el: Manage },
  { key: 'dns', label: 'DNS', el: Dns },
  { key: 'github', label: 'GitHub CI', el: GithubCi }
]

export default function App() {
  const ready = useStore((s) => s.ready)
  const vault = useStore((s) => s.vault)
  const queue = useStore((s) => s.queue)
  const engine = useStore((s) => s.engine)
  const backend = useStore((s) => s.backend)
  const bootstrap = useStore((s) => s.bootstrap)
  const setQueue = useStore((s) => s.setQueue)
  const refreshVault = useStore((s) => s.refreshVault)
  const lock = useStore((s) => s.lock)

  const [screen, setScreen] = useState('dashboard')

  useEffect(() => {
    bootstrap()
    const offQ = ip().events.onQueueState((q) => setQueue(q))
    const offL = ip().events.onVaultLocked(() => refreshVault())
    return () => {
      offQ()
      offL()
    }
  }, [bootstrap, setQueue, refreshVault])

  if (!ready) {
    return (
      <Box sx={{ display: 'flex', minHeight: '100vh', alignItems: 'center', justifyContent: 'center' }}>
        <CircularProgress color="primary" />
      </Box>
    )
  }

  if (!vault.unlocked) return <VaultGate />

  const Current = NAV.find((n) => n.key === screen)?.el ?? Dashboard

  return (
    <Box sx={{ minHeight: '100vh', bgcolor: 'background.default' }}>
      <AppBar position="sticky">
        <Toolbar variant="dense" sx={{ gap: 1.5, minHeight: 56 }}>
          <Stack direction="row" alignItems="center" spacing={1} sx={{ mr: 1 }}>
            <RocketLaunchIcon sx={{ color: 'primary.main', fontSize: 22 }} />
            <Typography variant="h6" sx={{ fontSize: 17, letterSpacing: '-0.02em' }}>
              InitPilot
            </Typography>
          </Stack>

          <Tabs
            value={screen}
            onChange={(_e, v) => setScreen(v)}
            variant="scrollable"
            scrollButtons="auto"
            sx={{ flexGrow: 1, minHeight: 56, '& .MuiTabs-flexContainer': { height: 56 } }}
          >
            {NAV.map((n) => (
              <Tab key={n.key} value={n.key} label={n.label} disableRipple />
            ))}
          </Tabs>

          {queue.busy && (
            <Chip
              size="small"
              color="warning"
              variant="outlined"
              icon={<CircularProgress size={11} thickness={6} color="inherit" />}
              label={queue.current || 'running'}
            />
          )}
          <Tooltip title={`backend ${backend?.id ?? '…'} · engine ${String(engine).slice(0, 8)}`}>
            <Chip size="small" variant="outlined" label={backend?.id ?? '…'} sx={{ color: 'text.secondary' }} />
          </Tooltip>
          <Tooltip title="Lock the vault">
            <Button size="small" variant="outlined" startIcon={<LockOutlinedIcon />} onClick={lock}>
              Lock
            </Button>
          </Tooltip>
        </Toolbar>
      </AppBar>

      <Box component="main" sx={{ px: { xs: 2, sm: 3, md: 4 }, py: 4 }}>
        <Current goTo={setScreen} />
      </Box>
      <Toaster />
    </Box>
  )
}
