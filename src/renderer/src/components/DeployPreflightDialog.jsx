import CircularProgress from '@mui/material/CircularProgress'
import Dialog from '@mui/material/Dialog'
import DialogTitle from '@mui/material/DialogTitle'
import DialogContent from '@mui/material/DialogContent'
import DialogActions from '@mui/material/DialogActions'
import Button from '@mui/material/Button'
import ButtonGroup from '@mui/material/ButtonGroup'
import Box from '@mui/material/Box'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import Alert from '@mui/material/Alert'
import Chip from '@mui/material/Chip'
import Divider from '@mui/material/Divider'

// Pre-deploy preflight dialog. Shown after clicking "Dry run" or "Deploy".
//
// Props:
//   open         boolean
//   mode         'plan' | 'apply'
//   pairs        Array<{ app, server, exists: boolean, checkError?: string }>
//   decisions    Object<`${app}»${server}`, 'override'|'skip'>  (apply only)
//   busy         boolean — true while discover probes are in flight
//   onToggle(key, decision)  — flip Override/Skip for a pairing (apply only)
//   onConfirm()  — user clicked the confirm button
//   onClose()    — user cancelled
export default function DeployPreflightDialog({
  open,
  mode,
  pairs = [],
  decisions = {},
  busy,
  onToggle,
  onConfirm,
  onClose
}) {
  const isApply = mode === 'apply'
  const confirmLabel = isApply ? 'Deploy' : 'Dry run'

  // Categorise for display
  const newPairs = pairs.filter((p) => !p.exists && !p.checkError)
  const existingPairs = pairs.filter((p) => p.exists && !p.checkError)
  const errorPairs = pairs.filter((p) => p.checkError)

  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} maxWidth="sm" fullWidth>
      <DialogTitle>
        {busy ? 'Checking servers…' : isApply ? `Deploy ${pairs.length} pairing${pairs.length === 1 ? '' : 's'}` : `Dry run ${pairs.length} pairing${pairs.length === 1 ? '' : 's'}`}
      </DialogTitle>

      <DialogContent dividers sx={{ p: 0 }}>
        {busy ? (
          <Stack alignItems="center" justifyContent="center" sx={{ py: 5 }} spacing={2}>
            <CircularProgress size={32} />
            <Typography variant="body2" color="text.secondary">
              Running discover on {[...new Set(pairs.map((p) => p.server))].join(', ')}…
            </Typography>
          </Stack>
        ) : (
          <Stack>
            {/* ── New pairings ── */}
            {newPairs.length > 0 && (
              <Box>
                <Box sx={{ px: 2.5, py: 1.5, bgcolor: 'action.hover' }}>
                  <Typography variant="caption" fontWeight={600} color="text.secondary" sx={{ textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                    New &mdash; will deploy
                  </Typography>
                </Box>
                {newPairs.map((p, i) => (
                  <PairRow key={`${p.app}»${p.server}`} p={p} last={i === newPairs.length - 1 && existingPairs.length === 0 && errorPairs.length === 0}>
                    <Chip label="New" size="small" color="success" variant="outlined" />
                  </PairRow>
                ))}
              </Box>
            )}

            {/* ── Existing pairings ── */}
            {existingPairs.length > 0 && (
              <Box>
                {newPairs.length > 0 && <Divider />}
                <Box sx={{ px: 2.5, py: 1.5, bgcolor: 'action.hover' }}>
                  <Typography variant="caption" fontWeight={600} color="text.secondary" sx={{ textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                    Already deployed
                  </Typography>
                </Box>
                {existingPairs.map((p, i) => {
                  const key = `${p.app}»${p.server}`
                  const decision = decisions[key] ?? 'skip'
                  return (
                    <PairRow key={key} p={p} last={i === existingPairs.length - 1 && errorPairs.length === 0}>
                      {isApply ? (
                        <ButtonGroup size="small" disableElevation>
                          <Button
                            variant={decision === 'override' ? 'contained' : 'outlined'}
                            color="error"
                            onClick={() => onToggle(key, 'override')}
                          >
                            Override
                          </Button>
                          <Button
                            variant={decision === 'skip' ? 'contained' : 'outlined'}
                            color="inherit"
                            onClick={() => onToggle(key, 'skip')}
                          >
                            Skip
                          </Button>
                        </ButtonGroup>
                      ) : (
                        <Chip label="Will plan" size="small" variant="outlined" />
                      )}
                    </PairRow>
                  )
                })}
                {isApply && (
                  <Box sx={{ px: 2.5, pb: 1.5 }}>
                    <Typography variant="caption" color="text.secondary">
                      <strong>Override</strong> deletes the app from the server, then redeploys it fresh. <strong>Skip</strong> leaves it untouched.
                    </Typography>
                  </Box>
                )}
              </Box>
            )}

            {/* ── Check-error pairings ── */}
            {errorPairs.length > 0 && (
              <Box>
                {(newPairs.length > 0 || existingPairs.length > 0) && <Divider />}
                <Box sx={{ px: 2.5, py: 1.5 }}>
                  <Alert severity="warning" sx={{ mb: errorPairs.length > 0 ? 1 : 0 }}>
                    Could not reach {errorPairs.length === 1 ? 'one server' : `${errorPairs.length} servers`} to check existing deployments. These pairings will proceed normally.
                  </Alert>
                  {errorPairs.map((p, i) => (
                    <PairRow key={`${p.app}»${p.server}`} p={p} last={i === errorPairs.length - 1}>
                      <Chip label="Unknown" size="small" variant="outlined" color="warning" />
                    </PairRow>
                  ))}
                </Box>
              </Box>
            )}
          </Stack>
        )}
      </DialogContent>

      <DialogActions>
        <Button onClick={onClose} disabled={busy}>Cancel</Button>
        <Button onClick={onConfirm} variant="contained" disabled={busy}>
          {confirmLabel}
        </Button>
      </DialogActions>
    </Dialog>
  )
}

// A single app → server row inside the dialog.
function PairRow({ p, last, children }) {
  return (
    <Stack
      direction="row"
      alignItems="center"
      spacing={1.5}
      sx={{
        px: 2.5,
        py: 1.25,
        borderBottom: last ? 'none' : '1px solid',
        borderColor: 'divider'
      }}
    >
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="body2" fontWeight={600} noWrap>
          {p.app}{' '}
          <Box component="span" sx={{ color: 'text.disabled' }}>&rarr;</Box>{' '}
          {p.server}
        </Typography>
        {p.checkError && (
          <Typography variant="caption" color="warning.main" noWrap sx={{ display: 'block' }}>
            {p.checkError}
          </Typography>
        )}
      </Box>
      {children}
    </Stack>
  )
}
