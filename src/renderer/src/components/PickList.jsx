import Box from '@mui/material/Box'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import Radio from '@mui/material/Radio'
import SectionCard from './SectionCard.jsx'
import ListRow, { ListPanel } from './ListRow.jsx'

// Single-select panel — the modern replacement for a plain <Selector> dropdown on
// one-target pages (DNS / GitHub CI / Manage). Mirrors Deploy's PickPanel look but
// picks exactly one value. items: [{ value, label, sub? }].
export default function PickList({ title, icon, items, value, onChange, emptyText = 'none configured', sx }) {
  return (
    <Box sx={{ flex: 1, minWidth: 0, ...sx }}>
      <SectionCard
        title={
          <Stack direction="row" alignItems="center" spacing={0.75} component="span">
            {icon && <Box component="span" sx={{ color: 'primary.main', display: 'inline-flex' }}>{icon}</Box>}
            <span>{title}</span>
          </Stack>
        }
        sx={{ mb: 0, height: '100%' }}
      >
        <ListPanel>
          {items.length === 0 ? (
            <Box sx={{ px: 2, py: 2 }}>
              <Typography variant="body2" color="text.secondary">{emptyText}</Typography>
            </Box>
          ) : (
            items.map((it, i) => {
              const on = value === it.value
              return (
                <ListRow
                  key={it.value}
                  last={i === items.length - 1}
                  onClick={() => onChange(it.value)}
                >
                  <Stack direction="row" alignItems="center" spacing={1} sx={{ minWidth: 0 }}>
                    <Radio checked={on} size="small" sx={{ p: 0.5 }} tabIndex={-1} />
                    <Box sx={{ minWidth: 0 }}>
                      <Typography variant="body2" fontWeight={600} noWrap>{it.label}</Typography>
                      {it.sub && (
                        <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>
                          {it.sub}
                        </Typography>
                      )}
                    </Box>
                  </Stack>
                </ListRow>
              )
            })
          )}
        </ListPanel>
      </SectionCard>
    </Box>
  )
}
