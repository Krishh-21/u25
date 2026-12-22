import { useState } from 'react'
import type { ReactNode } from 'react'
import { currencies } from '../../../shared/contracts.ts'
import type { Mode, Terms } from '../../../shared/contracts.ts'
import { count, day, hasCash, hasPerk, indiaToday, modeNames, modeNotes, money } from '../lib/format.ts'
import { useT } from '../lib/language.tsx'
import { useSite } from '../lib/store.tsx'
import { limits } from '../lib/terms.ts'
import type { Problems } from '../lib/terms.ts'
import { Choice, Field, Select, Switch, Text } from './ui.tsx'

const paymentIdeas = ['Within 7 days of approval', 'Half upfront, half on approval', 'In full before the shoot']
const rightsIdeas = ['Organic reposts with credit for 30 days', 'Portfolio use only', 'Organic and paid ads for 90 days']

function Ideas({ items, onPick, label }: { items: string[], onPick: (text: string) => void, label: string }) {
  return (
    <span className="ideas" role="group" aria-label={label}>
      {items.map(item => <button key={item} type="button" onClick={() => onPick(item)}>{item}</button>)}
    </span>
  )
}

export function Disclosure() {
  return (
    <p className="note">
      If you post about something you were paid for or given, India’s advertising rules expect a clear label, such as “Ad”, where people will see it.
    </p>
  )
}

/** `maker` and `payer` are the names shown in the form, for example "You" and "Loop Cafe". */
export function TermsForm({ value, onChange, problems, modes, maker, payer }: {
  value: Terms, onChange: (terms: Terms) => void, problems: Problems, modes: readonly Mode[], maker: string, payer: string
}) {
  const set = (part: Partial<Terms>) => onChange({ ...value, ...part })
  const [fee, setFee] = useState(value.fee ? String(value.fee) : '')
  const gift = value.mode === 'gift'
  const you = maker === 'You'
  const site = useSite()
  const from = payer === 'You' ? 'you' : payer
  return (
    <div className="terms-form">
      <Choice
        legend={you ? 'What do you get?' : `What does ${maker} get?`} value={value.mode} onChange={mode => set({ mode })}
        options={modes.map(mode => ({ value: mode, label: modeNames[mode], note: modeNotes[mode] }))}
      />
      {hasCash(value.mode) && (
        <div className="pair">
          <Field label="Fee" error={problems.fee} hint={site ? `Paid by ${from}. Featfolk doesn’t hold it.` : `Paid by ${from}, outside Featfolk.`}>
            {control => (
              <input
                {...control} inputMode="decimal" autoComplete="off" value={fee}
                onChange={e => {
                  setFee(e.target.value)
                  set({ fee: Number(e.target.value.replaceAll(',', '') || 0) })
                }}
              />
            )}
          </Field>
          <Select label="Currency" value={value.currency} options={currencies} onChange={currency => set({ currency: currency as Terms['currency'] })} />
        </div>
      )}
      {hasCash(value.mode) && (
        <div>
          <Text label="When it’s paid" value={value.payment} max={limits.payment} error={problems.payment} onChange={payment => set({ payment })} />
          <Ideas label="Payment suggestions" items={paymentIdeas} onPick={payment => set({ payment })} />
        </div>
      )}
      {hasPerk(value.mode) && (
        <Text
          label="The perk" value={value.perk} max={limits.perk} rows={2} error={problems.perk} onChange={perk => set({ perk })}
          hint="What it is, how it arrives, and who covers delivery or travel."
        />
      )}
      {!gift && (
        <>
          <Text
            label="The work" value={value.work} max={limits.work} rows={4} error={problems.work} onChange={work => set({ work })}
            hint="Formats, lengths and quantities. Say what each person brings."
          />
          <div>
            <Text
              label="Usage rights" value={value.rights} max={limits.rights} rows={2} error={problems.rights} onChange={rights => set({ rights })}
              hint="Where the work can appear, for how long, and any exclusivity."
            />
            <Ideas label="Usage suggestions" items={rightsIdeas} onPick={rights => set({ rights })} />
          </div>
          <Text
            label={value.mode === 'unpaid' ? 'Credit' : 'Credit (optional)'} value={value.credit} max={limits.credit} error={problems.credit}
            onChange={credit => set({ credit })}
          />
        </>
      )}
      <div className="pair">
        <Text label={gift ? 'Arrives by' : 'Due'} type="date" min={indiaToday()} value={value.due} error={problems.due} onChange={due => set({ due })} />
        {!gift && (
          <Select
            label="Revision rounds" value={String(value.revisions)} error={problems.revisions}
            options={Array.from({ length: 11 }, (_, i) => String(i))} onChange={n => set({ revisions: Number(n) })}
          />
        )}
      </div>
      {gift
        ? <p className="note">A gift asks for nothing back. {you ? 'You don’t' : `${maker} doesn’t`} have to post, credit or deliver anything.</p>
        : <Switch label="Public post required" note="Leave this off when handing over files is enough." checked={value.posting} onChange={posting => set({ posting })} />}
      {(gift || value.posting) && value.mode !== 'unpaid' && <Disclosure />}
    </div>
  )
}

/** The agreement as both people read it. Pass `before` to mark what moved since the previous version. */
export function DealSheet({ terms: t, before, maker, payer, label }: {
  terms: Terms, before?: Terms, maker: string, payer: string, label: string
}) {
  const tr = useT()
  const row = (name: string, now: string, was: string | undefined) => {
    if (!now && !was) return null
    const moved = before && was !== now
    return (
      <div className={moved ? 'moved' : undefined}>
        <dt>{tr(name)}</dt>
        <dd>{moved && was && <del>{was}</del>}<span>{now || tr('Removed')}</span></dd>
      </div>
    )
  }
  const line = (read: (terms: Terms) => string) => [read(t), before && read(before)] as const
  const makerGets = maker === 'You' ? 'You get' : tr('{name} gets', { name: maker })
  const makerDoes = maker === 'You' ? 'You make' : tr('{name} makes', { name: maker })
  let body: ReactNode = (
    <>
      {row(makerDoes, ...line(x => x.work))}
      {row('Usage', ...line(x => x.rights))}
      {row('Credit', ...line(x => x.credit))}
      {row('Public post', ...line(x => x.mode === 'gift' ? '' : tr(x.posting ? 'Required' : 'Not required')))}
      {row('Revisions', ...line(x => x.mode === 'gift' ? '' : count(x.revisions, 'round')))}
    </>
  )
  if (t.mode === 'gift' && !before?.work) body = row('In return', tr('Nothing owed in return'), undefined)
  return (
    <section className="sheet" aria-label={label}>
      <dl>
        <div className={before && (before.fee !== t.fee || before.currency !== t.currency || before.mode !== t.mode) ? 'headline moved' : 'headline'}>
          <dt>{tr(makerGets)}</dt>
          <dd>
            {before && hasCash(before.mode) && (before.fee !== t.fee || before.currency !== t.currency) && <del>{money(before.fee, before.currency)}</del>}
            <strong>{hasCash(t.mode) && t.fee > 0 ? money(t.fee, t.currency) : tr(t.mode === 'unpaid' ? 'Credit, no pay' : modeNames[t.mode])}</strong>
          </dd>
        </div>
        {row(t.mode === 'gift' ? 'The gift' : 'Perk', ...line(x => x.perk))}
        {row('Paid', ...line(x => x.payment))}
        {body}
        {row(t.mode === 'gift' ? 'Arrives by' : 'Due', ...line(x => x.due ? day(x.due) : ''))}
        {(hasCash(t.mode) || hasPerk(t.mode)) && row('Provided by', payer === 'You' ? tr('You') : payer, before && (payer === 'You' ? tr('You') : payer))}
      </dl>
    </section>
  )
}
