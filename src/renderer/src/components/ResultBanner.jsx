import Alert from '@mui/material/Alert'
import AlertTitle from '@mui/material/AlertTitle'
import JsonView from './JsonView.jsx'

// Normalized rendering of a runner result: success/failure banner + structured
// body (JSON data for query/plan ops, RESULT line for apply ops, or an error).
export default function ResultBanner({ result }) {
  if (!result) return null
  const ok = result.status === 'success'
  const severity = ok ? 'success' : 'error'

  let body = null
  if (result.error) body = String(result.error)
  else if (result.parseError) body = `Could not parse engine output: ${result.parseError}\n\n${result.stdout || ''}`
  else if (result.data !== undefined) body = result.data
  else if (result.result) body = result.result

  return (
    <Alert severity={severity} sx={{ '& .MuiAlert-message': { width: '100%' } }}>
      <AlertTitle sx={{ textTransform: 'capitalize' }}>
        {result.status}
        {result.exitCode != null ? ` · exit ${result.exitCode}` : ''}
      </AlertTitle>
      {body != null && <JsonView data={body} maxHeight={320} />}
    </Alert>
  )
}
