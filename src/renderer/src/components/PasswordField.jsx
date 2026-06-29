import { useState } from 'react'
import TextField from '@mui/material/TextField'
import InputAdornment from '@mui/material/InputAdornment'
import IconButton from '@mui/material/IconButton'
import Tooltip from '@mui/material/Tooltip'
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined'
import VisibilityOffOutlinedIcon from '@mui/icons-material/VisibilityOffOutlined'

// A password TextField with an eye toggle to reveal/hide the value. Forwards all
// other props (label, value, onChange, helperText, placeholder, fullWidth, …) to
// the underlying MUI TextField, so it's a drop-in for `type="password"` fields.
export default function PasswordField({ size = 'small', InputProps, ...rest }) {
  const [show, setShow] = useState(false)
  return (
    <TextField
      {...rest}
      size={size}
      type={show ? 'text' : 'password'}
      InputProps={{
        ...InputProps,
        endAdornment: (
          <InputAdornment position="end">
            <Tooltip title={show ? 'Hide' : 'Show'}>
              <IconButton
                edge="end"
                size="small"
                onClick={() => setShow((v) => !v)}
                onMouseDown={(e) => e.preventDefault()}
                tabIndex={-1}
                aria-label={show ? 'Hide password' : 'Show password'}
              >
                {show ? (
                  <VisibilityOffOutlinedIcon fontSize="small" />
                ) : (
                  <VisibilityOutlinedIcon fontSize="small" />
                )}
              </IconButton>
            </Tooltip>
          </InputAdornment>
        )
      }}
    />
  )
}
