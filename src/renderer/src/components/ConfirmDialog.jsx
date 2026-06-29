import { useState } from 'react'
import Dialog from '@mui/material/Dialog'
import DialogTitle from '@mui/material/DialogTitle'
import DialogContent from '@mui/material/DialogContent'
import DialogContentText from '@mui/material/DialogContentText'
import DialogActions from '@mui/material/DialogActions'
import Button from '@mui/material/Button'
import TextField from '@mui/material/TextField'

// Confirmation dialog. When `requireText` is set (e.g. the app name for delete /
// rollback), the confirm button stays disabled until it's typed exactly —
// mirroring the engine's `--confirm <app>` guard.
export default function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  confirmColor = 'primary',
  requireText,
  onConfirm,
  onClose
}) {
  const [typed, setTyped] = useState('')
  const matches = !requireText || typed === requireText

  function handleClose() {
    setTyped('')
    onClose()
  }
  function handleConfirm() {
    setTyped('')
    onConfirm()
  }

  return (
    <Dialog open={open} onClose={handleClose} maxWidth="xs" fullWidth>
      <DialogTitle>{title}</DialogTitle>
      <DialogContent>
        {message && (
          <DialogContentText sx={{ mb: requireText ? 2 : 0, whiteSpace: 'pre-line' }}>
            {message}
          </DialogContentText>
        )}
        {requireText && (
          <TextField
            autoFocus
            fullWidth
            size="small"
            label={`Type "${requireText}" to confirm`}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
          />
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={handleClose}>Cancel</Button>
        <Button onClick={handleConfirm} color={confirmColor} variant="contained" disabled={!matches}>
          {confirmLabel}
        </Button>
      </DialogActions>
    </Dialog>
  )
}
