import Box from '@mui/material/Box'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import IconButton from '@mui/material/IconButton'
import Button from '@mui/material/Button'
import Typography from '@mui/material/Typography'
import AddIcon from '@mui/icons-material/Add'
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined'

function FieldShell({ label, help, onAdd, children }) {
  return (
    <Box>
      <Typography variant="subtitle2">{label}</Typography>
      {help && (
        <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1 }}>
          {help}
        </Typography>
      )}
      <Stack spacing={1}>{children}</Stack>
      <Button size="small" startIcon={<AddIcon />} onClick={onAdd} sx={{ mt: 1 }}>
        Add
      </Button>
    </Box>
  )
}

// Array of plain strings (ignore_patterns, ci_extra_paths).
export function StringListField({ label, help, value = [], onChange, placeholder }) {
  const set = (i, v) => onChange(value.map((x, j) => (j === i ? v : x)))
  const remove = (i) => onChange(value.filter((_, j) => j !== i))
  return (
    <FieldShell label={label} help={help} onAdd={() => onChange([...value, ''])}>
      {value.map((v, i) => (
        <Stack key={i} direction="row" spacing={1}>
          <TextField size="small" fullWidth value={v} placeholder={placeholder}
            onChange={(e) => set(i, e.target.value)} />
          <IconButton onClick={() => remove(i)} aria-label="remove"><DeleteOutlineIcon /></IconButton>
        </Stack>
      ))}
    </FieldShell>
  )
}

// Array of "KEY=value" strings (env_vars), edited as two fields per row.
export function KvListField({ label, help, value = [], onChange }) {
  const rows = value.map((s) => {
    const i = s.indexOf('=')
    return i === -1 ? { k: s, v: '' } : { k: s.slice(0, i), v: s.slice(i + 1) }
  })
  const serialize = (rs) => rs.map((r) => `${r.k}=${r.v}`)
  const set = (i, patch) => onChange(serialize(rows.map((r, j) => (j === i ? { ...r, ...patch } : r))))
  const remove = (i) => onChange(serialize(rows.filter((_, j) => j !== i)))
  return (
    <FieldShell label={label} help={help} onAdd={() => onChange([...value, ''])}>
      {rows.map((r, i) => (
        <Stack key={i} direction="row" spacing={1} alignItems="center">
          <TextField size="small" label="KEY" sx={{ flex: 1 }} value={r.k}
            onChange={(e) => set(i, { k: e.target.value })} />
          <Typography>=</Typography>
          <TextField size="small" label="value" sx={{ flex: 2 }} value={r.v}
            onChange={(e) => set(i, { v: e.target.value })} />
          <IconButton onClick={() => remove(i)} aria-label="remove"><DeleteOutlineIcon /></IconButton>
        </Stack>
      ))}
    </FieldShell>
  )
}

// Array of { source, destination } (extra_files).
export function FilePairsField({ label, help, value = [], onChange }) {
  const set = (i, patch) => onChange(value.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  const remove = (i) => onChange(value.filter((_, j) => j !== i))
  return (
    <FieldShell label={label} help={help} onAdd={() => onChange([...value, { source: '', destination: '' }])}>
      {value.map((r, i) => (
        <Stack key={i} direction="row" spacing={1} alignItems="center">
          <TextField size="small" label="source (in repo)" sx={{ flex: 1 }} value={r.source || ''}
            onChange={(e) => set(i, { source: e.target.value })} />
          <Typography>→</Typography>
          <TextField size="small" label="destination (on server)" sx={{ flex: 1 }} value={r.destination || ''}
            onChange={(e) => set(i, { destination: e.target.value })} />
          <IconButton onClick={() => remove(i)} aria-label="remove"><DeleteOutlineIcon /></IconButton>
        </Stack>
      ))}
    </FieldShell>
  )
}
