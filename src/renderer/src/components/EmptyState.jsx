import Box from '@mui/material/Box'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'

// Friendly empty placeholder — icon + message + optional action (e.g. an Add button).
export default function EmptyState({ icon, title, message, action, sx }) {
  return (
    <Stack alignItems="center" spacing={1.25} sx={{ py: 6, px: 2, textAlign: 'center', ...sx }}>
      {icon && (
        <Box
          sx={{
            color: 'text.disabled',
            display: 'flex',
            '& svg': { fontSize: 44 }
          }}
        >
          {icon}
        </Box>
      )}
      {title && (
        <Typography variant="subtitle1" fontWeight={700}>
          {title}
        </Typography>
      )}
      {message && (
        <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 360 }}>
          {message}
        </Typography>
      )}
      {action && <Box sx={{ mt: 1 }}>{action}</Box>}
    </Stack>
  )
}
