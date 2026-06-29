import Snackbar from '@mui/material/Snackbar'
import Alert from '@mui/material/Alert'
import AlertTitle from '@mui/material/AlertTitle'
import Box from '@mui/material/Box'
import Slide from '@mui/material/Slide'
import { useStore } from '../store.js'

// Single toast host — rendered once in App. Stacks active toasts bottom-right.
// Auto-dismisses after a delay (errors linger longer). Reads the `toasts` slice.
const AUTO_HIDE = { success: 3500, info: 3500, warning: 5000, error: 7000 }

export default function Toaster() {
  const toasts = useStore((s) => s.toasts)
  const dismiss = useStore((s) => s.dismissToast)

  return (
    <Box
      sx={{
        position: 'fixed',
        bottom: 16,
        right: 16,
        zIndex: (t) => t.zIndex.snackbar,
        display: 'flex',
        flexDirection: 'column',
        gap: 1,
        maxWidth: 420
      }}
    >
      {toasts.map((t) => (
        <Snackbar
          key={t.id}
          open
          anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
          autoHideDuration={AUTO_HIDE[t.severity] ?? 4000}
          onClose={(_e, reason) => {
            if (reason !== 'clickaway') dismiss(t.id)
          }}
          TransitionComponent={Slide}
          sx={{ position: 'static', transform: 'none' }}
        >
          <Alert
            severity={t.severity}
            variant="filled"
            onClose={() => dismiss(t.id)}
            sx={{ width: '100%', boxShadow: 6, alignItems: 'flex-start' }}
          >
            {t.detail ? <AlertTitle sx={{ mb: 0.25 }}>{t.message}</AlertTitle> : t.message}
            {t.detail && (
              <Box sx={{ fontSize: 13, opacity: 0.95, wordBreak: 'break-word' }}>{t.detail}</Box>
            )}
          </Alert>
        </Snackbar>
      ))}
    </Box>
  )
}
