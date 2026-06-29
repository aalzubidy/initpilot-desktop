import Dialog from '@mui/material/Dialog'
import DialogTitle from '@mui/material/DialogTitle'
import DialogContent from '@mui/material/DialogContent'
import DialogActions from '@mui/material/DialogActions'
import Box from '@mui/material/Box'
import Stack from '@mui/material/Stack'
import Chip from '@mui/material/Chip'
import Button from '@mui/material/Button'
import Typography from '@mui/material/Typography'
import EditIcon from '@mui/icons-material/EditOutlined'
import { monoFont } from '../theme.js'

// Read-only "view this item" dialog: a hairline fact grid plus an optional Edit
// (pen) action and any status/type chips. Shared by Dashboard, Servers and
// Deployments so every row has a consistent inspect → edit flow.
export default function DetailDialog({ open, title, subtitle, facts = [], chips = [], onEdit, onClose }) {
  const shown = facts.filter((f) => f.value != null && f.value !== '')
  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle sx={{ pb: subtitle ? 0.5 : 2 }}>
        {title}
        {subtitle && (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
            {subtitle}
          </Typography>
        )}
      </DialogTitle>
      <DialogContent>
        {chips.length > 0 && (
          <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap sx={{ mb: 2 }}>
            {chips.map((c, i) => (
              <Chip
                key={i}
                size="small"
                label={c.label}
                color={c.color || 'default'}
                variant={c.color && c.color !== 'default' ? 'filled' : 'outlined'}
              />
            ))}
          </Stack>
        )}
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))' },
            gap: 1.5
          }}
        >
          {shown.map((f, i) => (
            <Box key={i} sx={{ minWidth: 0 }}>
              <Typography
                variant="caption"
                color="text.secondary"
                sx={{ display: 'block', textTransform: 'uppercase', letterSpacing: '0.04em', fontWeight: 600 }}
              >
                {f.label}
              </Typography>
              <Typography
                variant="body2"
                sx={{
                  fontFamily: f.mono ? monoFont : undefined,
                  fontWeight: f.mono ? 600 : 500,
                  wordBreak: 'break-word'
                }}
              >
                {f.value}
              </Typography>
            </Box>
          ))}
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Close</Button>
        {onEdit && (
          <Button onClick={onEdit} variant="contained" startIcon={<EditIcon />}>
            Edit
          </Button>
        )}
      </DialogActions>
    </Dialog>
  )
}
