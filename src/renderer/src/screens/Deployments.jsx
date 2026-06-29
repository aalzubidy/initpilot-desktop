import { useMemo, useState } from 'react'
import Stack from '@mui/material/Stack'
import Chip from '@mui/material/Chip'
import Link from '@mui/material/Link'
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
import PublicRoundedIcon from '@mui/icons-material/PublicRounded'
import { ip } from '../api.js'
import { useStore } from '../store.js'
import { useToast } from '../hooks/useToast.js'
import { domainToUrl } from '../lib/resultFormatters.js'
import PageHeader from '../components/PageHeader.jsx'
import RunButton from '../components/RunButton.jsx'
import EmptyState from '../components/EmptyState.jsx'
import ListRow, { ListPanel } from '../components/ListRow.jsx'
import DeploymentForm from '../components/DeploymentForm.jsx'
import ConfirmDialog from '../components/ConfirmDialog.jsx'
import DetailDialog from '../components/DetailDialog.jsx'

const typeColor = { backend: 'primary', frontend: 'secondary', static: 'default' }

export default function Deployments() {
  const apps = useStore((s) => s.apps)
  const refreshConfig = useStore((s) => s.refreshConfig)
  const toast = useToast()
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState(null)
  const [detail, setDetail] = useState(null)
  const [del, setDel] = useState(null)
  const [pendingSave, setPendingSave] = useState(null) // { name, record, token } for edit confirm

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return apps
    return apps.filter((a) =>
      [a.name, a.type, a.repo, a.domain].filter(Boolean).join(' ').toLowerCase().includes(q)
    )
  }, [apps, query])

  async function openDetail(name) {
    const record = await ip().deployments.get(name)
    const a = apps.find((x) => x.name === name)
    setDetail({ name, record, hasToken: a?.hasToken })
  }

  async function openEdit(name) {
    const record = await ip().deployments.get(name)
    const a = apps.find((x) => x.name === name)
    setDetail(null)
    setEditing({ name, record, hasToken: a?.hasToken })
  }

  function requestSave(name, record, githubToken) {
    if (editing === 'new') return persist(name, record, githubToken)
    setPendingSave({ name, record, token: githubToken })
  }

  async function persist(name, record, githubToken) {
    await ip().deployments.upsert(name, record, githubToken)
    setEditing(null)
    setPendingSave(null)
    await refreshConfig()
    toast.success(`Application "${name}" saved`)
  }

  async function remove() {
    const name = del
    await ip().deployments.remove(name)
    setDel(null)
    await refreshConfig()
    toast.success(`Application "${name}" removed`)
  }

  const detailFacts = detail && [
    { label: 'Name', value: detail.name, mono: true },
    { label: 'Type', value: detail.record?.type },
    { label: 'Repo', value: detail.record?.repo, mono: true },
    { label: 'App dir', value: detail.record?.repo_app_dir, mono: true },
    { label: 'Domain', value: detail.record?.domain, mono: true },
    { label: 'Port', value: detail.record?.port != null ? String(detail.record.port) : undefined, mono: true },
    { label: 'Branch', value: detail.record?.branch, mono: true },
    { label: 'GitHub token', value: detail.hasToken ? 'saved in vault' : undefined }
  ]

  return (
    <>
      <PageHeader
        title="Applications"
        subtitle="How each application is built, deployed and served. Tokens are stored encrypted in the vault."
        action={
          <RunButton variant="contained" startIcon={<AddIcon />} onClick={() => setEditing('new')}>
            Add application
          </RunButton>
        }
      />

      {apps.length === 0 ? (
        <EmptyState
          icon={<PublicRoundedIcon />}
          title="No applications yet"
          message="Create an application to define how it builds and runs."
          action={
            <RunButton variant="contained" startIcon={<AddIcon />} onClick={() => setEditing('new')}>
              Add application
            </RunButton>
          }
        />
      ) : (
        <>
          <TextField
            fullWidth
            size="small"
            placeholder="Search applications by name, type, repo or domain…"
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
              {filtered.map((a, i) => {
                const url = domainToUrl(a.domain)
                return (
                  <ListRow
                    key={a.name}
                    last={i === filtered.length - 1}
                    onClick={() => openDetail(a.name)}
                    right={
                      <Stack direction="row" spacing={0.5} alignItems="center">
                        <Tooltip title="Edit">
                          <IconButton
                            size="small"
                            onClick={(e) => {
                              e.stopPropagation()
                              openEdit(a.name)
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
                              setDel(a.name)
                            }}
                          >
                            <DeleteOutlineIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      </Stack>
                    }
                  >
                    <Stack direction="row" alignItems="center" spacing={1} sx={{ minWidth: 0 }}>
                      <Typography variant="body2" fontWeight={700} noWrap>
                        {a.name}
                      </Typography>
                      <Chip size="small" color={typeColor[a.type] || 'default'} variant="outlined" label={a.type} />
                    </Stack>
                    <Typography variant="caption" color="text.secondary" noWrap>
                      {a.repo}
                      {a.repo_app_dir ? ` /${a.repo_app_dir}` : ''}
                      {a.domain ? ' · ' : ''}
                      {a.domain &&
                        (url ? (
                          <Link
                            href={url}
                            target="_blank"
                            rel="noreferrer"
                            underline="hover"
                            color="inherit"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {a.domain}
                          </Link>
                        ) : (
                          a.domain
                        ))}
                    </Typography>
                  </ListRow>
                )
              })}
            </ListPanel>
          )}
        </>
      )}

      <DetailDialog
        open={!!detail}
        title={detail?.name}
        chips={detail ? [{ label: detail.record?.type || 'static', color: typeColor[detail.record?.type] }] : []}
        facts={detailFacts || []}
        onEdit={() => detail && openEdit(detail.name)}
        onClose={() => setDetail(null)}
      />

      <Dialog open={!!editing} onClose={() => setEditing(null)} maxWidth="lg" fullWidth>
        <DialogTitle>{editing === 'new' ? 'Add application' : `Edit ${editing?.name}`}</DialogTitle>
        <DialogContent>
          {editing && (
            <DeploymentForm
              initialName={editing === 'new' ? '' : editing.name}
              initial={editing === 'new' ? null : editing.record}
              hasToken={editing === 'new' ? false : editing.hasToken}
              onSave={requestSave}
              onCancel={() => setEditing(null)}
            />
          )}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!pendingSave}
        title="Save changes?"
        message={`Update application "${pendingSave?.name}" with these changes?`}
        confirmLabel="Save changes"
        onConfirm={() => persist(pendingSave.name, pendingSave.record, pendingSave.token)}
        onClose={() => setPendingSave(null)}
      />

      <ConfirmDialog
        open={!!del}
        title="Delete application?"
        message={`Remove "${del}" from local config (and its token from the vault). This does not undeploy from the server — use Manage → delete for that.`}
        requireText={del || undefined}
        confirmLabel="Delete"
        confirmColor="error"
        onConfirm={remove}
        onClose={() => setDel(null)}
      />
    </>
  )
}
