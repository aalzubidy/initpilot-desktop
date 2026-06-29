import { useEffect, useRef } from 'react'
import Box from '@mui/material/Box'
import { monoFont } from '../theme.js'

// Live engine progress (stderr). Auto-scrolls to the newest line.
export default function OpLogConsole({ lines, maxHeight = 280 }) {
  const endRef = useRef(null)
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [lines])

  if (!lines?.length) return null
  return (
    <Box
      sx={{
        p: 1.5,
        bgcolor: '#1e1e1e',
        color: '#d4d4d4',
        borderRadius: 1,
        fontFamily: monoFont,
        fontSize: 12,
        lineHeight: 1.45,
        overflow: 'auto',
        maxHeight,
        whiteSpace: 'pre-wrap',
        wordBreak: 'break-word'
      }}
    >
      {lines.map((l, i) => (
        <div key={i}>{l}</div>
      ))}
      <div ref={endRef} />
    </Box>
  )
}
