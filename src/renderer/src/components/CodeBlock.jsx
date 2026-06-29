import { useState } from 'react'
import Box from '@mui/material/Box'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import IconButton from '@mui/material/IconButton'
import Tooltip from '@mui/material/Tooltip'
import ContentCopyRoundedIcon from '@mui/icons-material/ContentCopyRounded'
import CheckRoundedIcon from '@mui/icons-material/CheckRounded'
import { monoFont } from '../theme.js'

// A bordered, scrollable monospace block for showing generated text (YAML,
// markdown, etc.) cleanly instead of dumping it inside raw JSON. Optional
// caption header and a copy button.
export default function CodeBlock({ text, caption, maxHeight = 360 }) {
  const [copied, setCopied] = useState(false)
  const value = typeof text === 'string' ? text : String(text ?? '')

  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      setTimeout(() => setCopied(false), 1200)
    } catch {
      /* clipboard may be unavailable; ignore */
    }
  }

  return (
    <Box sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 2, overflow: 'hidden' }}>
      {(caption || true) && (
        <Stack
          direction="row"
          alignItems="center"
          justifyContent="space-between"
          sx={{ px: 1.5, py: 0.75, borderBottom: '1px solid', borderColor: 'divider', bgcolor: 'rgba(17,24,39,0.02)' }}
        >
          <Typography variant="caption" sx={{ fontWeight: 700, color: 'text.secondary', letterSpacing: '0.04em' }}>
            {caption}
          </Typography>
          <Tooltip title={copied ? 'Copied' : 'Copy'}>
            <IconButton size="small" onClick={copy} sx={{ p: 0.5 }}>
              {copied ? (
                <CheckRoundedIcon sx={{ fontSize: 15, color: 'success.main' }} />
              ) : (
                <ContentCopyRoundedIcon sx={{ fontSize: 15, color: 'text.disabled' }} />
              )}
            </IconButton>
          </Tooltip>
        </Stack>
      )}
      <Box
        component="pre"
        sx={{
          m: 0,
          p: 1.5,
          maxHeight,
          overflow: 'auto',
          fontFamily: monoFont,
          fontSize: 12.5,
          lineHeight: 1.55,
          color: 'text.primary',
          whiteSpace: 'pre',
          tabSize: 2
        }}
      >
        {value}
      </Box>
    </Box>
  )
}
