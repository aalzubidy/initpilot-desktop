import Box from '@mui/material/Box'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import CircularProgress from '@mui/material/CircularProgress'

// Colored dot + label for live status. States: checking | online | offline | unknown.
const STATES = {
  checking: { color: 'text.secondary', label: 'Checking' },
  online: { color: 'success.main', label: 'Online' },
  offline: { color: 'error.main', label: 'Offline' },
  unknown: { color: 'text.disabled', label: 'Unknown' }
}

export default function StatusBadge({ status = 'unknown', label, detail }) {
  const s = STATES[status] || STATES.unknown
  return (
    <Stack direction="row" alignItems="center" spacing={0.875}>
      {status === 'checking' ? (
        <CircularProgress size={11} thickness={6} sx={{ color: 'text.disabled' }} />
      ) : (
        <Box
          sx={{
            width: 8,
            height: 8,
            borderRadius: '50%',
            bgcolor: s.color,
            boxShadow: (t) =>
              status === 'online' ? `0 0 0 3px ${t.palette.success.main}22` : 'none',
            flexShrink: 0
          }}
        />
      )}
      <Typography variant="body2" fontWeight={600} sx={{ color: s.color }}>
        {label ?? s.label}
      </Typography>
      {detail && (
        <Typography variant="caption" color="text.secondary" sx={{ ml: 0.25 }}>
          · {detail}
        </Typography>
      )}
    </Stack>
  )
}
