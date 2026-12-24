// @vitest-environment jsdom
import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { fail, mira, open, person, server, tara, cafe, snapshot } from './kit.test.util.tsx'

const fresh = person('nila', {
  name: 'Nila Das', demo: false, published: false, headline: '', city: '', bio: '', avatar: '', categories: [], languages: [],
  formats: [], portfolio: [], links: [], startingFee: 0,
})

describe('landing', () => {
  it('leads with creators you can open', async () => {
    const { user, at } = open('/')
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('Find your feat.')
    const stage = screen.getByRole('region', { name: 'Featured pair' })
    await user.click(within(stage).getAllByRole('link', { name: /Tara Rao/ })[0])
    expect(at()).toBe('/p/tara')
    expect(await screen.findByRole('heading', { level: 1, name: 'Tara Rao' })).toBeInTheDocument()
  })
  it('swaps the pair', async () => {
    const { user } = open('/')
    const stage = await screen.findByRole('region', { name: 'Featured pair' })
    expect(within(stage).queryByRole('link', { name: /Kabir/ })).toBeNull()
    await user.click(within(stage).getByRole('button', { name: /another pair/i }))
    expect((await within(stage).findAllByRole('link', { name: /Kabir/ })).length).toBeGreaterThan(0)
  })
  it('shows each kind of offer on request', async () => {
    const { user } = open('/')
    await user.click(await screen.findByRole('radio', { name: 'Gift' }))
    expect(screen.getByText(/nothing owed in return/i)).toBeInTheDocument()
  })
  it('stands up without any sample members', async () => {
    open('/', { profiles: [], briefs: [] })
    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Featured pair' })).toBeNull()
  })
})

describe('service failure', () => {
  it('offers a retry', async () => {
    let down = true
    server.on('GET state', () => down ? fail(503, 'DOWN', 'The service is resting.') : {})
    const { user } = open('/')
    expect(await screen.findByText('The service is resting.')).toBeInTheDocument()
    down = false
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('heading', { name: 'Find your feat.' })).toBeInTheDocument()
  })
  it('shows a way back from an unknown address', async () => {
    open('/nowhere')
    expect(await screen.findByRole('heading', { name: /isn’t on the lineup/ })).toBeInTheDocument()
  })
})

describe('two doors', () => {
  it('keeps the destination while a visitor picks a role', async () => {
    const { user, at } = open('/p/tara')
    await user.click(await screen.findByRole('link', { name: 'Pitch Tara' }))
    expect(at()).toBe('/join?next=%2Fpropose%2Ftara')
    await user.click(await screen.findByRole('link', { name: 'Join as a creator' }))
    expect(at()).toBe('/creator/signup?next=%2Fpropose%2Ftara')
    await user.click(screen.getByRole('link', { name: /Log in/, description: 'Creator login' }))
    expect(at()).toBe('/creator/login?next=%2Fpropose%2Ftara')
  })
  it('offers both sides on the front page, with somewhere to log in', async () => {
    open('/')
    const join = within(await screen.findByRole('region', { name: 'Which side of the feat. are you?' }))
    expect(join.getByRole('link', { name: 'Join as a creator' })).toHaveAttribute('href', '/creator/signup')
    expect(join.getByRole('link', { name: 'Join as a brand' })).toHaveAttribute('href', '/brand/signup')
    expect(join.getByRole('link', { name: 'Log in to your account' })).toHaveAttribute('href', '/login')
  })
  it('logs in with the route’s role and returns', async () => {
    const { user, at } = open('/brand/login?next=/p/tara')
    server.on('POST auth/login', () => snapshot({ me: cafe }))
    await user.type(await screen.findByLabelText('Email'), 'cafe@example.test')
    await user.type(screen.getByLabelText('Password'), 'long password')
    await user.click(screen.getByRole('button', { name: 'Log in' }))
    await waitFor(() => expect(at()).toBe('/p/tara'))
    expect(server.sent('POST auth/login')).toEqual([{ role: 'brand', email: 'cafe@example.test', password: 'long password' }])
  })
  it('keeps what was typed when credentials fail', async () => {
    const { user } = open('/creator/login')
    server.on('POST auth/login', () => fail(401, 'BAD_LOGIN', 'Those details do not match.'))
    await user.click(await screen.findByRole('button', { name: 'Log in' }))
    expect(screen.getByLabelText('Email')).toHaveAccessibleDescription(/valid email/)
    await user.type(screen.getByLabelText('Email'), 'a@example.test')
    await user.type(screen.getByLabelText('Password'), 'long password')
    await user.click(screen.getByRole('button', { name: 'Log in' }))
    expect(await screen.findByText('Those details do not match.')).toBeInTheDocument()
    expect(screen.getByLabelText('Email')).toHaveValue('a@example.test')
  })
  it('lets you try either side with a sample account', async () => {
    const { user, at } = open('/creator/login')
    server.on('POST auth/demo', () => snapshot({ me: mira }))
    expect(await screen.findByRole('button', { name: /Mira Rao/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Loop Cafe/ })).toBeNull()
    await user.click(screen.getByRole('button', { name: /Mira Rao/ }))
    await waitFor(() => expect(at()).toBe('/workspace'))
    expect(server.sent('POST auth/demo')).toEqual([{ profileId: 'mira' }])
  })
  it('hides sample accounts when they are switched off', async () => {
    open('/brand/login', { demoEnabled: false })
    await screen.findByLabelText('Email')
    expect(screen.queryByRole('button', { name: /Loop Cafe/ })).toBeNull()
  })
})

describe('joining', () => {
  it('registers, builds a profile, publishes and resumes', async () => {
    const { user, at } = open('/creator/signup?next=/propose/tara')
    server.on('POST auth/register', () => snapshot({ me: fresh }))
    server.on<Partial<typeof fresh>>('PATCH me/onboarding', body => snapshot({ me: { ...server.state.me!, ...body } }))
    await user.type(await screen.findByLabelText('Your name'), 'Nila Das')
    await user.type(screen.getByLabelText('Email'), 'nila@example.test')
    await user.type(screen.getByLabelText('Password'), 'short')
    await user.click(screen.getByRole('button', { name: 'Create account' }))
    expect(screen.getByLabelText('Password')).toHaveAccessibleDescription(/at least 10/)
    await user.type(screen.getByLabelText('Password'), 'er than ten')
    await user.click(screen.getByRole('button', { name: 'Create account' }))
    await waitFor(() => expect(at()).toBe('/onboarding?next=%2Fpropose%2Ftara'))

    await user.type(await screen.findByLabelText('One line about what you do'), 'Zines and posters')
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.getByLabelText('City')).toHaveAccessibleDescription(/city, or turn on remote/i)
    await user.type(screen.getByLabelText('City'), 'Kolkata')
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    await user.click(await screen.findByRole('checkbox', { name: 'Illustration' }))
    await user.click(screen.getByRole('checkbox', { name: 'Bengali' }))
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    await user.click(await screen.findByRole('checkbox', { name: /^Gift/ }))
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    await user.click(await screen.findByRole('button', { name: 'Publish profile' }))
    await waitFor(() => expect(at()).toBe('/propose/tara'))
    const sent = server.sent('PATCH me/onboarding')
    expect(sent[0]).toMatchObject({ headline: 'Zines and posters', city: 'Kolkata' })
    expect(sent[1]).toMatchObject({ categories: ['Illustration'], languages: ['Bengali'] })
    expect(sent[2].accepts).toEqual(['paid', 'perks', 'mixed', 'unpaid'])
    expect(sent.at(-1)).toMatchObject({ published: true })
  })
  it('sends members who log out back to the public site', async () => {
    const { user, at } = open('/settings', { me: tara })
    server.on('POST auth/logout', () => snapshot())
    await user.click((await screen.findAllByRole('button', { name: 'Log out' }))[0])
    await waitFor(() => expect(at()).toBe('/'))
  })
  it('asks a visitor to log in before the workspace', async () => {
    const { at } = open('/inbox/abc')
    await waitFor(() => expect(at()).toBe('/login?next=%2Finbox%2Fabc'))
  })
})
