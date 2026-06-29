import { useMemo, useState } from 'react'
import Stack from '@mui/material/Stack'
import Chip from '@mui/material/Chip'
import IconButton from '@mui/material/IconButton'
import Tooltip from '@mui/material/Tooltip'
import Dialog from '@mui/material/Dialog'
import DialogTitle from '@mui/material/DialogTitle'
import DialogContent from '@mui/material/DialogContent'
import Typography from '@mui/material/Typography'
import TextField from '@mui/material/TextField'
import InputAdornment from '@mui/material/InputAdornment'
import EditIcon from '@mui/icons-material/EditOutlined'
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined'
import AddIcon from '@mui/icons-material/Add'
import SearchRoundedIcon from '@mui/icons-material/SearchRounded'
import StorageRoundedIcon from '@mui/icons-material/StorageRounded'
import { ip } from '../api.js'
import { useStore } from '../store.js'
import { useToast } from '../hooks/useToast.js'
import PageHeader from '../components/PageHeader.jsx'
import RunButton from '../components/RunButton.jsx'
import EmptyState from '../components/EmptyState.jsx'
import ListRow, { ListPanel } from '../components/ListRow.jsx'
import ServerForm from '../components/ServerForm.jsx'
import ConfirmDialog from '../components/ConfirmDialog.jsx'
import DetailDialog from '../components/DetailDialog.jsx'

export default function Servers() {
  const servers = useStore((s) => s.servers)
  const refreshConfig = useStore((s) => s.refreshConfig)
  const toast = useToast()
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState(null) // { alias, record, hasPassword } | 'new' | null
  const [detail, setDetail] = useState(null) // { alias, record, hasPassword } | null
  const [del, setDel] = useState(null)
  const [pendingSave, setPendingSave] = useState(null) // { alias, record, password } for edit confirm

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return servers
    return servers.filter((s) =>
      [s.alias, s.name, s.host, s.user, s.auth].filter(Boolean).join(' ').toLowerCase().includes(q)
    )
  }, [servers, query])

  async function openDetail(alias) {
    const record = await ip().servers.get(alias)
    const s = servers.find((x) => x.alias === alias)
    setDetail({ alias, record, hasPassword: s?.hasPassword })
  }

  async function openEdit(alias) {
    const record = await ip().servers.get(alias)
    const s = servers.find((x) => x.alias === alias)
    setDetail(null)
    setEditing({ alias, record, hasPassword: s?.hasPassword })
  }

  // ServerForm always calls this; new items save straight away, edits go through
  // a confirmation step first.
  function requestSave(alias, record, password) {
    if (editing === 'new') return persist(alias, record, password)
    setPendingSave({ alias, record, password })
  }

  async function persist(alias, record, password) {
    await ip().servers.upsert(alias, record, password)
    setEditing(null)
    setPendingSave(null)
    await refreshConfig()
    toast.success(`Server "${alias}" saved`)
  }

  async function remove() {
    const alias = del
    await ip().servers.remove(alias)
    setDel(null)
    await refreshConfig()
    toast.success(`Server "${alias}" removed`)
  }

  const detailFacts = detail && [
    { label: 'Alias', value: detail.alias, mono: true },
    { label: 'Label', value: detail.record?.name },
    { label: 'Host', value: detail.record?.host, mono: true },
    { label: 'Port', value: String(detail.record?.port ?? 22), mono: true },
    { label: 'SSH user', value: detail.record?.user, mono: true },
    { label: 'Auth', value: detail.record?.auth },
    { label: 'Key path', value: detail.record?.auth === 'key' ? detail.record?.key_path : undefined, mono: true },
    {
      label: 'Password',
      value: detail.record?.auth === 'password' ? (detail.hasPassword ? 'saved in vault' : 'not set') : undefined
    }
  ]

  return (
    <>
      <PageHeader
        title="Servers"
        subtitle="SSH connection details for each server. Secrets are stored encrypted in the vault."
        action={
          <RunButton variant="contained" startIcon={<AddIcon />} onClick={() => setEditing('new')}>
            Add server
          </RunButton>
        }
      />

      {servers.length === 0 ? (
        <EmptyState
          icon={<StorageRoundedIcon />}
          title="No servers yet"
          message="Add an SSH server to start deploying."
          action={
            <RunButton variant="contained" startIcon={<AddIcon />} onClick={() => setEditing('new')}>
              Add server
            </RunButton>
          }
        />
      ) : (
        <>
          <TextField
            fullWidth
            size="small"
            placeholder="Search servers by alias, label, host or user…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            sx={{ mb: 2 }}
            InputProps={{
              startAdornment: (
                <InputAdornment position="start">
                  <SearchRoundedIcon fontSize="small" color="disabled" />
                </InputAdornment>
              )
            }}
          />
          {filtered.length === 0 ? (
            <EmptyState icon={<SearchRoundedIcon />} title="No matches" message={`Nothing matches "${query}".`} />
          ) : (
            <ListPanel>
              {filtered.map((s, i) => (
                <ListRow
                  key={s.alias}
                  last={i === filtered.length - 1}
                  onClick={() => openDetail(s.alias)}
                  right={
                    <Stack direction="row" spacing={0.5} alignItems="center">
                      {s.auth === 'password' && !s.hasPassword && (
                        <Chip size="small" color="warning" variant="outlined" label="no password" sx={{ mr: 0.5 }} />
                      )}
                      <Tooltip title="Edit">
                        <IconButton
                          size="small"
                          onClick={(e) => {
                            e.stopPropagation()
                            openEdit(s.alias)
                          }}
                        >
                          <EditIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                      <Tooltip title="Delete">
                        <IconButton
                          size="small"
                          color="error"
                          onClick={(e) => {
                            e.stopPropagation()
                            setDel(s.alias)
                          }}
                        >
                          <DeleteOutlineIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    </Stack>
                  }
                >
                  <Stack direction="row" alignItems="baseline" spacing={1} sx={{ minWidth: 0 }}>
                    <Typography variant="body2" fontWeight={700} noWrap>
                      {s.alias}
                    </Typography>
                    {s.name && (
                      <Typography variant="caption" color="text.secondary" noWrap>
                        {s.name}
                      </Typography>
                    )}
                  </Stack>
                  <Typography variant="caption" color="text.secondary" noWrap>
                    {s.user}@{s.host}:{s.port || 22} · {s.auth}
                  </Typography>
                </ListRow>
              ))}
            </ListPanel>
          )}
        </>
      )}

      <DetailDialog
        open={!!detail}
        title={detail?.alias}
        subtitle={detail?.record?.name}
        chips={detail ? [{ label: detail.record?.auth || 'key' }] : []}
        facts={detailFacts || []}
        onEdit={() => detail && openEdit(detail.alias)}
        onClose={() => setDetail(null)}
      />

      <Dialog open={!!editing} onClose={() => setEditing(null)} maxWidth="sm" fullWidth>
        <DialogTitle>{editing === 'new' ? 'Add server' : `Edit ${editing?.alias}`}</DialogTitle>
        <DialogContent>
          {editing && (
            <ServerForm
              initialAlias={editing === 'new' ? '' : editing.alias}
              initial={editing === 'new' ? null : editing.record}
              hasPassword={editing === 'new' ? false : editing.hasPassword}
              onSave={requestSave}
              onCancel={() => setEditing(null)}
            />
          )}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!pendingSave}
        title="Save changes?"
        message={`Update server "${pendingSave?.alias}" with these changes?`}
        confirmLabel="Save changes"
        onConfirm={() => persist(pendingSave.alias, pendingSave.record, pendingSave.password)}
        onClose={() => setPendingSave(null)}
      />

      <ConfirmDialog
        open={!!del}
        title="Delete server?"
        message={`Remove "${del}" and its saved secret from the vault. This does not touch the server.`}
        confirmLabel="Delete"
        confirmColor="error"
        onConfirm={remove}
        onClose={() => setDel(null)}
      />
    </>
  )
}
