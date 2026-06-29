import TextField from '@mui/material/TextField'
import MenuItem from '@mui/material/MenuItem'

// Simple labelled <select> over a list of { value, label } (or strings).
export default function Selector({ label, value, onChange, items, sx, size = 'small', disabled }) {
  const opts = items.map((it) => (typeof it === 'string' ? { value: it, label: it } : it))
  return (
    <TextField
      select
      size={size}
      label={label}
      value={value || ''}
      onChange={(e) => onChange(e.target.value)}
      sx={{ minWidth: 200, ...sx }}
      disabled={disabled}
    >
      {opts.length === 0 && <MenuItem value="" disabled>none configured</MenuItem>}
      {opts.map((o) => (
        <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>
      ))}
    </TextField>
  )
}
