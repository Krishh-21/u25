/** Common client and API model. IDs are opaque. Times are UTC ISO strings except calendar dates. */
export const roles = ['creator', 'brand'] as const
export type Role = (typeof roles)[number]
/** Only an affirmative connection choice can make a checked account public. */
export type SocialProvider = 'instagram' | 'youtube'
export type SocialMethod = SocialProvider | 'dm'
export type SocialOptions = {
  practice: boolean
  instagram: boolean
  youtube: boolean
  dm?: { handle: string; url: string | null }
}
export type SocialIdentity = {
  provider: SocialProvider
  label: string
  url: string | null
  audience?: number
}
export type SocialBadge = SocialIdentity & { checkedAt: string; expiresAt: string; practice: boolean }
export type SocialConnection = SocialBadge & { id: string; method: SocialMethod; visible: boolean }
export type SocialDm = {
  kind: 'dm'
  id: string
  handle: string
  code: string
  expiresAt: string
  received: boolean
}
export type SocialReview = {
  kind: 'review'
  id: string
  method: SocialMethod
  choices: SocialIdentity[]
  expiresAt: string
}
export type SocialPending = SocialDm | SocialReview
export type LaunchSite = {
  operator: string
  supportEmail: string
  policyVersion: string
  payments: 'off' | 'test' | 'live'
  rehearsal?: boolean
}
export type ProfileCheck = {
  id: string
  status: 'pending' | 'approved' | 'declined' | 'revoked'
  url: string
  proof?: string
  note?: string
  createdAt: string
  decidedAt?: string
}
export const supportTopics = ['privacy', 'safety', 'payment', 'account'] as const
export type SupportTopic = (typeof supportTopics)[number]
export type SupportCase = {
  id: string
  topic: SupportTopic
  message: string
  createdAt: string
  answer?: string
  resolvedAt?: string
}
export type PaymentState =
  | 'creating'
  | 'open'
  | 'processing'
  | 'captured'
  | 'transferred'
  | 'settled'
  | 'expired'
  | 'cancelled'
  | 'refunded'
  | 'partially_refunded'
  | 'disputed'
  | 'review'
export type PaymentRecord = {
  mode?: 'test' | 'live'
  resolved?: boolean // final dispute loss or partial refund for this revision, independent of receipt
  refundedFee?: number // confirmed amount refunded in the same major units as terms.fee
  status: PaymentState
  updatedAt: string
  reference: string
}
export const modes = ['paid', 'perks', 'mixed', 'unpaid', 'gift'] as const
export type Mode = (typeof modes)[number]
export const currencies = ['INR', 'USD', 'GBP', 'EUR', 'AED', 'CAD', 'AUD', 'SGD'] as const
export type Currency = (typeof currencies)[number]

export type Work = {
  title: string
  image: string // provided by upload() or a seeded image. May be empty with a link
  url: string // optional HTTPS link, use '' if empty
  role: string // contribution
}
export type ProfileFields = {
  name: string
  headline: string
  city: string
  country: string
  remote: boolean
  bio: string
  avatar: string
  categories: string[]
  languages: string[]
  formats: string[]
  accepts: Mode[]
  available: boolean
  published: boolean
  links: string[]
  portfolio: Work[]
  startingFee: number
  currency: Currency
}
/** Habits a member has shown. Only ever good news: a missing one is never mentioned or explained. */
export const signalNames = ['replies', 'on-time', 'pays', 'again'] as const
export type Signal = (typeof signalNames)[number]
export type Profile = ProfileFields & {
  signals?: Signal[]
  id: string
  role: Role
  handle: string // permanent, unique, URL-safe, generated from name
  demo: boolean
  completed: number
  checked?: boolean // name + control of a linked portfolio, not a payment guarantee
  socials?: SocialBadge[]
}
export type Terms = {
  mode: Mode
  currency: Currency
  fee: number // major units, up to 2 decimals
  perk: string // includes delivery / fulfilment details
  payment: string // when payment is due, separate from delivery
  work: string // what each side contributes
  rights: string // usage, duration, exclusivity
  credit: string
  due: string // YYYY-MM-DD inclusive in India
  revisions: number // 0–10
  posting: boolean // public post required, as distinct from file delivery
}
export type BriefDraft = {
  title: string
  description: string
  category: string
  location: string
  remote: boolean
  languages: string[]
  image: string
  deadline: string // YYYY-MM-DD inclusive, <= terms.due
  terms: Terms
}
export type Brief = BriefDraft & {
  id: string
  ownerId: string
  createdAt: string
  open: boolean
  applicants: number
}
export type Proposal = {
  recipientId: string
  makerId: string // who makes the work and receives the fee/perk. Always a creator.
  briefId?: string // creator applies to owner with makerId equal to applicant
  title: string
  message: string
  terms: Terms
}
export const stages = [
  'pending',
  'active',
  'submitted',
  'completed',
  'declined',
  'withdrawn',
  'cancelled',
] as const
export type Stage = (typeof stages)[number]
export type Action =
  | 'accept'
  | 'decline'
  | 'withdraw'
  | 'counter'
  | 'message'
  | 'submit'
  | 'revise'
  | 'complete'
  | 'cash-received'
  | 'perk-received'
  | 'cancel-request'
  | 'cancel-accept'
  | 'cancel-reject'
  | 'review'
export type Decision = {
  action: Action
  version: number
  text?: string
  url?: string
  terms?: Terms
  stars?: number
}
export type HistoryItem = {
  action: Action | 'propose'
  actorId: string
  at: string
  text?: string
  url?: string
  terms?: Terms
  stars?: number
  sealed?: boolean // the other person's review, before both have written one or two weeks have passed
}
export type DraftNote = {
  id: string
  authorId: string
  at: string
  text: string
  done: boolean
  x?: number // percent across and down an image
  y?: number
  seconds?: number // into a video
}
export type Draft = {
  id: string
  authorId: string
  title: string
  image: string // one of image or url is always ''
  url: string
  createdAt: string
  notes: DraftNote[]
}
export type DraftInput = Pick<Draft, 'title' | 'image' | 'url'>
export type NoteInput = Pick<DraftNote, 'text' | 'x' | 'y' | 'seconds'>
export type PostResult = {
  id: string
  url: string
  views?: number // missing once figures read from YouTube have expired
  likes?: number
  comments?: number
  savedAt: string
  checked: boolean // read from YouTube, not typed in
}
export type ResultInput = { url: string; views: number; likes?: number; comments?: number }
export type CampaignInput = {
  name: string
  currency: Currency
  budget: number // major units, 0 for none
  briefIds: string[]
  collabIds: string[]
}
export type Campaign = CampaignInput & { id: string; createdAt: string }
export type Collab = {
  drafts?: Draft[]
  results?: PostResult[]

  id: string
  senderId: string // original proposer
  recipientId: string // original addressee
  proposerId: string // author of latest terms
  makerId: string
  briefId: string | null
  title: string
  terms: Terms
  stage: Stage
  version: number
  history: HistoryItem[]
  cashReceived: boolean
  perkReceived: boolean
  revisionsUsed: number
  cancelBy: string | null
  updatedAt: string
  unread: boolean
  blocked: boolean
  payment?: PaymentRecord
  canCheckout?: boolean
  closedByOperator?: boolean
}
export type Review = {
  id: string
  authorId: string
  profileId: string
  stars: number
  text: string
  at: string
}
export type NoticeKind =
  | 'project'
  | 'due'
  | 'call'
  | 'payment'
  | 'link'
  | 'check'
  | 'support'
  | 'closed'
  | 'draft'
  | 'feedback'
  | 'result'
/** Worked out from the member's own records. Never carries message text, fees or anyone's contact details. */
export type Notice = {
  id: string
  kind: NoticeKind
  at: string
  read: boolean
  collabId?: string
  briefId?: string
  actorId?: string
  action?: HistoryItem['action']
  count?: number // unread messages folded into this notice
  inDays?: number // for 'due': days left, or -1 once late
  payment?: PaymentState
  provider?: SocialProvider
}
/** Offers, replies and messages are always on. `email` is present only where the site can send it. */
export type NoticePrefs = { calls: boolean; reminders: boolean; email?: boolean }
export type Snapshot = {
  notices?: Notice[] // signed-in member only, newest first
  noticePrefs?: NoticePrefs
  campaigns?: Campaign[] // the signed-in brand's own
  social?: SocialOptions
  connections?: SocialConnection[]
  site?: LaunchSite
  emailVerified?: boolean
  termsAccepted?: boolean
  check?: ProfileCheck
  cases?: SupportCase[]
  payoutLinked?: boolean
  reportReference?: string
  me: Profile | null
  email: string | null
  demoEnabled: boolean
  demoOptions?: Profile[] // original sample identities on the local sign-in screen, including hidden demos
  recoveryReady?: boolean // only present for the signed-in member
  profiles: Profile[] // published accounts plus self and limited records of past collaborators
  briefs: Brief[] // include closed public briefs, filter by open for active discovery
  collabs: Collab[] // current user's only, newest first
  saved: string[] // IDs of bookmarked profiles, briefs and shortlisted collabs
  blocked: string[] // IDs blocked by me
  reviews: Review[] // completed collaborators' public feedback
}
export type Login = { role: Role; email: string; password: string }
export type Register = Login & {
  name: string
  emailCode?: string
  policyVersion?: string
  adult?: boolean
}
export type EmailRequest = Pick<Login, 'role' | 'email'> & { purpose: 'signup' | 'reset' }
export type Recovery = Login & { code: string }
export type RecoveryResult = { code: string } // one-time result, never included in a snapshot
export type AccountExport = {
  connections?: SocialConnection[]
  format: 'featfolk-account-v1'
  exportedAt: string
  email: string
  profile: Profile
  briefs: Brief[]
  collabs: Collab[]
  saved: string[]
  campaigns?: Campaign[]
  blocked: string[]
  reports: { profileId: string; collabId: string | null; reason: string; at: string }[]
  check?: ProfileCheck
  cases?: SupportCase[]
  emailVerifiedAt?: string
  consent?: { policyVersion: string; acceptedAt: string }[]
  payoutLinked?: boolean
}
export type ApiResult<T> =
  { success: true; data: T } | { success: false; error: { code: string; message: string } }
