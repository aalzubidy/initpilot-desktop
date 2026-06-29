// Declarative schema for the deployments form. `appliesTo` filters fields by the
// selected app type. The materializer + engine read these field names verbatim
// (see skill/deployments.example.json). Secrets (github_token) are handled
// separately and never live here.
//
// types: text | number | select | stringList | kvList | filePairs

export const TYPES = ['backend', 'frontend', 'static']

export const DEPLOYMENT_FIELDS = [
  { key: 'type', label: 'Type', type: 'select', options: TYPES, appliesTo: 'all', required: true,
    help: 'backend (systemd service) · frontend (built + served) · static (served as-is)' },
  { key: 'repo', label: 'Repo (owner/name)', type: 'text', appliesTo: 'all', required: true,
    placeholder: 'owner/myapp', help: 'Cloned to /var/www/<app> on the server.' },
  { key: 'repo_app_dir', label: 'Repo app subdir', type: 'text', appliesTo: 'all',
    placeholder: 'backend', help: 'Monorepo subdir that is the app root (install/build/start run here). Blank = repo root.' },
  { key: 'branch', label: 'Branch', type: 'text', appliesTo: 'all', placeholder: 'main' },
  { key: 'domain', label: 'Domain', type: 'text', appliesTo: 'all', required: true,
    placeholder: 'app.example.com', help: 'Real hostname → auto-HTTPS. Bare IP or IP:port → plain HTTP (testing).' },
  { key: 'port', label: 'Port', type: 'number', appliesTo: ['backend'], required: true,
    help: 'Local port the service listens on; Caddy reverse-proxies to it.' },
  { key: 'runtime', label: 'Runtime', type: 'select', options: ['node', 'python'], appliesTo: ['backend', 'frontend'],
    help: 'Required when a version is set below.' },
  { key: 'node_version', label: 'Node version', type: 'text', appliesTo: ['backend', 'frontend'],
    placeholder: '20', help: 'Installed via nvm automatically.' },
  { key: 'python_version', label: 'Python version', type: 'text', appliesTo: ['backend'],
    placeholder: '3.11', help: 'Must already be present on the server (not installed for you).' },
  { key: 'install_cmd', label: 'Install command', type: 'text', appliesTo: ['backend', 'frontend'], placeholder: 'npm ci' },
  { key: 'build_cmd', label: 'Build command', type: 'text', appliesTo: ['backend', 'frontend'], placeholder: 'npm run build',
    help: 'node_modules/.bin is on PATH (vite, tsc, etc. resolve without prefixes).' },
  { key: 'build_dir', label: 'Build output dir', type: 'text', appliesTo: ['frontend'], placeholder: 'dist',
    help: 'Relative to the app subdir; copied to the web root. Falls back to dist then build.' },
  { key: 'start_cmd', label: 'Start command', type: 'text', appliesTo: ['backend'], placeholder: 'npm start',
    help: 'Run by systemd. node_modules/.bin is on PATH.' },
  { key: 'health_endpoint', label: 'Health endpoint', type: 'text', appliesTo: ['backend'], placeholder: '/health' },
  { key: 'memory_limit', label: 'Memory limit', type: 'text', appliesTo: ['backend'], placeholder: '512M',
    help: 'systemd MemoryMax. Blank = no limit.' },
  { key: 'post_deploy', label: 'Post-deploy command', type: 'text', appliesTo: ['backend'], placeholder: './scripts/post-deploy.sh',
    help: "Run on the server after a successful deploy. A script path must start with './'." },
  { key: 'log_dir', label: 'Log directory', type: 'text', appliesTo: 'all', placeholder: '/var/log/<app>' },
  { key: 'disk_alert', label: 'Disk alert %', type: 'number', appliesTo: 'all', placeholder: '90',
    help: 'Disk-usage % that flips the health check to a warning.' },
  { key: 'env_vars', label: 'Environment variables', type: 'kvList', appliesTo: 'all',
    help: 'Written to app.env (chmod 600) and loaded by systemd as EnvironmentFile.' },
  { key: 'extra_files', label: 'Extra files', type: 'filePairs', appliesTo: 'all',
    help: 'Copied from the repo (source, relative to repo root) to an absolute server path (destination).' },
  { key: 'ignore_patterns', label: 'CI ignore patterns', type: 'stringList', appliesTo: 'all',
    help: 'Globs that should NOT trigger a redeploy in the generated CI workflow.' },
  { key: 'ci_extra_paths', label: 'CI extra trigger paths', type: 'stringList', appliesTo: 'all',
    help: 'Extra positive globs that SHOULD trigger a redeploy (shared monorepo code).' }
]

export function fieldsForType(type) {
  return DEPLOYMENT_FIELDS.filter((f) => f.appliesTo === 'all' || f.appliesTo.includes(type))
}

export function emptyDeployment(type = 'static') {
  return { type, branch: 'main', env_vars: [], extra_files: [], ignore_patterns: [], ci_extra_paths: [] }
}
