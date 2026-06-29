import { useForm, Controller } from 'react-hook-form'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import MenuItem from '@mui/material/MenuItem'
import Button from '@mui/material/Button'
import Alert from '@mui/material/Alert'
import { useState } from 'react'
import PasswordField from './PasswordField.jsx'

const KEY_RE = /^[A-Za-z0-9._-]+$/

export default function ServerForm({ initialAlias, initial, hasPassword, onSave, onCancel }) {
  const isNew = !initialAlias
  const [err, setErr] = useState('')
  const { control, handleSubmit, watch } = useForm({
    defaultValues: {
      alias: initialAlias || '',
      name: initial?.name || '',
      host: initial?.host || '',
      port: initial?.port ?? 22,
      user: initial?.user || '',
      auth: initial?.auth || 'key',
      key_path: initial?.key_path || '~/.ssh/id_ed25519',
      password: ''
    }
  })
  const auth = watch('auth')

  async function submit(v) {
    setErr('')
    if (!KEY_RE.test(v.alias)) return setErr('Alias must be letters, numbers, dot, dash or underscore.')
    if (!v.host) return setErr('Host is required.')
    if (!v.user) return setErr('User is required.')
    if (v.auth === 'password' && !v.password && !hasPassword)
      return setErr('SSH password is required for password auth.')
    const record = {
      name: v.name || undefined,
      host: v.host,
      port: Number(v.port) || 22,
      user: v.user,
      auth: v.auth,
      ...(v.auth === 'key' ? { key_path: v.key_path } : {})
    }
    const password = v.auth === 'password' && v.password ? v.password : undefined
    onSave(v.alias, record, password)
  }

  const field = (name, label, props = {}) => (
    <Controller
      name={name}
      control={control}
      render={({ field }) => <TextField size="small" label={label} {...field} {...props} />}
    />
  )

  return (
    <Stack component="form" spacing={2} onSubmit={handleSubmit(submit)} sx={{ pt: 1 }}>
      {err && <Alert severity="error">{err}</Alert>}
      {field('alias', 'Alias (key)', { disabled: !isNew, helperText: isNew ? 'Used in all commands.' : 'Cannot be renamed.' })}
      {field('name', 'Label (optional)')}
      {field('host', 'Host')}
      {field('port', 'Port', { type: 'number' })}
      {field('user', 'SSH user')}
      <Controller
        name="auth"
        control={control}
        render={({ field }) => (
          <TextField select size="small" label="Auth" {...field}>
            <MenuItem value="key">SSH key</MenuItem>
            <MenuItem value="password">Password</MenuItem>
          </TextField>
        )}
      />
      {auth === 'key' ? (
        field('key_path', 'Private key path', { helperText: 'Referenced by path — never imported or copied into config.' })
      ) : (
        <Controller
          name="password"
          control={control}
          render={({ field }) => (
            <PasswordField
              label="SSH password"
              placeholder={hasPassword ? 'leave blank to keep saved password' : ''}
              helperText="Stored encrypted in the vault."
              {...field}
            />
          )}
        />
      )}
      <Stack direction="row" spacing={1} justifyContent="flex-end">
        <Button onClick={onCancel}>Cancel</Button>
        <Button type="submit" variant="contained">Save</Button>
      </Stack>
    </Stack>
  )
}
