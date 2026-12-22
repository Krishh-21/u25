import { useEffect, useRef, useState } from 'react'
import { api } from '../../../shared/api.ts'
import { indiaToday } from '../lib/format.ts'
import { useData, useSite, useStore } from '../lib/store.tsx'
import { Button, Dialog, Form, Text, UnsavedGuard } from './ui.tsx'

/** Belongs beside CodeReveal, mounted before there is a code to lose. */
export function CodeGuard({ when }: { when: boolean }) {
  return <UnsavedGuard when={when} title="Leave without your code?" body="It disappears when you leave this page, and we can’t show it again." stay="Stay here" />
}

function useCopy(text: string, blocked: string) {
  const [note, setNote] = useState('')
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setNote('Copied')
    } catch {
      setNote(blocked)
    }
  }
  return { note, copy }
}

/** A private value the member needs somewhere else. */
export function CopyText({ text, label }: { text: string, label: string }) {
  const { note, copy } = useCopy(text, 'Your browser blocked copying. Select the text and copy it yourself.')
  return (
    <div className="copy-text">
      <code>{text}</code>
      <Button look="line" className="small" onClick={copy}>{label}</Button>
      <p role="status" className="hint">{note}</p>
    </div>
  )
}

/** Shows a one-time code. It lives only in the parent’s state, never in an address or browser storage. */
export function CodeReveal({ code, done, onDone }: { code: string, done: string, onDone: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  const { note, copy } = useCopy(code, 'Your browser blocked copying. Select the code and copy it yourself.')
  useEffect(() => { box.current?.focus() }, [])
  const groups = code.split('-')
  return (
    <div className="code">
      <p>We can’t show it again. Keep it in a password manager or on paper. It works once, and anyone who has it can use it with your email to change your password.</p>
      <div className="code-box" role="group" aria-label="Recovery code" tabIndex={-1} ref={box}>
        <p>{groups.map((group, i) => <span key={i}>{group}{i < groups.length - 1 && <i>-</i>}</span>)}</p>
      </div>
      <div className="row">
        <Button onClick={onDone}>{done}</Button>
        <Button look="line" onClick={copy}>Copy code</Button>
      </div>
      <p role="status" className="hint">{note}</p>
    </div>
  )
}

/** Asks for the current password before a sensitive step. */
function PasswordCheck({ action, onSubmit }: { action: string, onSubmit: (current: string) => Promise<string | null> }) {
  const [current, setCurrent] = useState('')
  const [tried, setTried] = useState(false)
  const submit = () => {
    setTried(true)
    return current ? onSubmit(current) : false
  }
  return (
    <Form onSubmit={submit}>
      {busy => (
        <>
          <Text
            label="Your current password" type="password" autoComplete="current-password" max={128} value={current} onChange={setCurrent}
            error={tried && !current ? 'Add your current password.' : undefined}
          />
          <Button type="submit" busy={busy}>{action}</Button>
        </>
      )}
    </Form>
  )
}

export function RecoveryCode() {
  const { recoveryReady, site } = useData()
  const { ask, refresh } = useStore()
  const [open, setOpen] = useState(false)
  const [code, setCode] = useState('')
  const create = async (current: string) => {
    const result = await ask(() => api.issueRecovery(current))
    if (!result.ok) return result.message
    setCode(result.data.code)
    void refresh()
    return null
  }
  const close = () => {
    setOpen(false)
    setCode('')
  }
  return (
    <>
      <p>
        {recoveryReady
          ? 'You have a code ready. It gets you back in once if you forget your password. Changing your password cancels it.'
          : site
            ? 'A saved code gets you back in if you can’t open your email. You can also reset by email. Either way, resetting or changing your password cancels old codes.'
            : 'Featfolk doesn’t send reset emails. If you forget your password, a code you saved earlier is the only way back in.'}
      </p>
      <Button look="line" onClick={() => setOpen(true)}>{recoveryReady ? 'Replace recovery code' : 'Create recovery code'}</Button>
      {open && (
        <Dialog
          title={code ? 'Save this code now' : recoveryReady ? 'Replace your recovery code' : 'Create a recovery code'}
          locked={!!code} onClose={close}
        >
          {code
            ? <CodeReveal code={code} done="I’ve saved it" onDone={close} />
            : (
              <>
                <p>{recoveryReady ? 'Your old code stops working as soon as you make a new one.' : 'You’ll see the code once, so have somewhere safe ready for it.'}</p>
                <PasswordCheck action="Create code" onSubmit={create} />
              </>
            )}
        </Dialog>
      )}
      <CodeGuard when={!!code} />
    </>
  )
}

function saveFile(name: string, content: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(content, null, 2)], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** Saves the account file. Returns null once it has, or what went wrong. That is empty if nobody is left to tell. */
export function useDownload() {
  const { ask } = useStore()
  const here = useRef(true)
  useEffect(() => {
    here.current = true
    return () => { here.current = false }
  }, [])
  return async (current: string) => {
    const result = await ask(() => api.exportData(current))
    // Someone else may have signed in by the time a slow file arrives.
    if (!here.current) return ''
    if (!result.ok) return result.message
    saveFile(`featfolk-account-${indiaToday()}.json`, result.data)
    return null
  }
}

export function DownloadData() {
  const { say } = useStore()
  const site = useSite()
  const { social } = useData()
  const save = useDownload()
  const [open, setOpen] = useState(false)
  const download = async (current: string) => {
    const problem = await save(current)
    if (problem !== null) return problem
    setOpen(false)
    say('Your download has started')
    return null
  }
  return (
    <>
      <p>Get a JSON copy of your profile, briefs, projects and saved items{social && ', plus any linked social accounts'}{site && ', with your support cases, profile check and the terms you accepted'}.</p>
      <Button look="line" onClick={() => setOpen(true)}>Download your data</Button>
      {open && (
        <Dialog title="Download your data" onClose={() => setOpen(false)}>
          <p>The file includes your email and private conversations, so store it somewhere only you can open. Images are listed as links, not included.</p>
          <PasswordCheck action="Download file" onSubmit={download} />
        </Dialog>
      )}
    </>
  )
}
