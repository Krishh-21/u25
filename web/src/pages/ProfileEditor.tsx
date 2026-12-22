import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../../../shared/api.ts'
import type { ProfileFields } from '../../../shared/contracts.ts'
import { Page } from '../components/layout.tsx'
import { AcceptFields, cleanWork, FeeFields, isBlank, parseFee, PlaceFields, PortfolioFields, workProblem } from '../components/profile-fields.tsx'
import { Upload } from '../components/Upload.tsx'
import { Button, Chips, Form, Switch, Text, UnsavedGuard } from '../components/ui.tsx'
import { crafts, formats, languages, pickFields, profileProblems } from '../lib/discover.ts'
import { safeUrl } from '../lib/format.ts'
import { useData, useMe, useStore } from '../lib/store.tsx'

const MAX_LINKS = 6
/** Visibility is left out on purpose. Only the Publish and Hide buttons change it. */
type Edits = Partial<Omit<ProfileFields, 'published'>>

export default function ProfileEditor() {
  const me = useMe()
  const { check } = useData()
  const { run, act, say } = useStore()
  // Only what was changed here is kept and sent. Everything else follows the account, so saving can’t undo another tab.
  const [edits, setEdits] = useState<Edits>({})
  const [typedFee, setTypedFee] = useState<string | null>(null)
  const [tried, setTried] = useState(false)
  const f = { ...pickFields(me), ...edits }
  const fee = typedFee ?? (me.startingFee ? String(me.startingFee) : '')
  const dirty = typedFee !== null || Object.keys(edits).length > 0
  const set = (part: Edits) => setEdits(old => ({ ...old, ...part }))
  const amount = parseFee(fee)
  const badLink = (url: string) => url.trim() && !safeUrl(url.trim()) ? 'Use a full link that starts with https://' : undefined
  const nameError = f.name.trim().length < 2 ? 'Add a name with at least 2 characters.' : undefined
  const missing = profileProblems(f)
  const checking = check?.status === 'pending' || check?.status === 'approved'
  const endsCheck = checking && (f.name.trim() !== me.name || !f.links.some(link => link.trim() === check.url))

  const save = async (publish: boolean) => {
    setTried(true)
    const work = f.portfolio.some(w => Object.values(workProblem(w)).some(Boolean))
    if (nameError || work || amount === null || f.links.some(badLink)) return false as const
    if ((publish || me.published) && missing.length) return `To be listed, add ${missing.join(', ')}.`
    if (!dirty && !publish) {
      say('Nothing to save yet')
      return null
    }
    const fields: Edits = { ...edits }
    for (const key of ['name', 'headline', 'city', 'country', 'bio'] as const) if (key in fields) fields[key] = f[key].trim()
    if (fields.links) fields.links = f.links.map(l => l.trim()).filter(Boolean)
    if (fields.portfolio) fields.portfolio = cleanWork(f.portfolio.filter(w => !isBlank(w)))
    if (typedFee !== null) fields.startingFee = amount
    const result = await run(() => api.edit(publish ? { ...fields, published: true } : fields), publish ? 'You’re on the lineup' : 'Profile saved')
    if (!result.ok) return result.message
    // Anything typed while this was on its way is still unsaved.
    setEdits(now => now === edits ? {} : now)
    setTypedFee(now => now === typedFee ? null : now)
    setTried(false)
    return null
  }
  const publish = async () => {
    const problem = await save(true)
    if (problem) say(problem, true)
    else if (problem === false) say('Fix the marked fields first.', true)
  }
  const brand = me.role === 'brand'
  return (
    <Page
      title="Edit profile" className="editor"
      aside={<Link to={`/p/${me.handle}`} className="btn line">View profile</Link>}
    >
      <UnsavedGuard when={dirty} />
      <Form onSubmit={() => save(false)}>
        {busy => (
          <>
            <section>
              <h2>Basics</h2>
              <div>
                <Upload label={brand ? 'Logo or photo' : 'Profile photo'} value={f.avatar} onChange={avatar => set({ avatar })} />
                <Text label="Name" value={f.name} max={60} error={tried ? nameError : undefined} onChange={name => set({ name })} />
                <Text label="Headline" value={f.headline} max={90} onChange={headline => set({ headline })} />
                <PlaceFields value={f} set={set} />
                <Text label="About" value={f.bio} max={900} rows={5} onChange={bio => set({ bio })} />
              </div>
            </section>
            <section>
              <h2>Work</h2>
              <div><PortfolioFields value={f.portfolio} tried={tried} onChange={portfolio => set({ portfolio })} /></div>
            </section>
            <section>
              <h2>{brand ? 'Interests' : 'Craft'}</h2>
              <div>
                <Chips legend={brand ? 'Fields' : 'Crafts'} noun={brand ? 'field' : 'craft'} max={8} suggestions={crafts} value={f.categories} onChange={categories => set({ categories })} />
                <Chips legend={brand ? 'Formats you need' : 'Formats'} noun="format" max={10} suggestions={formats} value={f.formats} onChange={value => set({ formats: value })} />
                <Chips legend="Languages" noun="language" max={12} suggestions={languages} value={f.languages} onChange={value => set({ languages: value })} />
              </div>
            </section>
            <section>
              <h2>Offers</h2>
              <div>
                <AcceptFields value={f} set={set} />
                {!brand && (
                  <FeeFields
                    text={fee} value={f} set={set} error={tried && amount === null ? 'Add a valid amount, or leave it empty.' : undefined}
                    onText={setTypedFee}
                  />
                )}
                <Switch label="Taking direct requests" note="Turn this off for a break. Your profile stays up." checked={f.available} onChange={available => set({ available })} />
              </div>
            </section>
            <section>
              <h2>Links</h2>
              <div>
                {[...f.links, ...f.links.length < MAX_LINKS ? [''] : []].map((url, i) => (
                  <Text
                    key={i} type="url" label={i === 0 && brand ? 'Website' : `Web link ${i + 1}`} placeholder="https://" max={500} value={url} error={tried ? badLink(url) : undefined}
                    onChange={next => set({ links: i < f.links.length ? f.links.map((l, k) => k === i ? next : l) : [...f.links, next] })}
                  />
                ))}
              </div>
            </section>
            <div className="save-bar">
              <p>
                {me.published ? 'Listed publicly.' : missing.length ? `Private. To publish, add ${missing.join(', ')}.` : 'Private. Ready when you are.'}
                {dirty && ' Unsaved changes.'}
                {endsCheck && ' Saving this name or these links will end your profile check.'}
              </p>
              {me.published
                ? <Button look="quiet" disabled={busy} onClick={() => act(() => api.edit({ published: false }), 'Your profile is hidden')}>Hide profile</Button>
                : <Button look="accent" disabled={busy} onClick={publish}>Publish profile</Button>}
              <Button type="submit" busy={busy}>Save changes</Button>
            </div>
          </>
        )}
      </Form>
    </Page>
  )
}
