import { useState } from 'react'
import Box from '@mui/material/Box'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import Alert from '@mui/material/Alert'
import FormControlLabel from '@mui/material/FormControlLabel'
import Checkbox from '@mui/material/Checkbox'
import RocketLaunchIcon from '@mui/icons-material/RocketLaunch'
import LockIcon from '@mui/icons-material/Lock'
import { useStore } from '../store.js'
import RunButton from '../components/RunButton.jsx'
import PasswordField from '../components/PasswordField.jsx'
import { friendlyError } from '../lib/errors.js'

// Gate shown whenever the vault is locked. First run = create (with confirm);
// thereafter = unlock. Blocks the rest of the app.
export default function VaultGate() {
  const vault = useStore((s) => s.vault)
  const unlock = useStore((s) => s.unlock)
  const initVault = useStore((s) => s.initVault)
  const firstRun = !vault.exists

  const [pw, setPw] = useState('')
  const [confirm, setConfirm] = useState('')
  const [remember, setRemember] = useState(false)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  const canRemember = vault.rememberAvailable

  async function submit(e) {
    e.preventDefault()
    setErr('')
    if (firstRun && pw !== confirm) {
      setErr('Passwords do not match')
      return
    }
    setBusy(true)
    try {
      if (firstRun) await initVault(pw, remember)
      else await unlock(pw, remember)
    } catch (e2) {
      setErr(friendlyError(e2))
    } finally {
      setBusy(false)
      setPw('')
      setConfirm('')
    }
  }

  return (
    <Box
      sx={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        bgcolor: 'background.default'
      }}
    >
      <Paper
        elevation={8}
        sx={{ p: 4, width: 400, borderRadius: 3, border: '1px solid', borderColor: 'divider' }}
        component="form"
        onSubmit={submit}
      >
        <Stack spacing={2.5} alignItems="center">
          <Stack
            alignItems="center"
            justifyContent="center"
            sx={{
              width: 56,
              height: 56,
              borderRadius: '50%',
              bgcolor: 'primary.main',
              color: 'common.white'
            }}
          >
            <RocketLaunchIcon sx={{ fontSize: 28 }} />
          </Stack>
          <Box sx={{ textAlign: 'center' }}>
            <Typography variant="h6">{firstRun ? 'Create your vault' : 'Unlock InitPilot'}</Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
              {firstRun
                ? 'Choose a master password. It encrypts your SSH passwords and tokens and is never stored — there is no recovery if you forget it.'
                : 'Enter your master password to decrypt your saved secrets.'}
            </Typography>
          </Box>

          {err && <Alert severity="error" sx={{ width: '100%' }}>{err}</Alert>}

          <PasswordField
            autoFocus
            fullWidth
            label="Master password"
            value={pw}
            onChange={(e) => setPw(e.target.value)}
          />
          {firstRun && (
            <PasswordField
              fullWidth
              label="Confirm master password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
          )}

          {canRemember && (
            <FormControlLabel
              sx={{ alignSelf: 'flex-start' }}
              control={<Checkbox checked={remember} onChange={(e) => setRemember(e.target.checked)} />}
              label={
                vault.rememberStrong === false
                  ? 'Remember on this device (weak keyring — not recommended)'
                  : 'Remember on this device'
              }
            />
          )}

          <RunButton
            type="submit"
            fullWidth
            variant="contained"
            size="large"
            loading={busy}
            disabled={!pw}
            startIcon={firstRun ? null : <LockIcon />}
          >
            {firstRun ? 'Create vault' : 'Unlock'}
          </RunButton>
        </Stack>
      </Paper>
    </Box>
  )
}
