import type {
  AccountExport,
  ApiResult,
  BriefDraft,
  CampaignInput,
  Decision,
  DraftInput,
  EmailRequest,
  Login,
  NoteInput,
  NoticePrefs,
  ProfileFields,
  Proposal,
  Recovery,
  RecoveryResult,
  Register,
  ResultInput,
  Snapshot,
  SocialDm,
  SocialPending,
  SocialProvider,
  SocialReview,
  SupportTopic,
} from './contracts.ts'

export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

// Each browser tab has its own JS context, but cookies are shared across tabs. Bind writes to
// the last identity the tab actually rendered, even while a newer state request is in flight.
let displayedMember: string | undefined
let cache: { tag: string; data: Snapshot } | undefined
let generation = 0
let readSequence = 0
let acceptedRead = 0
function forget() {
  generation++
  cache = undefined
}
let sessionChannel: BroadcastChannel | undefined
const identityRoutes = new Set([
  'auth/login',
  'auth/logout',
  'auth/register',
  'auth/demo',
  'auth/password',
  'auth/recover',
  'auth/reset-email',
  'me/close',
])

/** A same-origin message is only a prompt to recheck the cookie. No identity or credentials cross tabs. */
export function watchSession(refresh: () => void): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => {}
  try {
    const channel = new BroadcastChannel('featfolk-session')
    channel.onmessage = ({ data }) => {
      if (data !== 'refresh') return
      forget()
      refresh()
    }
    sessionChannel = channel
    return () => {
      channel.onmessage = null
      channel.close()
      if (sessionChannel === channel) sessionChannel = undefined
    }
  } catch {
    // Sandboxed and storage-restricted contexts can rely on visibility and focus refreshes.
    return () => {}
  }
}

function notifySession(route: string) {
  if (!identityRoutes.has(route)) return
  try {
    sessionChannel?.postMessage('refresh')
  } catch {
    // A closed channel must never obscure a successful account action.
  }
}

export function expectMember(id: string | null) {
  if (
    (cache?.data.me?.id ?? null) !== id ||
    (displayedMember !== undefined && displayedMember !== (id ?? 'guest'))
  )
    forget()
  displayedMember = id ?? 'guest'
}

async function send<T = Snapshot>(route: string, method = 'GET', body?: unknown): Promise<T> {
  if (method !== 'GET') forget()
  const polling = route === 'state' && method === 'GET'
  const sequence = polling ? ++readSequence : 0
  const requestGeneration = generation
  const previous = polling ? cache : undefined
  const binary = body instanceof Blob
  const response = await fetch('/api/v1/' + route, {
    method,
    credentials: 'same-origin',
    headers: {
      'X-Featfolk': '1',
      ...(previous ? { 'If-None-Match': previous.tag } : {}),
      ...(method !== 'GET' && displayedMember ? { 'X-Featfolk-Actor': displayedMember } : {}),
      ...(body === undefined ? {} : { 'Content-Type': binary ? body.type : 'application/json' }),
    },
    body: binary ? body : JSON.stringify(body),
  })
  if (previous && response.status === 304) {
    if (generation !== requestGeneration) return send<T>(route)
    if (sequence < acceptedRead) return cache ? (cache.data as T) : send<T>(route)
    acceptedRead = sequence
    cache = previous
    return previous.data as T
  }
  const result: ApiResult<T> | undefined = await response.json().catch(() => undefined)
  if (result?.success && response.ok) {
    if (method !== 'GET') notifySession(route)
    if (polling) {
      if (generation !== requestGeneration) return send<T>(route)
      if (sequence < acceptedRead) return cache ? (cache.data as T) : send<T>(route)
      acceptedRead = sequence
      const tag = response.headers?.get('ETag')
      cache = tag ? { tag, data: result.data as Snapshot } : undefined
    }
    return result.data
  }
  if (result?.success === false) throw new ApiError(response.status, result.error.code, result.error.message)
  throw new ApiError(response.status, 'UNAVAILABLE', 'The service is unavailable. Please try again.')
}

const id = encodeURIComponent
export const api = {
  state: () => send('state'),
  emailCode: (input: EmailRequest) => send<{ requested: true }>('auth/email-code', 'POST', input),
  resetEmail: (input: Recovery) => send<{ changed: true }>('auth/reset-email', 'POST', input),
  register: (input: Register) => send('auth/register', 'POST', input),
  login: (input: Login) => send('auth/login', 'POST', input),
  demo: (profileId: string) => send('auth/demo', 'POST', { profileId }),
  logout: () => send('auth/logout', 'POST'),
  password: (current: string, password: string) => send('auth/password', 'PUT', { current, password }),
  issueRecovery: (current: string) => send<RecoveryResult>('auth/recovery-code', 'POST', { current }),
  recover: (input: Recovery) => send<RecoveryResult>('auth/recover', 'POST', input),
  exportData: (current: string) => send<AccountExport>('me/export', 'POST', { current }),
  acceptTerms: (policyVersion: string) => send('me/terms', 'POST', { policyVersion, adult: true }),
  requestCheck: (url: string) => send('me/check', 'POST', { url }),
  cancelCheck: () => send('me/check', 'DELETE'),
  pendingSocial: () => send<SocialPending | null>('me/social/pending', 'POST'),
  startSocial: (provider: SocialProvider) =>
    send<{ url: string } | SocialReview>('me/social/login', 'POST', { provider }),
  startSocialDm: (username: string) => send<SocialDm>('me/social/dm', 'POST', { username }),
  practiceSocialDm: (id: string) => send<SocialDm>('me/social/practice', 'POST', { id }),
  verifySocialDm: (id: string) => send<SocialReview>('me/social/verify', 'POST', { id }),
  cancelSocial: (id: string) => send('me/social/cancel', 'POST', { id }),
  connectSocial: (id: string, choice: number, visible: boolean) =>
    send('me/social/connect', 'POST', { id, choice, visible }),
  showSocial: (id: string, visible: boolean) => send('me/social/visibility', 'POST', { id, visible }),
  disconnectSocial: (id: string) => send('me/social/disconnect', 'POST', { id }),
  support: (topic: SupportTopic, message: string) => send('me/support', 'POST', { topic, message }),
  closeAccount: (current: string) => send('me/close', 'POST', { current }),
  checkout: (collabId: string, version: number) =>
    send<{ url: string }>('collabs/' + id(collabId) + '/checkout', 'POST', { version }),
  refreshPayment: (collabId: string) => send('collabs/' + id(collabId) + '/payment/refresh', 'POST'),
  calendarUrl: (collabId: string) => '/api/v1/collabs/' + id(collabId) + '/deadline.ics',
  edit: (profile: Partial<ProfileFields>, mode?: 'onboarding') =>
    send(mode === 'onboarding' ? 'me/onboarding' : 'me', 'PATCH', profile),
  upload: (file: Blob) => send<{ url: string }>('media', 'POST', file),
  save: (target: string, saved: boolean) => send('saved/' + id(target), saved ? 'PUT' : 'DELETE'),
  brief: (input: BriefDraft) => send('briefs', 'POST', input),
  close: (briefId: string) => send('briefs/' + id(briefId) + '/close', 'POST'),
  propose: (proposal: Proposal) => send('collabs', 'POST', proposal),
  decide: (collabId: string, decision: Decision) =>
    send('collabs/' + id(collabId) + '/events', 'POST', decision),
  /** Pass the time of the newest notice on screen, so one that arrives meanwhile stays unread. */
  readNotices: (through: string) => send('me/notices/read', 'POST', { through }),
  noticePrefs: (prefs: NoticePrefs) => send('me/notices', 'PUT', prefs),
  shareDraft: (collabId: string, input: DraftInput) =>
    send('collabs/' + id(collabId) + '/drafts', 'POST', input),
  addNote: (draftId: string, input: NoteInput) => send('drafts/' + id(draftId) + '/notes', 'POST', input),
  settleNote: (noteId: string, done: boolean) => send('notes/' + id(noteId), 'PUT', { done }),
  addResult: (collabId: string, input: ResultInput) =>
    send('collabs/' + id(collabId) + '/results', 'POST', input),
  removeResult: (resultId: string) => send('results/' + id(resultId), 'DELETE'),
  /** Reads the figures from the maker's own connected YouTube channel. */
  checkResult: (resultId: string) => send('results/' + id(resultId) + '/check', 'POST'),
  createCampaign: (input: CampaignInput) => send('campaigns', 'POST', input),
  updateCampaign: (campaignId: string, input: CampaignInput) =>
    send('campaigns/' + id(campaignId), 'PUT', input),
  deleteCampaign: (campaignId: string) => send('campaigns/' + id(campaignId), 'DELETE'),
  read: (collabId: string, version: number) => send('collabs/' + id(collabId) + '/read', 'PUT', { version }),
  block: (profileId: string, blocked: boolean) => send('blocks/' + id(profileId), blocked ? 'PUT' : 'DELETE'),
  report: (profileId: string, reason: string, collabId?: string) =>
    send('reports', 'POST', { profileId, reason, collabId }),
}
