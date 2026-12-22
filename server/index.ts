import { settings, start } from './runtime.ts'
import { requireRuntime } from './launch/config.ts'

if (process.env.NODE_ENV === 'production') {
  requireRuntime()
  process.umask(0o077)
}
const options = settings(process.env, process.argv.slice(2))
const service = await start(options)
if (options.initialize)
  console.warn('Remove FEATFOLK_INITIALIZE after first startup to protect against a missing volume.')
console.log(
  'Featfolk is running at ' +
    (options.origin ?? 'http://' + (options.social ? 'localhost' : options.host) + ':' + options.port),
)
if (options.demo)
  console.log(
    options.social
      ? 'Sample accounts only practise. Create your own account to connect a real YouTube channel.'
      : 'Local demonstration mode. Use fictional account data only.',
  )

let stopping = false
async function stop() {
  if (stopping) return
  stopping = true
  await service.stop()
}
process.once('SIGINT', stop)
process.once('SIGTERM', stop)
