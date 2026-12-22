import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import { currencies, modes } from '../../../shared/contracts.ts'
import type { Mode, ProfileFields, Work } from '../../../shared/contracts.ts'
import { modeNames, modeNotes, safeUrl } from '../lib/format.ts'
import { Button, Field, Select, Switch, Text } from './ui.tsx'
import { Upload } from './Upload.tsx'

export type Part = (part: Partial<ProfileFields>) => void
export type WorkProblem = { title?: string, url?: string }

export const isBlank = (w: Work) => !w.title.trim() && !w.image && !w.url.trim() && !w.role.trim()
export function workProblem(w: Work): WorkProblem {
  const url = w.url.trim()
  return {
    title: w.title.trim() ? undefined : 'Give this piece a title.',
    url: url && !safeUrl(url) ? 'Use a full link that starts with https://' : !url && !w.image ? 'Add a photo or a link.' : undefined,
  }
}
export const cleanWork = (work: Work[]) => work.map(w => ({ title: w.title.trim(), role: w.role.trim(), url: w.url.trim(), image: w.image }))

export function PlaceFields({ value, set, error, countryError }: { value: ProfileFields, set: Part, error?: string, countryError?: string }) {
  return (
    <>
      <div className="pair">
        <Text label="City" value={value.city} max={70} error={error} autoComplete="address-level2" onChange={city => set({ city })} />
        <Text label="Country" value={value.country} max={60} error={countryError} autoComplete="country-name" onChange={country => set({ country })} />
      </div>
      <Switch label="Open to remote work" checked={value.remote} onChange={remote => set({ remote })} />
    </>
  )
}

export function AcceptFields({ value, set, error }: { value: ProfileFields, set: Part, error?: string }) {
  const toggle = (m: Mode) => set({ accepts: modes.filter(x => x === m ? !value.accepts.includes(m) : value.accepts.includes(x)) })
  return (
    <fieldset className="choice cards" aria-describedby={error ? 'accepts-error' : undefined}>
      <legend>Which offers can people send you?</legend>
      <div>
        {modes.map(m => (
          <label key={m}>
            <input type="checkbox" checked={value.accepts.includes(m)} onChange={() => toggle(m)} aria-invalid={error ? true : undefined} />
            <span>{modeNames[m]}</span><small>{modeNotes[m]}</small>
          </label>
        ))}
      </div>
      {error && <p className="error" id="accepts-error">{error}</p>}
    </fieldset>
  )
}

export function FeeFields({ text, onText, value, set, error }: {
  text: string, onText: (text: string) => void, value: ProfileFields, set: Part, error?: string
}) {
  return (
    <div className="pair">
      <Field label="Starting fee (optional)" hint="Shown on your profile. Leave empty to keep it off." error={error}>
        {control => <input {...control} inputMode="decimal" autoComplete="off" value={text} onChange={e => onText(e.target.value)} />}
      </Field>
      <Select label="Currency" value={value.currency} options={currencies} onChange={c => set({ currency: c as ProfileFields['currency'] })} />
    </div>
  )
}

/** An empty fee means "not shown". Returns null when the text isn't a valid amount. */
export function parseFee(text: string) {
  const fee = Number(text.replaceAll(',', '').trim() || 0)
  return fee >= 0 && fee <= 99_999_999.99 && Math.round(fee * 100) / 100 === fee ? fee : null
}

export function PieceFields({ w, onChange, problem }: { w: Work, onChange: (w: Work) => void, problem: WorkProblem }) {
  return (
    <div className="piece">
      <Upload label="Photo" shape="square" value={w.image} onChange={image => onChange({ ...w, image })} />
      <div>
        <Text label="Piece title" value={w.title} max={90} error={problem.title} onChange={title => onChange({ ...w, title })} />
        <Text label="Your role" value={w.role} max={70} placeholder="Styling, edit, direction" onChange={role => onChange({ ...w, role })} />
        <Text label="Link" type="url" value={w.url} max={500} placeholder="https://" error={problem.url} onChange={url => onChange({ ...w, url })} />
      </div>
    </div>
  )
}

export const MAX_PIECES = 12
export function PortfolioFields({ value, onChange, tried }: { value: Work[], onChange: (work: Work[]) => void, tried: boolean }) {
  const swap = (i: number, j: number) => {
    const next = [...value]
    ;[next[i], next[j]] = [next[j], next[i]]
    onChange(next)
  }
  return (
    <>
      <ol className="pieces">
        {value.map((w, i) => {
          const name = w.title.trim() || `piece ${i + 1}`
          return (
            <li key={i}>
              <PieceFields w={w} problem={tried ? workProblem(w) : {}} onChange={next => onChange(value.map((x, k) => k === i ? next : x))} />
              <div className="piece-tools">
                <button type="button" className="icon-btn" aria-label={`Move ${name} up`} disabled={i === 0} onClick={() => swap(i, i - 1)}><ArrowUp aria-hidden /></button>
                <button type="button" className="icon-btn" aria-label={`Move ${name} down`} disabled={i === value.length - 1} onClick={() => swap(i, i + 1)}><ArrowDown aria-hidden /></button>
                <button type="button" className="icon-btn" aria-label={`Remove ${name}`} onClick={() => onChange(value.filter((_, k) => k !== i))}><Trash2 aria-hidden /></button>
              </div>
            </li>
          )
        })}
      </ol>
      {value.length < MAX_PIECES
        ? <Button look="line" onClick={() => onChange([...value, { title: '', image: '', url: '', role: '' }])}><Plus aria-hidden />Add a piece</Button>
        : <p className="hint">That’s all 12. Remove one to add another.</p>}
    </>
  )
}
