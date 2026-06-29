import { useMemo, useState } from 'react'
import Box from '@mui/material/Box'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import MenuItem from '@mui/material/MenuItem'
import Typography from '@mui/material/Typography'
import Divider from '@mui/material/Divider'
import Button from '@mui/material/Button'
import Alert from '@mui/material/Alert'
import { fieldsForType, emptyDeployment } from '../schema/deploymentSchema.js'
import { StringListField, KvListField, FilePairsField } from './ArrayFields.jsx'
import JsonView from './JsonView.jsx'
import PasswordField from './PasswordField.jsx'

const KEY_RE = /^[A-Za-z0-9._-]+$/

export default function DeploymentForm({ initialName, initial, hasToken, onSave, onCancel }) {
  const isNew = !initialName
  const [name, setName] = useState(initialName || '')
  const [rec, setRec] = useState(() => ({ ...emptyDeployment(), ...(initial || {}) }))
  const [token, setToken] = useState('')
  const [err, setErr] = useState('')

  const fields = useMemo(() => fieldsForType(rec.type), [rec.type])
  const setField = (k, v) => setRec((r) => ({ ...r, [k]: v }))

  const cleaned = useMemo(() => clean(rec, rec.type), [rec])
  const preview = useMemo(() => {
    const p = { ...cleaned }
    if (token) p.github_token = '••••••••'
    else if (hasToken) p.github_token = '•••••••• (saved)'
    return p
  }, [cleaned, token, hasToken])

  function save() {
    setErr('')
    if (!KEY_RE.test(name)) return setErr('Name must be letters, numbers, dot, dash or underscore.')
    if (!rec.repo) return setErr('Repo is required.')
    if (!rec.domain) return setErr('Domain is required.')
    if (rec.type === 'backend' && !cleaned.port) return setErr('Port is required for backend apps.')
    onSave(name, cleaned, token ? token : undefined)
  }

  return (
    <Stack spacing={2.5} sx={{ pt: 1 }}>
      <Stack direction={{ xs: 'column', md: 'row' }} spacing={3}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Stack spacing={2}>
            {err && <Alert severity="error">{err}</Alert>}

            <TextField
              label="App name (key)"
              size="small"
              value={name}
              disabled={!isNew}
              onChange={(e) => setName(e.target.value)}
              helperText={isNew ? 'Unique identifier; used in all commands.' : 'Cannot be renamed.'}
            />

            {fields.map((f) => (
              <ScalarOrArray key={f.key} field={f} value={rec[f.key]} onChange={(v) => setField(f.key, v)} />
            ))}

            <Divider />
            <PasswordField
              label="GitHub token (PAT)"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder={hasToken ? 'leave blank to keep saved token' : 'for private repos'}
              helperText="Stored encrypted in the vault — never written to config.json."
            />
          </Stack>
        </Box>

        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography variant="subtitle2" gutterBottom>
            deployments.json preview (secrets masked)
          </Typography>
          <JsonView data={preview} maxHeight={560} />
        </Box>
      </Stack>

      <Stack direction="row" spacing={1} justifyContent="flex-end">
        <Button onClick={onCancel}>Cancel</Button>
        <Button variant="contained" onClick={save}>Save</Button>
      </Stack>
    </Stack>
  )
}

function ScalarOrArray({ field, value, onChange }) {
  switch (field.type) {
    case 'select':
      return (
        <TextField select size="small" label={label(field)} value={value ?? ''} helperText={field.help}
          onChange={(e) => onChange(e.target.value)}>
          {field.options.map((o) => (
            <MenuItem key={o} value={o}>{o}</MenuItem>
          ))}
        </TextField>
      )
    case 'number':
      return (
        <TextField size="small" type="number" label={label(field)} value={value ?? ''} helperText={field.help}
          placeholder={field.placeholder} onChange={(e) => onChange(e.target.value)} />
      )
    case 'stringList':
      return <StringListField label={label(field)} help={field.help} value={value || []} onChange={onChange} placeholder={field.placeholder} />
    case 'kvList':
      return <KvListField label={label(field)} help={field.help} value={value || []} onChange={onChange} />
    case 'filePairs':
      return <FilePairsField label={label(field)} help={field.help} value={value || []} onChange={onChange} />
    default:
      return (
        <TextField size="small" label={label(field)} value={value ?? ''} helperText={field.help}
          placeholder={field.placeholder} onChange={(e) => onChange(e.target.value)} />
      )
  }
}

const label = (f) => (f.required ? `${f.label} *` : f.label)

// Drop empties; coerce number fields; keep the engine's expected field names.
function clean(rec, type) {
  const fields = fieldsForType(type)
  const out = {}
  for (const f of fields) {
    let v = rec[f.key]
    if (v == null || v === '') continue
    if (f.type === 'number') {
      const n = Number(v)
      if (!Number.isNaN(n)) out[f.key] = n
      continue
    }
    if (Array.isArray(v)) {
      if (f.type === 'filePairs') v = v.filter((p) => p && (p.source || p.destination))
      else v = v.filter((s) => s !== '' && s != null)
      if (v.length) out[f.key] = v
      continue
    }
    out[f.key] = v
  }
  return out
}
