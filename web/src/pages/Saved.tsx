import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Page } from '../components/layout.tsx'
import { BriefRow, CollabRow, PersonTile } from '../components/people.tsx'
import { Empty } from '../components/ui.tsx'
import { useData, useMe } from '../lib/store.tsx'

function Group({ title, look, children }: { title: string, look?: string, children: ReactNode[] }) {
  if (!children.length) return null
  return <section className="saved-set"><h2>{title}</h2><ul className={look}>{children}</ul></section>
}

export default function Saved() {
  const me = useMe()
  const { saved, profiles, briefs, collabs } = useData()
  const tiles = (role: 'creator' | 'brand') =>
    profiles.filter(p => p.role === role && saved.includes(p.id)).map(p => <PersonTile key={p.id} p={p} level={3} />)
  const creators = tiles('creator')
  const brands = tiles('brand')
  const calls = briefs.filter(b => saved.includes(b.id))
  const applicants = collabs.filter(c => saved.includes(c.id))
  const any = creators.length + brands.length + calls.length + applicants.length > 0
  return (
    <Page title="Saved" intro={any && 'Only you can see this list.'}>
      {!any && (
        <Empty title="Nothing saved yet">
          <p>Use the bookmark on a person or a brief to keep it here.</p>
          <Link to="/creators" className="btn solid">Browse creators</Link>
        </Empty>
      )}
      <Group title="Applicants">{applicants.map(c => <CollabRow key={c.id} c={c} me={me} />)}</Group>
      <Group title="Creators" look="tiles">{creators}</Group>
      <Group title="Brands" look="tiles">{brands}</Group>
      <Group title="Briefs" look="brief-list">{calls.map(b => <BriefRow key={b.id} b={b} level={3} />)}</Group>
    </Page>
  )
}
