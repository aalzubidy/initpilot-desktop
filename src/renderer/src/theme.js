import { createTheme } from '@mui/material/styles'

// System fonts (no external font fetch — keeps the CSP tight).
const FONT_STACK =
  'system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif'

export const monoFont = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'

// Light-minimal design language: white canvas, 1px hairline borders instead of
// boxed shadows, emerald accent, status-only color. Shadows are almost entirely
// flat — only menus/dialogs/toasts get a whisper of elevation.
export const HAIRLINE = 'rgba(17,24,39,0.09)'
const WHISPER = '0 4px 16px rgba(17,24,39,0.10), 0 1px 2px rgba(17,24,39,0.06)'
const shadows = Array.from({ length: 25 }, (_, i) => (i === 0 ? 'none' : i < 8 ? 'none' : WHISPER))

export const theme = createTheme({
  palette: {
    mode: 'light',
    primary: { main: '#6366f1', dark: '#4f46e5', light: '#818cf8', contrastText: '#ffffff' },
    secondary: { main: '#a855f7' },
    success: { main: '#10b981' },
    warning: { main: '#d97706' },
    error: { main: '#e11d48' },
    info: { main: '#0ea5e9' },
    background: { default: '#fcfcfd', paper: '#ffffff' },
    divider: HAIRLINE,
    text: { primary: '#111827', secondary: '#6b7280', disabled: '#9ca3af' }
  },
  typography: {
    fontFamily: FONT_STACK,
    h4: { fontWeight: 700, letterSpacing: '-0.02em' },
    h5: { fontWeight: 700, letterSpacing: '-0.02em', fontSize: '1.5rem' },
    h6: { fontWeight: 700, letterSpacing: '-0.01em' },
    subtitle1: { fontWeight: 600 },
    subtitle2: { fontWeight: 600 },
    body2: { color: '#374151' },
    button: { fontWeight: 600 },
    overline: { letterSpacing: '0.10em', fontWeight: 700, fontSize: 11, color: '#9ca3af' }
  },
  shape: { borderRadius: 10 },
  shadows,
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        body: { backgroundColor: '#fcfcfd' },
        '::-webkit-scrollbar': { width: 10, height: 10 },
        '::-webkit-scrollbar-thumb': {
          backgroundColor: 'rgba(17,24,39,0.16)',
          borderRadius: 8,
          border: '2px solid transparent',
          backgroundClip: 'content-box'
        },
        '::-webkit-scrollbar-thumb:hover': { backgroundColor: 'rgba(17,24,39,0.28)' }
      }
    },
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: {
        root: { textTransform: 'none', borderRadius: 8, paddingInline: 14, fontWeight: 600 },
        sizeSmall: { paddingInline: 10, fontSize: 13 },
        containedPrimary: { '&:hover': { backgroundColor: '#4f46e5' } },
        outlined: { borderColor: HAIRLINE, color: '#374151', '&:hover': { borderColor: 'rgba(17,24,39,0.22)', backgroundColor: 'rgba(17,24,39,0.02)' } }
      }
    },
    MuiPaper: {
      styleOverrides: {
        root: { backgroundImage: 'none' },
        outlined: { borderColor: HAIRLINE }
      }
    },
    MuiCard: {
      defaultProps: { variant: 'outlined', elevation: 0 },
      styleOverrides: { root: { borderRadius: 12, borderColor: HAIRLINE } }
    },
    MuiChip: {
      styleOverrides: {
        root: { fontWeight: 600, borderRadius: 7 },
        sizeSmall: { height: 22, fontSize: 12 },
        outlined: { borderColor: HAIRLINE },
        filledDefault: { backgroundColor: 'rgba(17,24,39,0.06)', color: '#374151' }
      }
    },
    MuiTextField: { defaultProps: { size: 'small' } },
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          borderRadius: 8,
          '& .MuiOutlinedInput-notchedOutline': { borderColor: HAIRLINE },
          '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: 'rgba(17,24,39,0.22)' }
        }
      }
    },
    MuiTable: { defaultProps: { size: 'small' } },
    MuiTableCell: {
      styleOverrides: {
        root: { borderColor: HAIRLINE, paddingTop: 12, paddingBottom: 12 },
        head: {
          fontWeight: 700,
          color: '#9ca3af',
          fontSize: 11,
          letterSpacing: '0.06em',
          textTransform: 'uppercase'
        }
      }
    },
    MuiTabs: {
      styleOverrides: {
        root: { minHeight: 44 },
        indicator: { height: 2, borderRadius: 2, backgroundColor: '#6366f1' }
      }
    },
    MuiTab: {
      styleOverrides: {
        root: {
          textTransform: 'none',
          fontWeight: 600,
          fontSize: 14,
          minHeight: 44,
          color: '#6b7280',
          paddingInline: 14,
          '&.Mui-selected': { color: '#111827' }
        }
      }
    },
    MuiToggleButton: {
      styleOverrides: {
        root: {
          textTransform: 'none',
          fontWeight: 600,
          borderColor: HAIRLINE,
          color: '#6b7280',
          paddingTop: 5,
          paddingBottom: 5,
          '&.Mui-selected': {
            color: '#3730a3',
            backgroundColor: 'rgba(99,102,241,0.12)',
            '&:hover': { backgroundColor: 'rgba(99,102,241,0.18)' }
          }
        }
      }
    },
    MuiDialog: { styleOverrides: { paper: { borderRadius: 14, boxShadow: WHISPER } } },
    MuiMenu: { styleOverrides: { paper: { borderRadius: 10, boxShadow: WHISPER, border: `1px solid ${HAIRLINE}` } } },
    MuiAlert: {
      defaultProps: { variant: 'outlined' },
      styleOverrides: { root: { borderRadius: 10, alignItems: 'center' } }
    },
    MuiTooltip: {
      styleOverrides: { tooltip: { fontSize: 12, borderRadius: 6, backgroundColor: '#111827' } }
    },
    MuiAppBar: {
      defaultProps: { elevation: 0 },
      styleOverrides: {
        root: {
          backgroundColor: '#ffffff',
          color: '#111827',
          borderBottom: `1px solid ${HAIRLINE}`
        }
      }
    }
  }
})
