import { useState } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { api } from '../../../shared/api.ts'
import type { ProfileFields, Work } from '../../../shared/contracts.ts'
import { useTitle } from '../components/layout.tsx'
import { Pic } from '../components/people.tsx'
import { AcceptFields, cleanWork, FeeFields, isBlank, MAX_PIECES, parseFee, PieceFields, PlaceFields, workProblem } from '../components/profile-fields.tsx'
import { Upload } from '../components/Upload.tsx'
import { Button, Chips, Form, sent, Text, UnsavedGuard } from '../components/ui.tsx'
import { crafts, languages, pickFields } from '../lib/discover.ts'
import { place, safeNext } from '../lib/format.ts'
import { useMe, useStore } from '../lib/store.tsx'

const blank: Work = { title: '', image: '', url: '', role: '' }

export default function Onboarding() {
  const me = useMe()
  const { run } = useStore()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const next = params.get('next')
  // Setup only ever edits a private profile. One that was public already belongs in the editor.
  const [wasPublic] = useState(me.published)
  const [publishing, setPublishing] = useState(false)
  const [step, setStep] = useState(0)
  const [tried, setTried] = useState(false)
  const [touched, setTouched] = useState(false)
  const [f, setF] = useState<ProfileFields>(() => pickFields(me))
  const [fee, setFee] = useState(me.startingFee ? String(me.startingFee) : '')
  const [piece, setPiece] = useState(blank)
  const set = (part: Partial<ProfileFields>) => { setTouched(true); setF(old => ({ ...old, ...part })) }
  const brand = me.role === 'brand'
  const titles = [brand ? 'Introduce the brand' : 'Introduce yourself', brand ? 'What are you into?' : 'What do you make?', 'What’s welcome?', 'Show one thing']
  useTitle(titles[step])
  if (wasPublic) return <Navigate to={next ? safeNext(next) : '/workspace/profile'} replace />
  // Published from another tab since. What was typed stays on screen to copy.
  const overtaken = me.published && !publishing
  const full = me.portfolio.length >= MAX_PIECES
  const adding = !full && !isBlank(piece)

  const problems = [
    {
      headline: f.headline.trim().length < 2 ? 'Add a line about what you do.' : undefined,
      city: !f.city.trim() && !f.remote ? 'Add a city, or turn on remote.' : undefined,
      country: f.country.trim() ? undefined : 'Add a country.',
    },
    { categories: f.categories.length ? undefined : 'Pick at least one.' },
    { accepts: f.accepts.length ? undefined : 'Pick at least one.', fee: parseFee(fee) === null ? 'Add a valid amount, or leave it empty.' : undefined },
    adding ? workProblem(piece) : {},
  ] as const
  const parts = [
    { headline: f.headline.trim(), city: f.city.trim(), country: f.country.trim(), remote: f.remote, avatar: f.avatar },
    { categories: f.categories, languages: f.languages },
    { accepts: f.accepts, startingFee: parseFee(fee) ?? 0, currency: f.currency },
    // Only the new piece. The service puts it in front of whatever is there by then.
    adding ? { portfolio: cleanWork([piece]) } : {},
  ]
  const last = step === parts.length - 1
  const save = (publish: boolean) => {
    setTried(true)
    if (overtaken) return false as const
    if (Object.values(problems[step]).some(Boolean)) return false as const
    const part = publish ? { ...parts[step], published: true } : parts[step]
    if (last && !Object.keys(part).length) return leave()
    setPublishing(publish)
    return run(() => api.edit(part, 'onboarding'), publish ? 'You’re on the lineup' : undefined).then(r => {
      if (!r.ok) {
        setPublishing(false)
        return r.message
      }
      if (last) {
        // A second press before the page changes would add the same piece again.
        setPiece(blank)
        return leave()
      }
      setTried(false)
      setTouched(false)
      setStep(step + 1)
      window.scrollTo(0, 0)
      return null
    })
  }
  const leave = async () => {
    navigate(safeNext(next), sent)
    return null
  }
  const show = tried
  return (
    <div className="onboarding">
      <UnsavedGuard when={touched || !isBlank(piece)} body="This step hasn’t been saved yet." />
      <div className="onboarding-form">
        <p className="steps" aria-label={`Step ${step + 1} of ${titles.length}`} role="img">
          {titles.map((t, i) => <span key={t} className={i <= step ? 'on' : undefined} />)}
        </p>
        <h1>{titles[step]}</h1>
        <Form key={step} onSubmit={pressed => save(last && pressed !== 'private')}>
          {busy => (
            <>
              {step === 0 && (
                <>
                  <Upload label={brand ? 'Logo or photo' : 'Profile photo'} value={f.avatar} onChange={avatar => set({ avatar })} />
                  <Text
                    label="One line about what you do" value={f.headline} max={90} error={show ? problems[0].headline : undefined}
                    placeholder={brand ? 'Small-batch coffee, big on music' : 'Stylist with a thing for colour'} onChange={headline => set({ headline })}
                  />
                  <PlaceFields value={f} set={set} error={show ? problems[0].city : undefined} countryError={show ? problems[0].country : undefined} />
                </>
              )}
              {step === 1 && (
                <>
                  <Chips legend={brand ? 'Fields' : 'Crafts'} noun={brand ? 'field' : 'craft'} max={8} suggestions={crafts} value={f.categories} error={show ? problems[1].categories : undefined} onChange={categories => set({ categories })} />
                  <Chips legend="Languages" noun="language" max={12} suggestions={languages} value={f.languages} onChange={value => set({ languages: value })} />
                </>
              )}
              {step === 2 && (
                <>
                  <AcceptFields value={f} set={set} error={show ? problems[2].accepts : undefined} />
                  {!brand && <FeeFields text={fee} onText={text => { setTouched(true); setFee(text) }} value={f} set={set} error={show ? problems[2].fee : undefined} />}
                </>
              )}
              {step === 3 && (
                <>
                  {full
                    ? (
                      <div className="note stack">
                        <p>You already have {MAX_PIECES} pieces, which is the most a profile can show. {isBlank(piece) ? 'You can publish as it is, or make room first.' : 'The one below won’t be added, so copy anything you want to keep.'}</p>
                        <Link to="/workspace/profile">Edit your work</Link>
                      </div>
                    )
                    : <p>{brand ? 'A product, a space or a past campaign.' : 'Finished or not, paid or not.'} You can skip this and add work later.</p>}
                  {(!full || !isBlank(piece)) && <PieceFields w={piece} onChange={setPiece} problem={show ? problems[3] : {}} />}
                </>
              )}
              {overtaken && (
                <div className="note stack" role="status">
                  <p>Your profile is public now, so nothing more is saved from here. Copy anything you want to keep, then carry on in the editor.</p>
                  <Link to="/workspace/profile" className="btn solid">Open the profile editor</Link>
                </div>
              )}
              <div className="row dock">
                {!overtaken && <Button type="submit" look="accent" className="big" busy={busy}>{last ? 'Publish profile' : 'Continue'}</Button>}
                {last && !overtaken && <Button type="submit" look="line" value="private" disabled={busy}>Keep it private for now</Button>}
                {step > 0 && <Button look="quiet" disabled={busy} onClick={() => { setStep(step - 1); setTried(false) }}>Back</Button>}
              </div>
            </>
          )}
        </Form>
        {!last && !overtaken && <p className="fine">Saved as a private draft as you go. <Link to={next ? safeNext(next) : '/workspace'}>Finish later</Link></p>}
      </div>
      <aside className="preview-card" aria-hidden>
        <Pic src={f.avatar} alt="" seed={me.name} />
        <p className="half-name">{me.name}</p>
        <p>{f.headline || 'Your one line goes here'}</p>
        <p className="meta">{[f.categories.slice(0, 3).join(', '), place(f)].filter(Boolean).join(' / ')}</p>
      </aside>
    </div>
  )
}
