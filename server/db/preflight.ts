import { closeSync, existsSync, lstatSync, mkdirSync, openSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { openStore, schemaVersion } from './store.ts'
import { backupDatabase, hasSidecar, inspectSource } from './backup.ts'
import { privatePath, projectRoot } from '../launch/config.ts'
import { bindOwnership } from '../people/ownership.ts'
import type { Configuration } from '../app.ts'

export type Storage = Pick<Configuration, 'database' | 'demo' | 'origin' | 'launch'> & {
  root?: string
  initialize?: boolean
}

/** Only the immediate private directory belongs to the service. Its mount may belong to the host. */
export function storagePath(config: Storage, path = config.database) {
  const file = privatePath(config.root ?? projectRoot, path)
  const uid = process.geteuid?.()
  // Windows operators configure the inherited ACL on the private directory.
  if (!config.launch || uid === undefined) return file
  const parent = dirname(file)
  for (const target of [parent, file, file + '-wal', file + '-shm', file + '-journal']) {
    const info = lstatSync(target, { throwIfNoEntry: false })
    if (!info) continue
    const expectedType = target === parent ? info.isDirectory() : info.isFile()
    if (!expectedType || info.uid !== uid || (info.mode & 0o077) !== 0) {
      throw new Error('Use a private service-owned directory (0700) and database files (0600).')
    }
  }
  return file
}

/** An upgrade may establish the initial binding. Operator commands must find it already in place. */
export function assertSite(config: Storage, protectedOrigin: unknown, upgrade = false) {
  const scope = config.launch?.site.rehearsal ? 'local-rehearsal' : config.origin
  if (protectedOrigin !== undefined && !config.launch) {
    throw new Error('A protected database requires production settings.')
  }
  if (protectedOrigin === undefined && upgrade) return
  if (protectedOrigin !== scope || (config.launch && !scope)) {
    throw new Error('Select the protected database bound to this site.')
  }
}

export function backupPath(config: Storage) {
  const stamp = new Date().toISOString().replaceAll(':', '-')
  const file = (config.demo ? 'demo-' : 'member-') + stamp + '-' + randomUUID() + '.sqlite'
  return storagePath(config, join(dirname(config.database), 'backups', file))
}

export function initialize(config: Storage) {
  const { database, demo = false } = config
  storagePath(config)
  if (existsSync(database) || hasSidecar(database)) throw new Error('The database path is already in use.')
  mkdirSync(dirname(database), { recursive: true, mode: 0o700 })
  // Exclusive creation also protects against a concurrent initializer or a dangling symlink.
  closeSync(openSync(database, 'wx', 0o600))
  const store = openStore(database, demo)
  try {
    bindOwnership(store, config.launch, config.origin)
    return 'Database initialized.'
  } finally {
    store.close()
  }
}

export async function prepareStorage(config: Storage) {
  const { database, demo = false, launch, origin } = config
  if (database === ':memory:' && !origin) return
  storagePath(config)
  if (!existsSync(database)) {
    if (hasSidecar(database)) throw new Error('Recover the missing database before continuing.')
    if (launch || origin) {
      if (!config.initialize || !launch)
        throw new Error('Missing production database. Check the mounted disk or run ops init for a new site.')
      initialize(config)
    }
    return
  }
  const { version, protectedOrigin } = inspectSource(database, demo)
  assertSite(config, protectedOrigin, true)
  if (version < schemaVersion || (launch && !protectedOrigin)) {
    await backupDatabase(database, backupPath(config), demo)
  }
}
