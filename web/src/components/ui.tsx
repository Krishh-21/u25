import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { ButtonHTMLAttributes, ReactNode, SubmitEvent } from 'react'
import { useBlocker } from 'react-router-dom'
import type { BlockerFunction } from 'react-router-dom'
import { ChevronDown, LoaderCircle, X } from 'lucide-react'
import { useT } from '../lib/language.tsx'
import { useStore } from '../lib/store.tsx'

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { look?: 'solid' | 'accent' | 'line' | 'quiet' | 'google', busy?: boolean }
export function Button({ look = 'solid', busy = false, className = '', type = 'button', children, ...rest }: ButtonProps) {
  const t = useT()
  return (
    <button type={type} className={`btn ${look} ${className}`} aria-busy={busy || undefined} {...rest} disabled={busy || rest.disabled}>
      {busy && <LoaderCircle className="spin" aria-hidden />}{typeof children === 'string' ? t(children) : children}
    </button>
  )
}

type Control = { id: string, 'aria-describedby': string | undefined, 'aria-invalid': true | undefined }
type FieldProps = {
  label: string
  hint?: ReactNode
  error?: string
  used?: number
  max?: number
  className?: string
  children: (control: Control) => ReactNode
}
/** Label, control, hint and error, wired together. */
export function Field({ label, hint, error, used = 0, max, className = '', children }: FieldProps) {
  const t = useT()
  const id = useId()
  const near = max !== undefined && used > max * 0.8
  const describedby = [error && id + 'e', hint && id + 'h'].filter(Boolean).join(' ') || undefined
  return (
    <div className={`field ${className}`}>
      <div className="field-top">
        <label htmlFor={id}>{t(label)}</label>
        {near && <span className="counter">{max - used} left</span>}
      </div>
      {children({ id, 'aria-describedby': describedby, 'aria-invalid': error ? true : undefined })}
      {error && <p className="error" id={id + 'e'}>{error}</p>}
      {hint && <p className="hint" id={id + 'h'}>{hint}</p>}
    </div>
  )
}

type TextProps = {
  label: string
  value: string
  onChange: (value: string) => void
  hint?: ReactNode
  error?: string
  max?: number
  rows?: number
  type?: 'text' | 'email' | 'password' | 'url' | 'date' | 'search'
  placeholder?: string
  autoComplete?: string
  min?: string
  spellCheck?: boolean
  autoCapitalize?: 'none'
  inputMode?: 'numeric'
  className?: string
  list?: string[]
}
export function Text({ label, value, onChange, hint, error, max, rows, type = 'text', className, list, ...rest }: TextProps) {
  const listId = useId()
  return (
    <Field label={label} hint={hint} error={error} used={value.length} max={max} className={className}>
      {control => rows
        ? <textarea {...control} {...rest} rows={rows} maxLength={max} value={value} onChange={e => onChange(e.target.value)} />
        : (
          <>
            <input {...control} {...rest} type={type} maxLength={max} value={value} list={list && listId} onChange={e => onChange(e.target.value)} />
            {list && <datalist id={listId}>{list.map(item => <option key={item} value={item} />)}</datalist>}
          </>
        )}
    </Field>
  )
}

type SelectProps = {
  label: string
  value: string
  onChange: (value: string) => void
  options: readonly (string | [value: string, label: string])[]
  any?: string
  error?: string
  className?: string
}
export function Select({ label, value, onChange, options, any, error, className }: SelectProps) {
  return (
    <Field label={label} error={error} className={className}>
      {control => (
        <span className="select">
          <select {...control} value={value} data-set={value ? '' : undefined} onChange={e => onChange(e.target.value)}>
            {any !== undefined && <option value="">{any}</option>}
            {options.map(option => {
              const [v, text] = typeof option === 'string' ? [option, option] : option
              return <option key={v} value={v}>{text}</option>
            })}
          </select>
          <ChevronDown aria-hidden />
        </span>
      )}
    </Field>
  )
}

export function Switch({ label, note, checked, onChange, disabled }: {
  label: string, note?: string, checked: boolean, onChange: (on: boolean) => void, disabled?: boolean
}) {
  const t = useT()
  return (
    <label className="switch">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)} />
      <span className="track" aria-hidden />
      <span><b>{t(label)}</b>{note && <small>{note}</small>}</span>
    </label>
  )
}

/** A plain checkbox for agreeing to something. */
export function Check({ label, checked, onChange, error, hint }: {
  label: string, checked: boolean, onChange: (on: boolean) => void, error?: string, hint?: ReactNode
}) {
  const id = useId()
  const describedby = [error && id + 'e', hint && id + 'h'].filter(Boolean).join(' ') || undefined
  return (
    <div className="check">
      <label>
        <input type="checkbox" checked={checked} aria-describedby={describedby} aria-invalid={error ? true : undefined} onChange={e => onChange(e.target.checked)} />
        <span>{label}</span>
      </label>
      {error && <p className="error" id={id + 'e'}>{error}</p>}
      {hint && <p className="hint" id={id + 'h'}>{hint}</p>}
    </div>
  )
}

type ChoiceProps<T extends string> = {
  legend: string
  hideLegend?: boolean
  value: T
  onChange: (value: T) => void
  options: { value: T, label: string, note?: string }[]
  look?: 'cards' | 'pills' | 'type'
}
export function Choice<T extends string>({ legend, hideLegend, value, onChange, options, look = 'cards' }: ChoiceProps<T>) {
  const t = useT()
  const name = useId()
  return (
    <fieldset className={`choice ${look}`}>
      <legend className={hideLegend ? 'sr' : undefined}>{legend}</legend>
      <div>
        {options.map(option => (
          <label key={option.value}>
            <input type="radio" name={name} value={option.value} checked={option.value === value} onChange={() => onChange(option.value)} />
            <span>{t(option.label)}</span>{option.note && <small>{option.note}</small>}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

/** Toggle chips from a suggested list, plus anything the member adds. */
export function Chips({ legend, value, onChange, suggestions, max, noun, error }: {
  legend: string, value: string[], onChange: (value: string[]) => void, suggestions: string[], max: number, noun: string, error?: string
}) {
  const [draft, setDraft] = useState('')
  const errorId = useId()
  const all = [...new Set([...suggestions, ...value])]
  const full = value.length >= max
  const add = () => {
    const next = draft.trim()
    const known = all.find(item => item.toLowerCase() === next.toLowerCase()) ?? next
    if (next && !value.includes(known) && !full) onChange([...value, known])
    setDraft('')
  }
  return (
    <fieldset className="chips" aria-describedby={error ? errorId : undefined}>
      <legend>{legend}</legend>
      <div>
        {all.map(item => {
          const on = value.includes(item)
          return (
            <label key={item}>
              <input
                type="checkbox" checked={on} disabled={!on && full} aria-invalid={error ? true : undefined}
                onChange={() => onChange(on ? value.filter(v => v !== item) : [...value, item])}
              />
              <span>{item}</span>
            </label>
          )
        })}
        <span className="chip-add">
          <input
            aria-label={`Add another ${noun}`} placeholder="Something else" maxLength={40} value={draft} disabled={full}
            onChange={e => setDraft(e.target.value)}
            onKeyDown={e => {
              if (e.key !== 'Enter') return
              e.preventDefault()
              add()
            }}
          />
          {draft.trim() && <button type="button" onClick={add}>Add</button>}
        </span>
      </div>
      {error && <p className="error" id={errorId}>{error}</p>}
      {full && <p className="hint">That’s the most you can add.</p>}
    </fieldset>
  )
}

export function Dialog({ title, onClose, children, className = '', onKeyDown, locked = false, unsaved = false }: {
  title: string, onClose: () => void, children: ReactNode, className?: string, onKeyDown?: (key: string) => void
  /** Holds something that can’t be shown again, so only a button inside may close it. */
  locked?: boolean
  /** Holds typed text, so closing it asks first. Sending closes it without asking. */
  unsaved?: boolean
}) {
  const [asked, setAsked] = useState(0)
  // Each time gets a new question, so one the browser has closed can’t be left behind.
  const close = () => { if (unsaved) setAsked(n => n + 1); else onClose() }
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useLayoutEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    // Short forms start in the first field. Anything to read first starts at its heading, never scrolled to the button.
    const field = dialog?.querySelector<HTMLElement>('input:not([type=radio], [type=checkbox]), textarea')
    const heading = dialog?.querySelector<HTMLElement>('h2')
    ;(dialog?.classList.contains('roomy') ? heading : field ?? heading)?.focus()
    // Closing before removal returns focus to the control that opened it.
    return () => dialog?.close()
  }, [])
  return (
    <dialog
      ref={ref} className={`dialog ${className}`} aria-labelledby={id}
      onCancel={e => { if (e.target === e.currentTarget) { e.preventDefault(); if (!locked) close() } }}
      onClose={e => {
        const dialog = e.currentTarget
        if (e.target !== dialog || dialog.open) return
        // Browsers let a second Escape close any dialog, whatever the page says.
        if ((locked || unsaved) && dialog.isConnected) dialog.showModal()
        if (!locked) close()
      }}
      onPointerDown={e => { if (e.target === e.currentTarget && !locked) close() }}
      onKeyDown={e => onKeyDown?.(e.key)}
    >
      <div className="dialog-in">
        <h2 id={id} tabIndex={-1}>{title}</h2>
        {children}
        {!locked && <button type="button" className="icon-btn dialog-x" aria-label="Close" onClick={close}><X aria-hidden /></button>}
      </div>
      <UnsavedGuard when={unsaved} title="Leave without sending?" stay="Keep writing" />
      {unsaved && asked > 0 && (
        <Dialog key={asked} title="Discard what you wrote?" onClose={() => setAsked(0)}>
          <p>It hasn’t been sent, and we can’t bring it back.</p>
          <div className="row">
            <Button onClick={() => setAsked(0)}>Keep writing</Button>
            <Button look="line" onClick={onClose}>Discard</Button>
          </div>
        </Dialog>
      )}
    </dialog>
  )
}

/** A button with a small panel of links and actions. */
export function Menu({ label, trigger, children, className = '' }: { label: string, trigger: ReactNode, children: ReactNode, className?: string }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [open])
  const opener = () => ref.current?.querySelector('button')
  return (
    <div
      className="menu" ref={ref}
      // WebKit answers a press on a button or link by focusing the page behind it. That would look like leaving the menu
      // and close it before the click lands. Clicks and the keyboard are unaffected.
      onMouseDown={e => e.preventDefault()}
      onKeyDown={e => {
        if (e.key !== 'Escape' || !open) return
        setOpen(false)
        opener()?.focus()
      }}
      onBlur={e => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false) }}
    >
      <button type="button" className={className} aria-label={label} aria-expanded={open} onClick={() => setOpen(o => !o)}>{trigger}</button>
      {open && (
        <div
          className="menu-panel"
          onClick={() => {
            // The chosen item is about to go, so a dialog it opens needs the trigger to hand focus back to.
            opener()?.focus()
            setOpen(false)
          }}
        >
          {children}
        </div>
      )}
    </div>
  )
}

export function Empty({ title, children, level = 2 }: { title: string, children?: ReactNode, level?: 1 | 2 }) {
  const Heading = level === 1 ? 'h1' : 'h2'
  return <div className="empty"><Heading>{title}</Heading>{children}</div>
}

export function Toasts() {
  const { toasts } = useStore()
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map(t => <p key={t.id} className={t.bad ? 'bad' : undefined}>{t.text}</p>)}
    </div>
  )
}

/** Submits once at a time, shows a service error, and moves focus to the first field that needs attention. */
export function Form({ onSubmit, children, className }: {
  /** Gets the value of the button that was pressed, for forms with more than one. */
  onSubmit: (pressed?: string) => Promise<string | null | false> | false, children: (busy: boolean) => ReactNode, className?: string
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const ref = useRef<HTMLFormElement>(null)
  const submit = async (e: SubmitEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (busy) return
    setError(null)
    setBusy(true)
    const { submitter } = e.nativeEvent as globalThis.SubmitEvent
    const result = await onSubmit(submitter instanceof HTMLButtonElement ? submitter.value : undefined)
    setBusy(false)
    if (result) setError(result)
    if (result === false) setTimeout(() => ref.current?.querySelector<HTMLElement>('[aria-invalid=true]')?.focus())
  }
  return (
    <form ref={ref} onSubmit={submit} noValidate className={className}>
      {children(busy)}
      {error && <p className="error form-error" role="alert">{error}</p>}
    </form>
  )
}

/**
 * Safari doesn’t focus a button when it’s clicked, which leaves dialogs and menus with nothing to hand focus back to.
 * Runs in the capture phase, so the button has focus before its own handler opens anything.
 */
export function useClickFocus() {
  useEffect(() => {
    const focus = (e: MouseEvent) => {
      const button = e.target instanceof Element && e.target.closest('button')
      if (button && button !== document.activeElement) button.focus({ preventScroll: true })
    }
    document.addEventListener('click', focus, true)
    return () => document.removeEventListener('click', focus, true)
  }, [])
}

type Warning = { title: string, body: string, stay: string }
/** Everything on screen that would be lost. The router allows one blocker, and a project page can hold several drafts. */
const held = new Map<string, Warning>()
export const holdsText = () => held.size > 0
export const differs = (now: unknown, start: unknown) => JSON.stringify(now) !== JSON.stringify(start)
/** Navigation state for leaving because the work was sent. */
export const sent = { state: { sent: true } }

/** Asks before leaving a page with something that would be lost. Set during commit, so it holds before the next click can land. */
export function UnsavedGuard({ when, title = 'Leave without saving?', body = 'What you wrote will be lost.', stay = 'Keep editing' }: { when: boolean } & Partial<Warning>) {
  const id = useId()
  useLayoutEffect(() => {
    if (!when) return
    held.set(id, { title, body, stay })
    return () => { held.delete(id) }
  }, [when, id, title, body, stay])
  useEffect(() => {
    if (!when) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [when])
  return null
}

/** The one question for every guard. Belongs in the layout, so it’s registered long before anyone types. */
export function LeaveGuard() {
  const [words, setWords] = useState<Warning>()
  const blocker = useBlocker(useCallback<BlockerFunction>(({ currentLocation, nextLocation }) => {
    const latest = [...held.values()].at(-1)
    if (!latest || currentLocation.pathname === nextLocation.pathname || (nextLocation.state as { sent?: boolean } | null)?.sent) return false
    setWords(latest)
    return true
  }, []))
  if (blocker.state !== 'blocked' || !words) return null
  return (
    <Dialog title={words.title} onClose={blocker.reset}>
      <p>{words.body}</p>
      <div className="row">
        <Button onClick={blocker.reset}>{words.stay}</Button>
        <Button look="line" onClick={blocker.proceed}>Leave</Button>
      </div>
    </Dialog>
  )
}
