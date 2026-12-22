import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { parseEnv } from 'node:util'

const needed = ['YOUTUBE_CLIENT_ID', 'YOUTUBE_CLIENT_SECRET']
const template =
  () => `# Private keys for trying real YouTube sign-in on this computer. Never share or commit this file.
# Setup steps: docs/engineering/social.md
YOUTUBE_CLIENT_ID=
YOUTUBE_CLIENT_SECRET=
# Generated for you. Keep it for as long as the local database exists.
FEATFOLK_SOCIAL_KEY=${randomBytes(32).toString('hex')}
`

/** Create the private file on first use. Return the names of the values the owner still has to paste. */
export function localKeys(file: string) {
  if (!existsSync(file)) writeFileSync(file, template(), { flag: 'wx', mode: 0o600 })
  const values = parseEnv(readFileSync(file, 'utf8'))
  return needed.filter((name) => !values[name]?.trim())
}
