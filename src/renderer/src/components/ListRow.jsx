import Box from '@mui/material/Box'
import Stack from '@mui/material/Stack'

// A single hairline row: leading content (left) and trailing content (right),
// with a divider underneath and a subtle hover tint. The minimal-language
// replacement for boxed table rows / cards. `last` drops the bottom border.
export default function ListRow({ children, right, onClick, last, sx }) {
  return (
    <Stack
      direction="row"
      alignItems="center"
      justifyContent="space-between"
      spacing={2}
      onClick={onClick}
      sx={{
        px: 2,
        py: 1.75,
        borderBottom: last ? 'none' : '1px solid',
        borderColor: 'divider',
        cursor: onClick ? 'pointer' : 'default',
        transition: 'background-color 120ms ease',
        '&:hover': { backgroundColor: onClick ? 'rgba(17,24,39,0.025)' : 'transparent' },
        ...sx
      }}
    >
      <Box sx={{ minWidth: 0, flexGrow: 1 }}>{children}</Box>
      {right != null && <Box sx={{ flexShrink: 0 }}>{right}</Box>}
    </Stack>
  )
}

// A flat hairline container that wraps a set of ListRows.
export function ListPanel({ children, sx }) {
  return (
    <Box
      sx={{
        border: '1px solid',
        borderColor: 'divider',
        borderRadius: 2.5,
        bgcolor: 'background.paper',
        overflow: 'hidden',
        ...sx
      }}
    >
      {children}
    </Box>
  )
}
