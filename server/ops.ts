import { settings } from './runtime.ts'
import { runOperation } from './db/commands.ts'
import { requireRuntime } from './launch/config.ts'

try {
  if (process.env.NODE_ENV === 'production') {
    requireRuntime()
    process.umask(0o077)
  }
  const result = await runOperation(settings(process.env, []), process.argv.slice(2))
  if (typeof result === 'string') console.log(result)
  else {
    console.log(JSON.stringify(result, null, 2))
    if ('ok' in result && !result.ok) process.exitCode = 1
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Operation failed.')
  process.exitCode = 1
}
