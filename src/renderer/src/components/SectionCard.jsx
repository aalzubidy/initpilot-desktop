import Box from '@mui/material/Box'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'

// Minimal hairline panel — flat (no shadow), 1px border, roomy padding.
// Optional quiet overline title with a right-aligned action slot.
// `emphasis` gives the panel a stronger border + a divider rule under the header,
// so a titled group reads as a clearly bounded container (e.g. Dashboard sections).
export default function SectionCard({ title, subtitle, action, emphasis, children, sx, contentSx }) {
  const hasHeader = title || action
  return (
    <Box
      sx={{
        border: emphasis ? '1.5px solid' : '1px solid',
        borderColor: emphasis ? 'rgba(17,24,39,0.22)' : 'divider',
        borderRadius: 2.5,
        bgcolor: 'background.paper',
        p: 2.5,
        mb: 2.5,
        ...sx
      }}
    >
      {hasHeader && (
        <Stack
          direction="row"
          alignItems="flex-start"
          justifyContent="space-between"
          spacing={2}
          sx={{
            mb: children ? 2 : 0,
            ...(emphasis && children
              ? { pb: 1.5, borderBottom: '1px solid', borderColor: 'divider' }
              : {})
          }}
        >
          <Box sx={{ minWidth: 0 }}>
            {title && (
              <Typography variant="overline" sx={{ display: 'block', lineHeight: 1.6 }}>
                {title}
              </Typography>
            )}
            {subtitle && (
              <Typography variant="body2" color="text.secondary">
                {subtitle}
              </Typography>
            )}
          </Box>
          {action && <Box sx={{ flexShrink: 0 }}>{action}</Box>}
        </Stack>
      )}
      <Box sx={contentSx}>{children}</Box>
    </Box>
  )
}
