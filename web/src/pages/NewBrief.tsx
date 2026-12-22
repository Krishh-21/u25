import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../../../shared/api.ts'
import { modes } from '../../../shared/contracts.ts'
import type { BriefDraft } from '../../../shared/contracts.ts'
import { Page } from '../components/layout.tsx'
import { DealSheet, TermsForm } from '../components/terms.tsx'
import { Upload } from '../components/Upload.tsx'
import { Button, Chips, differs, Form, Select, sent, Switch, Text, UnsavedGuard } from '../components/ui.tsx'
import { crafts, languages } from '../lib/discover.ts'
import { indiaToday } from '../lib/format.ts'
import { useData, useMe, useStore } from '../lib/store.tsx'
import { blankTerms, cleanTerms, termsProblems } from '../lib/terms.ts'
import { PublishFirst } from './Offer.tsx'

export default function NewBrief() {
  const me = useMe()
  const { briefs } = useData()
  const { run } = useStore()
  const navigate = useNavigate()
  const [tried, setTried] = useState(false)
  const [start] = useState<BriefDraft>(() => ({
    title: '', description: '', category: '', location: '', remote: false, languages: [], image: '', deadline: '', terms: blankTerms(me.currency),
  }))
  const [b, setB] = useState(start)
  if (!me.published) return <PublishFirst next="/briefs/new" />
  const set = (part: Partial<BriefDraft>) => setB(old => ({ ...old, ...part }))
  const terms = termsProblems(b.terms, { notBefore: b.deadline })
  const errors = {
    title: b.title.trim().length < 3 ? 'Add at least 3 characters.' : undefined,
    description: b.description.trim().length < 10 ? 'Add a little more, at least 10 characters.' : undefined,
    category: b.category ? undefined : 'Pick a craft.',
    location: !b.location.trim() && !b.remote ? 'Add a place, or turn on remote.' : undefined,
    deadline: !b.deadline ? 'Pick a date.' : b.deadline < indiaToday() ? 'Pick today or later.' : undefined,
  }
  const shown: Partial<typeof errors> = tried ? errors : {}
  const submit = async () => {
    setTried(true)
    if (Object.values(errors).some(Boolean) || Object.keys(terms).length) return false as const
    const known = new Set(briefs.map(x => x.id))
    const result = await run(() => api.brief({
      ...b, title: b.title.trim(), description: b.description.trim(), location: b.location.trim(), terms: cleanTerms(b.terms),
    }), 'Your brief is live')
    if (!result.ok) return result.message
    const made = result.data.briefs.find(x => x.ownerId === me.id && !known.has(x.id))
    navigate(made ? `/briefs/${made.id}` : '/workspace', sent)
    return null
  }
  return (
    <Page title="Post a brief" className="offer">
      <UnsavedGuard when={differs(b, start)} title="Leave this brief?" body="It hasn’t been posted, and what you wrote will be lost." stay="Keep writing" />
      <div className="split">
        <Form onSubmit={submit}>
          {busy => (
            <>
              <Text label="Title" value={b.title} max={100} error={shown.title} onChange={title => set({ title })} placeholder={me.role === 'brand' ? 'Film our Sunday service' : 'Dancer wanted for a rooftop film'} />
              <Text label="The idea" rows={6} value={b.description} max={1800} error={shown.description} onChange={description => set({ description })} />
              <Upload label="Cover photo" shape="wide" value={b.image} onChange={image => set({ image })} />
              <div className="pair">
                <Select label="Craft" any="Choose one" value={b.category} options={crafts} error={shown.category} onChange={category => set({ category })} />
                <Text label="Applications close" type="date" min={indiaToday()} value={b.deadline} error={shown.deadline} onChange={deadline => set({ deadline })} />
              </div>
              <Text label="Where" value={b.location} max={70} error={shown.location} onChange={location => set({ location })} placeholder={me.city || 'City or neighbourhood'} />
              <Switch label="Remote works too" checked={b.remote} onChange={remote => set({ remote })} />
              <Chips legend="Languages needed (optional)" noun="language" max={12} suggestions={languages} value={b.languages} onChange={value => set({ languages: value })} />
              <TermsForm value={b.terms} onChange={t => set({ terms: t })} problems={tried ? terms : {}} modes={modes} maker="the creator" payer="You" />
              <Button type="submit" look="accent" className="big" busy={busy}>Post brief</Button>
            </>
          )}
        </Form>
        <aside className="offer-preview">
          <p className="credit">{b.title.trim() || 'Untitled brief'}</p>
          <DealSheet terms={cleanTerms(b.terms)} maker="The creator" payer="You" label="What you’re offering" />
          <p className="fine">Creators can apply with these terms or suggest changes. You can accept more than one.</p>
        </aside>
      </div>
    </Page>
  )
}
