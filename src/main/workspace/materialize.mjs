// materialize — assemble the engine's servers.json + deployments.json from the
// NON-secret configStore + secrets pulled from the Vault, into a per-op sandbox
// dir (0700) with 0600 files. Returns { cwd, cleanup }. cleanup() shreds the
// files and removes the dir — bounding plaintext-on-disk to one op's duration.
//
// The sandbox is provided by the backend (local: temp dir; WSL/M2: a dir inside
// the distro), so this module is backend-agnostic. WSL key-path rewriting is a
// hook the WSL backend fills in via opts.rewriteServer.

/**
 * @param {object} opts
 * @param {import('../store/configStore.mjs').ConfigStore} opts.configStore
 * @param {import('../vault/vault.mjs').Vault} opts.vault
 * @param {object} opts.backend  must implement createSandbox()
 * @param {(server: object, alias: string) => Promise<object>} [opts.rewriteServer]
 *        optional per-server transform (e.g. WSL key staging + path rewrite)
 * @returns {Promise<{ cwd: string, cleanup: () => Promise<void> }>}
 */
export async function materialize({ configStore, vault, backend, rewriteServer }) {
  const servers = await buildServers(configStore, vault, rewriteServer)
  const deployments = buildDeployments(configStore, vault)

  const sandbox = await backend.createSandbox()
  try {
    await sandbox.writeFile('servers.json', JSON.stringify(servers, null, 2), 0o600)
    await sandbox.writeFile('deployments.json', JSON.stringify(deployments, null, 2), 0o600)
  } catch (err) {
    await sandbox.cleanup()
    throw err
  }
  return { cwd: sandbox.cwd, cleanup: sandbox.cleanup }
}

async function buildServers(configStore, vault, rewriteServer) {
  const out = {}
  for (const [alias, rec] of Object.entries(configStore.servers())) {
    let server = { ...rec }
    if (server.auth === 'password') {
      const pw = vault.get(`servers.${alias}.password`)
      if (pw != null) server.password = pw
    }
    if (rewriteServer) server = await rewriteServer(server, alias)
    out[alias] = server
  }
  return out
}

function buildDeployments(configStore, vault) {
  const out = {}
  for (const [name, rec] of Object.entries(configStore.apps())) {
    const app = { ...rec }
    const token = vault.get(`apps.${name}.github_token`)
    if (token != null) app.github_token = token
    out[name] = app
  }
  return out
}
