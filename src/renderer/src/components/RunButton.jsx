import Button from '@mui/material/Button'
import CircularProgress from '@mui/material/CircularProgress'

// A Button that shows an inline spinner while `loading` (MUI core has no
// LoadingButton). Disables itself while loading. Drop-in for any run/apply action.
export default function RunButton({ loading, disabled, startIcon, children, ...rest }) {
  return (
    <Button
      {...rest}
      disabled={disabled || loading}
      startIcon={
        loading ? <CircularProgress size={16} color="inherit" thickness={5} /> : startIcon
      }
    >
      {children}
    </Button>
  )
}
