import { useState } from 'react'
import { Star } from 'lucide-react'
import { api } from '../../../shared/api.ts'
import { modes } from '../../../shared/contracts.ts'
import type { Action, Collab, Decision, Profile } from '../../../shared/contracts.ts'
import { day, reward, safeUrl } from '../lib/format.ts'
import { perspective } from '../lib/collab.ts'
import { useStore } from '../lib/store.tsx'
import { cleanTerms, termsProblems } from '../lib/terms.ts'
import { nameOf, SampleNotice } from './people.tsx'
import { DealSheet, Disclosure, TermsForm } from './terms.tsx'
import { Button, Dialog, differs, Form, Text } from './ui.tsx'

export type Open = Exclude<Action, 'message' | 'cancel-reject'>
type Step = Exclude<Open, 'accept' | 'counter' | 'review'>
type Copy = { title: string, body: string, confirm: string, field?: string, optional?: string, link?: string }

function copy(action: Step, other: string, gift: boolean): Copy {
  const received = { title: 'Has it arrived?', confirm: 'Yes, I have it' }
  const steps: Record<Step, Copy> = {
    decline: { title: 'Decline this offer?', body: `${other} will see that you passed. This ends the conversation.`, confirm: 'Decline offer' },
    withdraw: { title: 'Take this offer back?', body: `${other} won’t be able to accept it any more.`, confirm: 'Withdraw offer' },
    submit: {
      title: 'Share the work', body: `${other} will review it from this link, so check that they can open it.`, confirm: 'Send work',
      link: 'Link to the work', optional: 'Note (optional)',
    },
    revise: { title: 'Ask for changes', body: 'This uses one revision round.', confirm: 'Send notes', field: 'What should change?' },
    complete: {
      title: 'Approve the work?', body: 'This finishes the project. Payment and perks stay open until they’re confirmed as received.', confirm: 'Yes, approve',
    },
    'cash-received': {
      ...received, body: `Only confirm once the money from ${other} is in your account. Featfolk can’t check this, and you can’t undo it.`,
    },
    'perk-received': {
      ...received,
      body: gift ? 'Confirming finishes this one. You owe nothing in return.' : `Only confirm once you have what ${other} promised. You can’t undo it.`,
    },
    'cancel-request': {
      title: 'Ask to cancel', body: `Work pauses while ${other} decides. If they agree, the project ends.`, confirm: 'Send request',
      field: 'Why do you need to stop?',
    },
    'cancel-accept': { title: 'Cancel this project?', body: 'It ends for both of you. The record stays here.', confirm: 'Yes, cancel' },
  }
  return steps[action]
}

type Props = { c: Collab, me: Profile, other: Profile | undefined, onClose: () => void }

/** Confirms one step of a collaboration. Drafted text survives an error. */
export function ActionDialog({ action, ...props }: Props & { action: Open }) {
  if (action === 'counter') return <CounterDialog {...props} />
  if (action === 'accept') return <AcceptDialog {...props} />
  if (action === 'review') return <ReviewDialog {...props} />
  return <StepDialog action={action} {...props} />
}

function useDecide(c: Collab) {
  const { run } = useStore()
  return (decision: Omit<Decision, 'version'>, done?: string, version = c.version) =>
    run(() => api.decide(c.id, { ...decision, version }), done)
}

function StepDialog({ action, c, other, onClose }: Props & { action: Step }) {
  // The decision is about the project as it stood when the dialog opened, such as the work that had been shared by then.
  const [seen] = useState(c)
  const changed = c.version !== seen.version
  const decide = useDecide(c)
  const { say } = useStore()
  const [text, setText] = useState('')
  const [url, setUrl] = useState('')
  const [tried, setTried] = useState(false)
  const words = copy(action, nameOf(other), seen.terms.mode === 'gift')
  const label = words.field ?? words.optional
  const note = text.trim()
  const textError = words.field && !note ? 'Add a short note so they understand.' : undefined
  const urlError = words.link && !safeUrl(url.trim()) ? 'Use a full link that starts with https://' : undefined
  const submit = async () => {
    setTried(true)
    if (changed || textError || urlError) return false as const
    const result = await decide({ action, ...note && { text: note }, ...words.link && { url: url.trim() } }, undefined, seen.version)
    if (!result.ok && (label || result.status !== 409)) return result.message
    // With nothing drafted there is nothing to keep, so show the refreshed state instead.
    if (!result.ok) say(result.message, true)
    onClose()
    return null
  }
  return (
    <Dialog title={words.title} onClose={onClose} unsaved={!!(note || url.trim())}>
      <p>{words.body}</p>
      <Form onSubmit={submit}>
        {busy => (
          <>
            {words.link && (
              <Text label={words.link} type="url" max={500} placeholder="https://" value={url} onChange={setUrl} error={tried ? urlError : undefined} />
            )}
            {label && <Text label={label} rows={4} max={1500} value={text} onChange={setText} error={tried ? textError : undefined} />}
            {/* Sending the decision changes the project too, just before this closes. */}
            {changed && !busy && (
              <p className="note" role="alert">
                This project changed while this was open, so nothing was sent. Close this and check the latest first.{label && ' Your draft is still here if you want to copy it.'}
              </p>
            )}
            <Button type="submit" busy={busy} disabled={changed}>{words.confirm}</Button>
          </>
        )}
      </Form>
    </Dialog>
  )
}

const sides = (c: Collab, me: Profile, other: Profile | undefined) =>
  c.makerId === me.id ? { maker: 'You', payer: nameOf(other) } : { maker: nameOf(other), payer: 'You' }

function AcceptDialog({ c, me, other, onClose }: Props) {
  const decide = useDecide(c)
  const { say } = useStore()
  // Agreement is to the terms shown when the dialog opened, never to a newer version.
  const [seen] = useState(c)
  const { terms } = seen
  const accept = async () => {
    const result = await decide({ action: 'accept' }, 'Agreed. You can message each other now', seen.version)
    if (!result.ok && result.status !== 409) return result.message
    if (!result.ok) say(result.message, true)
    onClose()
    return null
  }
  return (
    <Dialog title="Agree to these terms?" onClose={onClose} className="roomy">
      <DealSheet terms={terms} {...sides(seen, me, other)} label="Terms you’re accepting" />
      {terms.mode !== 'unpaid' && (terms.posting || terms.mode === 'gift') && <Disclosure />}
      <p className="hint">Payment and perks are between the two of you. Featfolk doesn’t hold or guarantee them.</p>
      <SampleNotice people={[me, other]} />
      <Form onSubmit={accept} className="dock">{busy => <Button type="submit" look="accent" busy={busy}>Accept these terms</Button>}</Form>
    </Dialog>
  )
}

function CounterDialog({ c, me, other, onClose }: Props) {
  const decide = useDecide(c)
  const [opened] = useState(c.version)
  const [start] = useState(c.terms)
  const [terms, setTerms] = useState(start)
  const [text, setText] = useState('')
  const [tried, setTried] = useState(false)
  const { can } = perspective(c, me.id)
  const problems = termsProblems(terms)
  const textError = text.trim() ? undefined : 'Add a short reason.'
  const submit = async () => {
    setTried(true)
    if (Object.keys(problems).length || textError) return false as const
    const result = await decide({ action: 'counter', text: text.trim(), terms: cleanTerms(terms) }, 'Counter sent')
    if (!result.ok) return result.message
    onClose()
    return null
  }
  return (
    <Dialog title="Counter with new terms" onClose={onClose} className="roomy" unsaved={!!text.trim() || differs(terms, start)}>
      {c.version !== opened && (
        <p className="note" role="alert">
          {can.counter
            ? `The terms changed while you were writing. They’re now ${reward(c.terms)}, due ${day(c.terms.due)}. Your draft is still here.`
            : 'This offer is no longer open for changes. Your draft is still here if you want to copy it.'}
        </p>
      )}
      <Form onSubmit={submit}>
        {busy => (
          <>
            <TermsForm value={terms} onChange={setTerms} problems={tried ? problems : {}} modes={modes} {...sides(c, me, other)} />
            <Text label="Why the change?" rows={3} max={1500} value={text} onChange={setText} error={tried ? textError : undefined} />
            <SampleNotice people={[me, other]} />
            <div className="dock"><Button type="submit" look="accent" busy={busy} disabled={!can.counter}>Send counter</Button></div>
          </>
        )}
      </Form>
    </Dialog>
  )
}

function ReviewDialog({ c, other, onClose }: Props) {
  const decide = useDecide(c)
  const [stars, setStars] = useState(0)
  const [text, setText] = useState('')
  const [tried, setTried] = useState(false)
  const textError = text.trim().length < 3 ? 'Add at least 3 characters.' : undefined
  const unrated = tried && !stars
  const submit = async () => {
    setTried(true)
    if (!stars || textError) return false as const
    const result = await decide({ action: 'review', stars, text: text.trim() }, 'Review sent')
    if (!result.ok) return result.message
    onClose()
    return null
  }
  return (
    <Dialog title={`Review ${other?.name ?? 'your collaborator'}`} onClose={onClose} unsaved={!!(stars || text.trim())}>
      <p>You’ll both see each other’s review once you’ve each written one, or in two weeks. It then appears on their public profile with your name. The terms and messages stay private.</p>
      <Form onSubmit={submit}>
        {busy => (
          <>
            <fieldset className="rate" aria-describedby={unrated ? 'stars-error' : undefined}>
              <legend>Rating</legend>
              <div>
                {[1, 2, 3, 4, 5].map(n => (
                  <label key={n} className={n <= stars ? 'on' : undefined}>
                    <input
                      type="radio" name="stars" className="sr" checked={stars === n} aria-label={n === 1 ? '1 star' : `${n} stars`}
                      aria-invalid={unrated || undefined} onChange={() => setStars(n)}
                    />
                    <Star aria-hidden />
                  </label>
                ))}
              </div>
              {unrated && <p className="error" id="stars-error">Choose a rating.</p>}
            </fieldset>
            <Text label="How was it to work together?" rows={4} max={600} value={text} onChange={setText} error={tried ? textError : undefined} />
            <Button type="submit" look="accent" busy={busy}>Send review</Button>
          </>
        )}
      </Form>
    </Dialog>
  )
}
