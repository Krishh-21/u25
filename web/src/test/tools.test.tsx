// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { Campaign, Collab, Draft, HistoryItem } from '../../../shared/contracts.ts'
import { progress } from '../lib/campaigns.ts'
import { clock, linkAt, seconds } from '../lib/clock.ts'
import { hindi } from '../lib/hindi.ts'
import { matches, reasons } from '../lib/match.ts'
import { describe as say } from '../lib/notices.ts'
import { brief, cafe, collab, fail, mira, open, person, server, snapshot, tara, terms } from './kit.test.util.tsx'

const paid = { ...terms, mode: 'paid' as const, perk: '' }
const call = brief('b1', { category: 'Fashion', location: 'Mumbai', languages: ['Hindi'], terms: paid })
const sent = (at = '2026-12-10T10:00:00.000Z', actorId = 'mira'): HistoryItem => ({ action: 'propose', actorId, at, text: 'I would love to', terms: paid })
const applied = (id: string, makerId: string, over: Partial<Collab> = {}) => collab(id, { senderId: makerId, makerId, briefId: 'b1', terms: paid, title: 'Summer', ...over })
const accepted: HistoryItem[] = [sent(), { action: 'accept', actorId: 'cafe', at: '2026-12-11T10:00:00.000Z' }]
afterEach(() => { localStorage.clear(); document.documentElement.lang = '' })

describe('matching', () => {
  it('gives plain reasons and only suggests people who can be asked', () => {
    expect(reasons(call, { ...tara, signals: ['on-time'] })).toEqual([
      'Works in fashion', 'Speaks Hindi', 'Based in Mumbai', 'Starts at ₹5,000, within your fee', 'Open to paid offers', 'Delivers on time',
    ])
    const far = person('zoya', { city: 'Pune', languages: [], startingFee: 90000 })
    const all = [cafe, far, tara, mira, person('away', { available: false }), person('hidden', { published: false }), person('gone')]
    expect(matches(call, all, new Set(['gone'])).map(m => m.p.id)).toEqual(['tara', 'zoya'])
    expect(reasons({ ...call, remote: true }, { ...far, remote: true })).toContain('Works remotely')
  })
  it('starts an offer from the brief', async () => {
    const { user, at } = open('/briefs/b1', { me: cafe, briefs: [call] })
    const fits = await screen.findByRole('region', { name: 'Creators who fit' })
    expect(fits).toHaveTextContent('Speaks Hindi')
    await user.click(within(fits).getByRole('link', { name: 'Ask Tara Rao' }))
    expect(at()).toBe('/propose/tara?brief=b1')
    expect(await screen.findByLabelText('Title')).toHaveValue('Summer menu film')
    expect(screen.getByLabelText('The work')).toHaveValue(paid.work)
    expect(screen.getByLabelText('Due')).toHaveValue(paid.due)
    expect(screen.getByText(/Filled in from your brief/)).toBeInTheDocument()
  })
})

describe('applicants', () => {
  const rows = [applied('c1', 'mira'), applied('c2', 'tara', { terms: { ...paid, fee: 9500 } }), applied('c3', 'kabir', { stage: 'active' })]
  const board = () => open('/briefs/b1', { me: cafe, briefs: [call], collabs: rows, saved: ['c2'] })
  it('filters, and puts chosen people side by side', async () => {
    const { user } = board()
    await user.click(await screen.findByRole('radio', { name: 'To answer (2)' }))
    const list = screen.getByRole('list', { name: 'Applicants' })
    expect(within(list).queryByText('Kabir Rao')).toBeNull()
    await user.click(screen.getByRole('checkbox', { name: 'Select Mira Rao' }))
    expect(screen.queryByRole('button', { name: 'Compare' })).toBeNull()
    await user.click(screen.getByRole('checkbox', { name: 'Select Tara Rao' }))
    await user.click(screen.getByRole('button', { name: 'Compare' }))
    const table = within(screen.getByRole('dialog', { name: 'Side by side' })).getByRole('table')
    expect(within(table).getByRole('columnheader', { name: /Tara Rao/ })).toBeInTheDocument()
    expect(within(table).getByRole('row', { name: /Asking for/ })).toHaveTextContent('₹8,000₹9,500')
    await user.click(screen.getByRole('button', { name: 'Close' }))
    await user.click(screen.getByRole('radio', { name: 'Agreed (1)' }))
    // Ticks on people who are no longer listed must not count.
    expect(screen.getByRole('group', { name: 'Selected applicants' })).toHaveTextContent('Select people')
  })
  it('answers several people, and never writes twice after a failure', async () => {
    const { user } = board()
    for (const name of ['Mira', 'Tara']) await user.click(await screen.findByRole('checkbox', { name: `Select ${name} Rao` }))
    server.on('POST collabs/c1/events', () => ({ collabs: rows.map(c => c.id === 'c1' ? { ...c, stage: 'declined' as const, version: 2 } : c) }))
    server.on('POST collabs/c2/events', () => fail(503, 'BUSY', 'Try again shortly.'))
    await user.click(screen.getByRole('button', { name: 'Decline' }))
    const dialog = screen.getByRole('dialog', { name: 'Decline 2 applications?' })
    await user.type(within(dialog).getByLabelText('Note (optional)'), 'Thank you both')
    await user.click(within(dialog).getByRole('button', { name: 'Decline' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Sent to 1 of 2. Tara Rao wasn’t reached: Try again shortly.')
    server.on('POST collabs/c2/events', () => ({}))
    await user.click(within(dialog).getByRole('button', { name: 'Decline' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(server.sent('POST collabs/c1/events')).toEqual([{ action: 'decline', version: 1, text: 'Thank you both' }])
    expect(server.sent('POST collabs/c2/events')).toHaveLength(2)
  })
  it('needs words before it messages people', async () => {
    const { user } = board()
    await user.click(await screen.findByRole('checkbox', { name: 'Select Kabir Rao' }))
    await user.click(screen.getByRole('button', { name: 'Message' }))
    await user.click(screen.getByRole('button', { name: 'Send' }))
    expect(screen.getByText('Write something first.')).toBeInTheDocument()
    expect(server.sent('POST collabs/c3/events')).toEqual([])
    await user.type(screen.getByLabelText('Message'), 'Shoot moves to nine')
    await user.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(server.sent('POST collabs/c3/events')).toEqual([{ action: 'message', version: 1, text: 'Shoot moves to nine' }]))
  })
})

describe('campaigns', () => {
  const campaign: Campaign = { id: 'k1', name: 'Diwali', currency: 'INR', budget: 20000, createdAt: '2026-12-01T00:00:00.000Z', briefIds: ['b1'], collabIds: ['c9'] }
  const list = [
    applied('c1', 'mira', { stage: 'completed', cashReceived: true, results: [{ id: 'r', url: 'https://a.example/1', views: 1200, likes: 10, savedAt: '2026-12-12T00:00:00.000Z', checked: false }] }),
    applied('c2', 'tara'),
    collab('c9', { stage: 'active', terms: { ...paid, fee: 15000 } }),
    collab('c8', { stage: 'active', terms: paid }),
    applied('c7', 'kabir', { stage: 'active', terms: { ...paid, currency: 'USD', fee: 100 } }),
  ]
  it('adds up only what was agreed, in one currency', () => {
    expect(progress(campaign, list)).toMatchObject({ live: 3, done: 1, pending: 1, committed: 23000, confirmed: 8000, left: -3000, otherCurrency: 1, next: paid.due, posts: 1, views: 1200, comments: 0 })
  })
  it('shows a campaign and changes what is in it', async () => {
    const { user, at } = open('/campaigns', { me: cafe, campaigns: [campaign], collabs: list, briefs: [call] })
    expect(await screen.findByText('₹23,000 agreed of ₹20,000, ₹3,000 over')).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Diwali' }))
    expect(at()).toBe('/campaigns/k1')
    expect(await screen.findByText(/1 project in another currency isn’t in these totals/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Change' }))
    await user.click(screen.getByRole('checkbox', { name: 'Summer menu film' }))
    await user.clear(screen.getByLabelText('Budget (optional)'))
    await user.type(screen.getByLabelText('Budget (optional)'), 'lots')
    await user.click(screen.getByRole('button', { name: 'Save campaign' }))
    expect(screen.getByText(/Use an amount like/)).toBeInTheDocument()
    await user.clear(screen.getByLabelText('Budget (optional)'))
    await user.type(screen.getByLabelText('Budget (optional)'), '30,000')
    await user.click(screen.getByRole('button', { name: 'Save campaign' }))
    await waitFor(() => expect(server.sent('PUT campaigns/k1')).toEqual([{ name: 'Diwali', currency: 'INR', budget: 30000, briefIds: [], collabIds: ['c9'] }]))
    await user.click(screen.getByRole('button', { name: 'Remove' }))
    server.on('DELETE campaigns/k1', () => ({ campaigns: [] }))
    await user.click(screen.getByRole('button', { name: 'Yes, remove' }))
    await waitFor(() => expect(at()).toBe('/campaigns'))
    expect(await screen.findByText('Run several creators as one campaign')).toBeInTheDocument()
  })
  it('opens a new campaign, and turns creators and wrong addresses away kindly', async () => {
    const first = open('/campaigns', { me: cafe, campaigns: [] })
    await first.user.click(await screen.findByRole('button', { name: 'New campaign' }))
    await first.user.click(screen.getByRole('button', { name: 'Save campaign' }))
    expect(screen.getByText('Add a name.')).toBeInTheDocument()
    server.on('POST campaigns', () => ({ campaigns: [{ ...campaign, budget: 0 }] }))
    await first.user.type(screen.getByLabelText('Name'), 'Diwali')
    await first.user.click(screen.getByRole('button', { name: 'Save campaign' }))
    await waitFor(() => expect(first.at()).toBe('/campaigns/k1'))
    await screen.findByRole('heading', { level: 1, name: 'Diwali' })
    expect(screen.getByText('₹0 agreed, no budget set')).toBeInTheDocument()
    first.unmount()
    const lost = open('/campaigns/nope', { me: cafe, campaigns: [] })
    expect(await screen.findByText('We can’t find that campaign')).toBeInTheDocument()
    lost.unmount()
    open('/campaigns', { me: mira })
    expect(await screen.findByText('Campaigns are for brands')).toBeInTheDocument()
  })
})

describe('drafts', () => {
  const photo: Draft = {
    id: 'd1', authorId: 'mira', title: 'First cut', image: '/media/skate.webp', url: '', createdAt: '2026-12-12T00:00:00.000Z',
    notes: [{ id: 'n1', authorId: 'cafe', at: '2026-12-12T01:00:00.000Z', text: 'Lose the lamp', done: false, x: 20, y: 30 }],
  }
  const film: Draft = { id: 'd2', authorId: 'mira', title: 'Rough edit', image: '', url: 'https://youtu.be/abcdefghijk', createdAt: '2026-12-12T00:00:00.000Z', notes: [{ id: 'n2', authorId: 'mira', at: '2026-12-12T01:00:00.000Z', text: 'Music goes here', done: true, seconds: 74 }] }
  const work = (drafts: Draft[] = [], over: Partial<Collab> = {}) => collab('c1', { stage: 'active', version: 2, history: accepted, drafts, ...over })
  it('points at a spot by mouse or by keyboard', async () => {
    const { user } = open('/inbox/c1', { me: cafe, collabs: [work([photo])] })
    const canvas = await screen.findByRole('button', { name: 'Choose a spot on First cut' })
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 100 }) as DOMRect
    fireEvent.click(canvas, { detail: 1, clientX: 50, clientY: 80 })
    const add = async (text: string) => {
      await user.type(screen.getByLabelText('Your note'), text)
      await user.click(screen.getByRole('button', { name: 'Add note' }))
      await waitFor(() => expect(screen.getByLabelText('Your note')).toHaveValue(''))
    }
    await add('Warmer here')
    canvas.focus()
    await user.keyboard('{Enter}{ArrowLeft}{ArrowDown}')
    await add('Crop this')
    await add('Lovely overall')
    expect(server.sent('POST drafts/d1/notes')).toEqual([{ text: 'Warmer here', x: 25, y: 80 }, { text: 'Crop this', x: 48, y: 52 }, { text: 'Lovely overall' }])
    await user.click(screen.getByRole('button', { name: /Sorted: Lose the lamp/ }))
    await waitFor(() => expect(server.sent('PUT notes/n1')).toEqual([{ done: true }]))
    expect(screen.queryByRole('button', { name: 'Share a draft' })).toBeNull()
  })
  it('times notes on a video', async () => {
    const { user } = open('/inbox/c1', { me: cafe, collabs: [work([film])] })
    expect(await screen.findByRole('link', { name: '1:14' })).toHaveAttribute('href', 'https://youtu.be/abcdefghijk?t=74s')
    await user.type(screen.getByLabelText('Time'), 'soon')
    await user.type(screen.getByLabelText('Your note'), 'Cut sooner')
    await user.click(screen.getByRole('button', { name: 'Add note' }))
    expect(screen.getByText('Use minutes and seconds, like 1:05.')).toBeInTheDocument()
    await user.clear(screen.getByLabelText('Time'))
    await user.type(screen.getByLabelText('Time'), '0:14')
    await user.click(screen.getByRole('button', { name: 'Add note' }))
    await waitFor(() => expect(server.sent('POST drafts/d2/notes')).toEqual([{ text: 'Cut sooner', seconds: 14 }]))
  })
  it('lets the maker share one, and keeps old ones readable', async () => {
    const { user, unmount } = open('/inbox/c1', { me: mira, collabs: [work()] })
    await user.click(await screen.findByRole('button', { name: 'Share a draft' }))
    await user.click(screen.getByRole('button', { name: 'Share draft' }))
    expect(screen.getByText('Add a photo first.')).toBeInTheDocument()
    await user.click(screen.getByRole('radio', { name: 'A video or other link' }))
    await user.type(within(screen.getByRole('dialog')).getByLabelText('Name'), 'Rough')
    await user.type(within(screen.getByRole('dialog')).getByLabelText('Link'), 'https://a.example/v')
    await user.click(screen.getByRole('button', { name: 'Share draft' }))
    await waitFor(() => expect(server.sent('POST collabs/c1/drafts')).toEqual([{ title: 'Rough', image: '', url: 'https://a.example/v' }]))
    unmount()
    open('/inbox/c1', { me: cafe, collabs: [work([photo, film], { stage: 'completed' })] })
    expect(await screen.findByText('Lose the lamp')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add note' })).toBeNull()
  })
  it('reads and writes times', () => {
    expect(['1:05', '90', '1:02:03', '1:75', 'a', '1:2:3:4', '99:00:00'].map(seconds)).toEqual([65, 90, 3723, null, null, null, null])
    expect([5, 65, 3723].map(clock)).toEqual(['0:05', '1:05', '1:02:03'])
    expect(linkAt('https://vimeo.com/1', 5)).toBe('https://vimeo.com/1')
  })
})

describe('results', () => {
  const over = (part: Partial<Collab>) => collab('c1', { stage: 'completed', version: 4, terms: paid, history: [...accepted, { action: 'submit', actorId: 'mira', at: '2026-12-12T00:00:00.000Z', url: 'https://youtu.be/abcdefghijk' }], ...part })
  it('takes numbers however they are typed', async () => {
    const { user } = open('/inbox/c1', { me: mira, collabs: [over({ terms: { ...paid, posting: true } })] })
    await user.click(await screen.findByRole('button', { name: 'Add a post' }))
    expect(screen.getByLabelText('Link to the post')).toHaveValue('https://youtu.be/abcdefghijk')
    await user.type(screen.getByLabelText('Likes (optional)'), 'many')
    await user.click(screen.getByRole('button', { name: 'Save results' }))
    expect(screen.getAllByText(/Use a whole number/)).toHaveLength(2)
    await user.type(screen.getByLabelText('Views'), '12,500')
    await user.clear(screen.getByLabelText('Likes (optional)'))
    await user.click(screen.getByRole('button', { name: 'Save results' }))
    await waitFor(() => expect(server.sent('POST collabs/c1/results')).toEqual([{ url: 'https://youtu.be/abcdefghijk', views: 12500 }]))
  })
  it('says where numbers came from, and offers YouTube only with a real linked channel', async () => {
    const results = [
      { id: 'r1', url: 'https://youtu.be/abcdefghijk', views: 1234567, savedAt: '2026-12-12T00:00:00.000Z', checked: true },
      { id: 'r2', url: 'https://a.example/post', views: 3, savedAt: '2026-12-12T00:00:00.000Z', checked: false },
      { id: 'r3', url: 'https://a.example/old', savedAt: '2026-12-12T00:00:00.000Z', checked: false },
    ]
    const channel = { id: 'l', provider: 'youtube' as const, method: 'youtube' as const, label: 'Mira', url: 'https://youtube.com/c', visible: true, practice: false, checkedAt: '2026-12-01T00:00:00.000Z', expiresAt: '2035-01-01T00:00:00.000Z' }
    const mine = open('/inbox/c1', { me: mira, collabs: [over({ results })], connections: [channel] })
    const section = await screen.findByRole('region', { name: 'Results' })
    expect(section).toHaveTextContent('12,34,567')
    expect(section).toHaveTextContent('Entered by the creator')
    expect(section).toHaveTextContent('These figures have expired')
    await mine.user.click(within(section).getByRole('button', { name: 'Read from YouTube' }))
    await waitFor(() => expect(server.sent('POST results/r1/check')).toHaveLength(1))
    await mine.user.click(within(section).getByRole('button', { name: 'Remove https://a.example/post' }))
    await waitFor(() => expect(server.sent('DELETE results/r2')).toHaveLength(1))
    mine.unmount()
    open('/inbox/c1', { me: cafe, collabs: [over({ results })] })
    expect(within(await screen.findByRole('region', { name: 'Results' })).queryAllByRole('button')).toEqual([])
  })
})

describe('after a project', () => {
  const now = new Date().toISOString()
  const done = (extra: HistoryItem[], over: Partial<Collab> = {}) => collab('c1', { stage: 'completed', terms: paid, cashReceived: true, title: 'Tasting film', history: [...accepted, ...extra], ...over })
  it('keeps a review sealed until the reader has written theirs', async () => {
    const waiting = open('/inbox/c1', { me: cafe, collabs: [done([{ action: 'review', actorId: 'mira', at: now, sealed: true }])] })
    expect(await screen.findByText(/Write yours to read it/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Leave a review' })).toBeInTheDocument()
    waiting.unmount()
    const wrote = open('/inbox/c1', { me: mira, collabs: [done([{ action: 'review', actorId: 'mira', at: now, stars: 5, text: 'Lovely' }])] })
    expect(await screen.findByText(/Only you can see this until Loop Cafe writes one too/)).toBeInTheDocument()
    wrote.unmount()
    open('/inbox/c1', { me: cafe, collabs: [done([{ action: 'review', actorId: 'mira', at: '2026-01-01T00:00:00.000Z', stars: 5, text: 'Lovely' }])] })
    expect(await screen.findByText('Lovely')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Leave a review' })).toBeNull()
  })
  it('starts the next one from the last terms, with a fresh date', async () => {
    const { user } = open('/inbox/c1', { me: cafe, collabs: [done([])] })
    await user.click(await screen.findByRole('link', { name: 'Work together again' }))
    expect(screen.getByLabelText('Title')).toHaveValue('Tasting film')
    expect(screen.getByLabelText('Fee')).toHaveValue('8000')
    expect(screen.getByLabelText('Due')).toHaveValue('')
  })
  it('names good habits, and says nothing when there are none', async () => {
    const known = { ...mira, signals: ['replies' as const, 'pays' as const] }
    const first = open('/p/mira', { profiles: [known] })
    expect(await screen.findByRole('list', { name: 'What Mira Rao is known for here' })).toHaveTextContent('Replies within a dayPays promptly')
    first.unmount()
    open('/p/mira')
    await screen.findByRole('heading', { level: 1, name: 'Mira Rao' })
    expect(document.querySelector('.signals')).toBeNull()
  })
  it('words the new notices', () => {
    const data = snapshot({ me: cafe, collabs: [done([{ action: 'review', actorId: 'mira', at: now, sealed: true }])] })
    const text = (over: object) => say({ id: 'n', at: now, read: false, collabId: 'c1', actorId: 'mira', kind: 'project', ...over }, data).text
    expect([text({ action: 'review' }), text({ kind: 'draft' }), text({ kind: 'feedback', count: 1 }), text({ kind: 'feedback', count: 3 }), text({ kind: 'result' })]).toEqual([
      'Mira wrote a review. Write yours to read it', 'Mira shared a draft', 'Mira left a note on a draft', 'Mira left 3 notes on a draft', 'Mira added results',
    ])
  })
})

describe('Hindi and email', () => {
  it('changes the site’s words and nothing a member wrote, and remembers', async () => {
    const state = { me: cafe, collabs: [collab('c1', { title: 'Home', unread: false })] }
    const { user, unmount } = open('/settings', state)
    await user.click(await screen.findByRole('radio', { name: 'हिन्दी' }))
    expect(document.documentElement.lang).toBe('hi')
    unmount()
    open('/inbox/c1', state)
    expect(await screen.findByRole('heading', { level: 1, name: 'Home' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'स्वीकार करें' })).toBeInTheDocument()
    expect(within(screen.getByRole('navigation', { name: 'Your account' })).getByRole('link', { name: 'होम' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Terms on the table' })).toHaveTextContent('Mira को मिलेगा')
  })
  it('keeps the place for a name in every phrase', () => {
    for (const [english, text] of Object.entries(hindi)) {
      expect(text.trim(), english).not.toBe('')
      expect(text.includes('{name}'), english).toBe(english.includes('{name}'))
    }
  })
  it('offers email only where the site can send it', async () => {
    const prefs = { calls: true, reminders: true }
    const first = open('/notifications', { me: mira, notices: [], noticePrefs: prefs })
    expect(await screen.findByText(/You’ll see them while Featfolk is open/)).toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: /Email me too/ })).toBeNull()
    first.unmount()
    const { user } = open('/notifications', { me: mira, notices: [], noticePrefs: { ...prefs, email: false } })
    await user.click(await screen.findByRole('checkbox', { name: /Email me too/ }))
    await waitFor(() => expect(server.sent('PUT me/notices')).toEqual([{ ...prefs, email: true }]))
  })
})
