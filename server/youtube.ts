import { resolve } from 'node:path'
import { projectRoot } from './launch/config.ts'
import { localKeys } from './social/local.ts'

// Everything on one local site: sample accounts that only practise, and members who connect real YouTube.
// A public site uses NODE_ENV=production and its own settings.
if (process.env.NODE_ENV === 'production') throw new Error('Use npm start for the production site.')
const file = resolve(projectRoot, '.env.youtube')
const missing = localKeys(file)
if (missing.length) {
  console.log('Add ' + missing.join(' and ') + ' to ' + file)
  console.log('Then run this again. The steps are in docs/engineering/social.md.')
  process.exitCode = 2
} else {
  process.loadEnvFile(file)
  process.env.FEATFOLK_DEMO = '1'
  process.env.FEATFOLK_DB = 'data/featfolk-local.sqlite'
  process.env.PORT = '4176'
  await import('./index.ts')
}
