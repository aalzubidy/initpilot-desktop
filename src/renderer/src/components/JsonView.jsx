import Box from '@mui/material/Box'
import { monoFont } from '../theme.js'

// Pretty, scrollable JSON. Used for plan previews and op results.
export default function JsonView({ data, maxHeight = 360 }) {
  return (
    <Box
      component="pre"
      sx={{
        m: 0,
        p: 1.5,
        bgcolor: '#f5f5f5',
        border: '1px solid #e0e0e0',
        borderRadius: 1,
        fontFamily: monoFont,
        fontSize: 12.5,
        lineHeight: 1.5,
        overflow: 'auto',
        maxHeight,
        whiteSpace: 'pre-wrap',
        wordBreak: 'break-word'
      }}
    >
      {typeof data === 'string' ? data : JSON.stringify(data, null, 2)}
    </Box>
  )
}
