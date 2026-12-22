import { cpSync, mkdtempDisposableSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Freeze one bundle for the entire run. A rebuild must not remove chunks from an active journey. */
export default function prepare() {
  const site = mkdtempDisposableSync(join(tmpdir(), 'featfolk-e2e-'))
  try {
    // A build kept elsewhere can be tested while the usual one is being served.
    const dist = process.env.FEATFOLK_TEST_BUILD ?? fileURLToPath(new URL('../../dist/', import.meta.url))
    cpSync(dist, join(site.path, 'dist'), { recursive: true })
    process.env.FEATFOLK_BROWSER_ROOT = site.path
    return () => site.remove()
  } catch (error) {
    site.remove()
    throw error
  }
}
