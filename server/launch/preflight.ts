import { accessSync, constants, existsSync, lstatSync, readFileSync, statfsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { hasSidecar, inspectSource } from '../db/backup.ts'
import { assertSite, storagePath, type Storage } from '../db/preflight.ts'
import { schemaVersion } from '../db/store.ts'
import { projectRoot } from './config.ts'
import { checkGrantKey } from '../social/grants.ts'

function entryAssets(root: string) {
  const dist = join(root, 'dist')
  const failure = new Error(
    'Release assets are missing or incomplete. Run npm run build with the development dependencies.',
  )
  const present = (file: string) => {
    const stats = lstatSync(join(dist, file), { throwIfNoEntry: false })
    if (!stats?.isFile() || !stats.size) throw failure
  }
  present('index.html')
  present('third-party-licenses.md')
  const html = readFileSync(join(dist, 'index.html'), 'utf8')
  const paths = [...html.matchAll(/(?:src|href)="\/(assets\/[a-zA-Z0-9._-]+\.(?:js|css))"/g)].map((m) => m[1])
  if (!paths.some((path) => path.endsWith('.js')) || !paths.some((path) => path.endsWith('.css')))
    throw failure
  paths.forEach(present)
  return paths.length
}

function diskCheck(file: string) {
  let parent = dirname(file)
  while (!existsSync(parent) && parent !== dirname(parent)) parent = dirname(parent)
  if (!lstatSync(parent).isDirectory()) throw new Error('Choose a writable private directory.')
  accessSync(parent, constants.W_OK | constants.X_OK)
  if (existsSync(file)) accessSync(file, constants.R_OK | constants.W_OK)
  const { bavail, bsize } = statfsSync(parent)
  if (bavail * bsize < 64 * 1024 * 1024)
    throw new Error('Free more space on the member disk before starting.')
}

/** Configuration and files only. Never bind a listener, initialize, migrate, send mail or query a gateway. */
export function preflight(config: Storage) {
  if (!config.launch || !config.origin || config.demo || config.launch.site.rehearsal)
    throw new Error('Supply the production environment before checking the release.')
  const assets = entryAssets(config.root ?? projectRoot)
  const database = storagePath(config)
  diskCheck(database)
  const { payments, policyVersion } = config.launch.site
  const providers = config.launch.social
  const social = { instagram: !!providers?.instagram, dm: !!providers?.dm, youtube: !!providers?.youtube }
  const result = { ok: true, assets, payments, policyVersion, social }
  if (!existsSync(database)) {
    if (hasSidecar(database)) throw new Error('Recover the missing database before continuing.')
    return { ...result, storage: 'uninitialized' }
  }
  if (config.initialize) throw new Error('Remove FEATFOLK_INITIALIZE before restarting an existing site.')
  const source = inspectSource(database, false, true, (sample) => checkGrantKey(sample, providers))
  assertSite(config, source.protectedOrigin, true)
  if (payments !== 'off' && source.paymentModes.some((mode) => mode !== payments))
    throw new Error('Choose separate databases for test payments and real payments.')
  const upgrade = source.version < schemaVersion || !source.protectedOrigin
  return { ...result, storage: upgrade ? 'upgrade-required' : 'bound', schema: source.version }
}
