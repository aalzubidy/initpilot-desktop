import { useState } from 'react'
import Box from '@mui/material/Box'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import Chip from '@mui/material/Chip'
import Button from '@mui/material/Button'
import Link from '@mui/material/Link'
import Collapse from '@mui/material/Collapse'
import CheckCircleRoundedIcon from '@mui/icons-material/CheckCircleRounded'
import ErrorRoundedIcon from '@mui/icons-material/ErrorRounded'
import InfoRoundedIcon from '@mui/icons-material/InfoRounded'
import WarningRoundedIcon from '@mui/icons-material/WarningRounded'
import CodeRoundedIcon from '@mui/icons-material/CodeRounded'
import OpenInNewRoundedIcon from '@mui/icons-material/OpenInNewRounded'
import JsonView from './JsonView.jsx'
import { formatResult } from '../lib/resultFormatters.js'
import { monoFont } from '../theme.js'

const ICONS = {
  success: CheckCircleRoundedIcon,
  error: ErrorRoundedIcon,
  warning: WarningRoundedIcon,
  info: InfoRoundedIcon
}

// The default renderer for any op result. Shows a designed summary card
// (status header + facts grid + chips + links) with a "View raw" toggle.
export default function ResultView({ result, defaultRaw = false }) {
  const [showRaw, setShowRaw] = useState(defaultRaw)
  if (!result) return null

  const d = formatResult(result)
  const severity = d.severity || 'success'
  const Icon = ICONS[severity] || InfoRoundedIcon
  // On failure, the tiny parse object (result.result) hides the real reason — show the
  // captured engine output so the failure is diagnosable inline, not only in History.
  const rawData =
    result.status !== 'success'
      ? {
          error: result.error,
          exitCode: result.exitCode,
          stderr: result.stderr,
          stdout: result.stdout,
          result: result.result
        }
      : result.data !== undefined
        ? result.data
        : result.result ?? result.error ?? result

  const tint = {
    success: 'success.main',
    error: 'error.main',
    warning: 'warning.main',
    info: 'info.main'
  }[severity]

  return (
    <Box
      sx={{
        border: '1px solid',
        borderColor: 'divider',
        borderRadius: 2.5,
        bgcolor: 'background.paper',
        p: 2.5
      }}
    >
      <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1}>
        <Stack direction="row" alignItems="center" spacing={1}>
          <Box sx={{ color: tint, display: 'flex' }}>
            <Icon fontSize="small" />
          </Box>
          <Typography variant="subtitle1" fontWeight={700}>
            {d.title}
          </Typography>
          {d.exitCode != null && d.exitCode !== 0 && (
            <Chip size="small" color="error" variant="outlined" label={`exit ${d.exitCode}`} />
          )}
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

      {d.note && (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1, whiteSpace: 'pre-wrap' }}>
          {d.note}
        </Typography>
      )}

      {d.facts?.length > 0 && (
        <Box
          sx={{
            mt: 1.5,
            display: 'grid',
            gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))' },
            gap: 1
          }}
        >
          {d.facts.map((f, i) => (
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
      )}

      {d.chips?.length > 0 && (
        <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap sx={{ mt: 1.5 }}>
          {d.chips.map((c, i) => (
            <Chip key={i} size="small" label={c.label} color={c.color || 'default'} variant={c.color && c.color !== 'default' ? 'filled' : 'outlined'} />
          ))}
        </Stack>
      )}

      {d.links?.length > 0 && (
        <Stack direction="row" spacing={1} sx={{ mt: 1.5 }} flexWrap="wrap" useFlexGap>
          {d.links.map((l, i) => (
            <Button
              key={i}
              size="small"
              variant="outlined"
              component={Link}
              href={l.href}
              target="_blank"
              rel="noreferrer"
              endIcon={<OpenInNewRoundedIcon fontSize="small" />}
            >
              {l.label}
            </Button>
          ))}
        </Stack>
      )}

      <Collapse in={showRaw} unmountOnExit>
        <Box sx={{ mt: 1.5 }}>
          <JsonView data={rawData} />
        </Box>
      </Collapse>
    </Box>
  )
}
