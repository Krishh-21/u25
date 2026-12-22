import { createInterface } from 'node:readline'
import { randomBytes } from 'node:crypto'
import { settings, start } from '../server/runtime.ts'
import { rehearsalInbox, rehearsalSite } from './rehearsal-inbox.ts'

// Never accept production config, select an existing database, bind publicly or send a real message.
if (!process.stdin.isTTY || !process.stdout.isTTY || process.env.NODE_ENV === 'production') {
  throw new Error('Run the rehearsal from a local, interactive development terminal.')
}
const inbox = rehearsalInbox()
const service = await start({
  ...settings({ PORT: process.env.PORT ?? '4174', FEATFOLK_DEMO: '0' }, []),
  database: ':memory:',
  launch: { site: rehearsalSite, mail: { key: randomBytes(32), send: inbox.send } },
})
const terminal = createInterface({ input: process.stdin, output: process.stdout, historySize: 0 })
try {
  const address = service.server.address()
  if (!address || typeof address === 'string') throw new Error('Loopback listener unavailable.')
  console.log('Open http://127.0.0.1:' + address.port + ' in your browser.')
  console.log(
    'Use invented details and an @example.test address. No messages or payments leave your computer.',
  )
  console.log('Request a code on the site, then type the test address here to read the code once.')
  console.log('Enter exit to stop. Closing the rehearsal discards all its data.')
  terminal.on('SIGINT', () => terminal.close())
  process.once('SIGTERM', () => terminal.close())
  for await (const line of terminal) {
    if (line.trim().toLowerCase() === 'exit') break
    await service.flush()
    const code = inbox.take(line)
    process.stdout.write(
      (code
        ? 'Rehearsal code ' + code
        : 'No waiting code. Check the test address and request a new code on the site.') + '\n',
    )
  }
} finally {
  terminal.close()
  process.stdin.pause()
  process.stdin.unref()
  await service.stop()
}
