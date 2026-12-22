import type { SocialIdentity } from '../../shared/contracts.ts'

/** Private evidence. Project identities by explicit allowlist before any client response. */
export type Candidate = SocialIdentity & {
  subject: string
  // For Instagram login the app-scoped subject and the business account id can differ.
  accountId?: string
}
export type Grant = { accounts: Candidate[]; credential?: string }
export type VideoFigures = { views: number; likes?: number; comments?: number }
export type LoginClient = {
  authorize: (state: string, verifier: string) => string
  exchange: (code: string, verifier: string) => Promise<Grant>
}
export type YouTubeClient = LoginClient & {
  revoke: (credential: string) => Promise<void>
  /** Public figures for a video on the member's own channel. Nothing for any other video. */
  figures: (credential: string, channel: string, video: string) => Promise<VideoFigures | undefined>
  // False only for definitive revocation or loss of channel. Throw on transient failures.
  valid: (credential: string, channel: string) => Promise<boolean>
}
export type InstagramClient = LoginClient & {
  // Validate a Meta signed_request and return its user id, or reject.
  signedUser: (signedRequest: string) => string
  signedEvent: (signedRequest: string) => { subject: string; issuedAt: number }
}
export type IncomingProof = { sender: string; code: string; timestamp: number }
export type InstagramInbox = {
  handle: string
  url: string
  challenge: (query: unknown) => string
  // Verify bytes before decoding. Never persist or log message content.
  proofs: (bytes: Buffer, signature: string) => IncomingProof[]
  sender: (id: string) => Promise<Candidate>
}
export type SocialServices = {
  instagram?: InstagramClient
  dm?: InstagramInbox
  youtube?: YouTubeClient
  // Required for YouTube. Unique, server-only encryption key for pending revocation.
  key?: Buffer
}
