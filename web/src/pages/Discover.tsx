import { useEffect, useId, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Search, SlidersHorizontal, X } from 'lucide-react'
import { currencies, modes } from '../../../shared/contracts.ts'
import type { Mode, Role } from '../../../shared/contracts.ts'
import { CallTabs, DiscoverTabs, Page } from '../components/layout.tsx'
import { BriefRow, PersonTile } from '../components/people.tsx'
import { Button, Empty, Select } from '../components/ui.tsx'
import { amount, feeCurrency, filterBriefs, filterProfiles, isOpen, options } from '../lib/discover.ts'
import { count, modeNames, money } from '../lib/format.ts'
import { useData } from '../lib/store.tsx'

function useFilters() {
  const [params, setParams] = useSearchParams()
  const set = (key: string, value: string) => setParams(old => {
    const next = new URLSearchParams(old)
    if (value) next.set(key, value)
    else next.delete(key)
    return next
  }, { replace: true, preventScrollReset: true })
  return { params, get: (key: string) => params.get(key) ?? '', set, clear: () => setParams({}, { replace: true }) }
}
type Filters = ReturnType<typeof useFilters>

const trimmed = (text: string) => text.trim()
const plainAmount = (text: string) => String(amount(text) ?? '')

/** Text that reaches the address after a short pause, and follows the address when that changes elsewhere. */
function useTyped(filters: Filters, key: string, clean: (text: string) => string) {
  const applied = filters.get(key)
  const [text, setText] = useState(applied)
  const [seen, setSeen] = useState(applied)
  if (seen !== applied) {
    setSeen(applied)
    if (applied !== clean(text)) setText(applied)
  }
  const { set } = filters
  useEffect(() => {
    if (clean(text) === applied) return
    const timer = setTimeout(() => set(key, clean(text)), 200)
    return () => clearTimeout(timer)
  })
  return [text, setText] as const
}

function SearchBox({ label, filters }: { label: string, filters: Filters }) {
  const [text, setText] = useTyped(filters, 'q', trimmed)
  return (
    <label className="search">
      <span className="sr">{label}</span><Search aria-hidden />
      <input type="search" placeholder={label} value={text} onChange={e => setText(e.target.value)} />
    </label>
  )
}

function Fee({ name, label, filters }: { name: 'maxfee' | 'minfee', label: string, filters: Filters }) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const [text, setText] = useTyped(filters, name, plainAmount)
  const on = amount(filters.get(name)) !== null
  return (
    <div className="field fee">
      <label htmlFor={id}>{label}</label>
      <div className="fee-box" data-set={on ? '' : undefined}>
        <select aria-label="Fee currency" value={feeCurrency(filters.params)} onChange={e => filters.set('currency', e.target.value === 'INR' ? '' : e.target.value)}>
          {currencies.map(c => <option key={c}>{c}</option>)}
        </select>
        <input
          id={id} ref={input} inputMode="decimal" autoComplete="off" placeholder="Any" maxLength={14} value={text}
          aria-describedby={on ? 'fee-note' : undefined} onChange={e => setText(e.target.value.replace(/[^\d.,]/g, ''))}
        />
        {text && (
          <button
            type="button" aria-label="Clear fee"
            onClick={() => {
              setText('')
              filters.set(name, '')
              input.current?.focus()
            }}
          >
            <X aria-hidden />
          </button>
        )}
      </div>
    </div>
  )
}

/** Search plus controls. Small screens tuck the controls behind a button that says what is already on. */
function FilterBar({ label, on, filters, children }: { label: string, on: (string | false | null)[], filters: Filters, children: ReactNode }) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const active = on.filter(Boolean)
  return (
    <div className="filters" role="search">
      <SearchBox label={label} filters={filters} />
      <div className="filter-toggle">
        <Button look="line" aria-expanded={open} aria-controls={id} onClick={() => setOpen(o => !o)}>
          <SlidersHorizontal aria-hidden />Filters{active.length > 0 && <>{' '}<span className="badge">{active.length}</span>{' '}<span className="sr">on</span></>}
        </Button>
        {!open && active.length > 0 && <p>{active.join(', ')}</p>}
      </div>
      <div id={id} className={open ? 'filter-row open' : 'filter-row'}>{children}</div>
    </div>
  )
}
const feeText = (filters: Filters, name: string, word: string) => {
  const value = amount(filters.get(name))
  return value !== null && `${word} ${money(value, feeCurrency(filters.params))}`
}

function Tally({ text, note, filters, clearable }: { text: string, note?: string, filters: Filters, clearable: boolean }) {
  return (
    <div className="tally">
      <p role="status">{text}</p>
      {clearable && filters.params.size > 0 && <button type="button" className="link" onClick={filters.clear}>Clear filters</button>}
      {note && <p className="hint" id="fee-note">{note} {feeCurrency(filters.params)}.</p>}
    </div>
  )
}

function Toggle({ name, label, filters }: { name: string, label: string, filters: Filters }) {
  return (
    <label className="pill">
      <input type="checkbox" checked={filters.get(name) === '1'} onChange={e => filters.set(name, e.target.checked ? '1' : '')} />
      <span>{label}</span>
    </label>
  )
}

const rateNote = 'Only showing creators with a starting fee listed in'
const cashNote = 'Only showing briefs that pay cash in'

export function Directory({ role }: { role: Role }) {
  const { profiles, blocked } = useData()
  const filters = useFilters()
  const { get, set } = filters
  const everyone = filterProfiles(profiles, role, new URLSearchParams(), blocked)
  const found = filterProfiles(profiles, role, filters.params, blocked)
  const creator = role === 'creator'
  const title = creator ? 'Creators' : 'Brands'
  return (
    <Page title={title}>
      <DiscoverTabs />
      <FilterBar
        label={`Search ${title.toLowerCase()}`} filters={filters}
        on={[
          get('category'), get('city'), get('language'), modeNames[get('deal') as Mode], creator && feeText(filters, 'maxfee', 'up to'),
          get('remote') === '1' && 'Remote', get('open') === '1' && 'Taking requests',
        ]}
      >
        <Select label={creator ? 'Craft' : 'Field'} any="Any" value={get('category')} options={options(everyone.flatMap(p => p.categories))} onChange={v => set('category', v)} />
        <Select label="City" any="Anywhere" value={get('city')} options={options(everyone.map(p => p.city))} onChange={v => set('city', v)} />
        <Select label="Language" any="Any" value={get('language')} options={options(everyone.flatMap(p => p.languages))} onChange={v => set('language', v)} />
        <Select label="Open to" any="Any offer" value={get('deal')} options={modes.map(m => [m, modeNames[m]] as [string, string])} onChange={v => set('deal', v)} />
        {creator && <Fee name="maxfee" label="Starting fee up to" filters={filters} />}
        <div className="filter-pills">
          <Toggle name="remote" label="Remote" filters={filters} />
          <Toggle name="open" label="Taking requests" filters={filters} />
        </div>
      </FilterBar>
      <Tally
        text={count(found.length, creator ? 'creator' : 'brand')} filters={filters} clearable={found.length > 0}
        note={creator && amount(get('maxfee')) !== null ? rateNote : undefined}
      />
      {found.length
        ? <ul className="tiles" aria-label={title}>{found.map((p, i) => <PersonTile key={p.id} p={p} eager={i < 2} />)}</ul>
        : (
          <Empty title={everyone.length ? 'No one matches all of that' : `No ${title.toLowerCase()} have published yet`}>
            {everyone.length
              ? <><p>Try a wider city or drop a filter.</p><Button onClick={filters.clear}>Clear filters</Button></>
              : <><p>You could be the first.</p><Link to={`/${role}/signup`} className="btn solid">Join as a {role}</Link></>}
          </Empty>
        )}
    </Page>
  )
}

const rewards: [string, string][] = [['cash', 'Includes cash'], ['perk', 'Includes perks'], ['unpaid', 'Unpaid'], ['gift', 'Gift']]
const sources: [string, string][] = [['brand', 'Brands'], ['creator', 'Creators']]

export function Briefs() {
  const { briefs, profiles, blocked } = useData()
  const filters = useFilters()
  const { get, set } = filters
  const live = briefs.filter(b => isOpen(b) && !blocked.includes(b.ownerId))
  const found = filterBriefs(briefs, filters.params, profiles, blocked)
  return (
    <Page title="Casting calls" intro="Each one is a brief with its terms up front." aside={<Link to="/briefs/new" className="btn solid">Post a call</Link>}>
      <CallTabs />
      <FilterBar
        label="Search briefs" filters={filters}
        on={[
          rewards.find(([value]) => value === get('reward'))?.[1] ?? null, get('category'), get('language'),
          sources.find(([value]) => value === get('from'))?.[1] ?? null, feeText(filters, 'minfee', 'from'), get('remote') === '1' && 'Remote',
        ]}
      >
        <Select label="Offer" any="Any" value={get('reward')} options={rewards} onChange={v => set('reward', v)} />
        <Select label="Craft" any="Any" value={get('category')} options={options(live.map(b => b.category))} onChange={v => set('category', v)} />
        <Select label="Language" any="Any" value={get('language')} options={options(live.flatMap(b => b.languages))} onChange={v => set('language', v)} />
        <Select label="From" any="Anyone" value={get('from')} options={sources} onChange={v => set('from', v)} />
        <Fee name="minfee" label="Cash fee from" filters={filters} />
        <div className="filter-pills"><Toggle name="remote" label="Remote" filters={filters} /></div>
      </FilterBar>
      <Tally text={count(found.length, 'open brief')} filters={filters} clearable={found.length > 0} note={amount(get('minfee')) !== null ? cashNote : undefined} />
      {found.length
        ? <ul className="brief-list" aria-label="Open briefs">{found.map(b => <BriefRow key={b.id} b={b} />)}</ul>
        : (
          <Empty title={live.length ? 'No brief matches all of that' : 'No open briefs right now'}>
            {live.length
              ? <Button onClick={filters.clear}>Clear filters</Button>
              : <><p>Post one, or pitch your own idea to someone directly.</p><Link to="/creators" className="btn solid">Browse creators</Link></>}
          </Empty>
        )}
    </Page>
  )
}
