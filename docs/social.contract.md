# Social account handoff

The authoritative models live in [shared/contracts.ts](../shared/contracts.ts) and the functions in [shared/api.ts](../shared/api.ts). The interface lives at `/connect`. Use safe internal navigation, including a login return destination. Both roles can use it, including local sample accounts. Keep manual profile checks separate. Keep pending codes, credentials and external authorization URLs out of browser storage, screenshots and app URLs.

## Types

```ts
type SocialProvider = 'instagram' | 'youtube'
type SocialMethod = SocialProvider | 'dm'
type SocialOptions = { practice: boolean; instagram: boolean; youtube: boolean; dm?: { handle: string; url: string | null } }
type SocialIdentity = { provider: SocialProvider; label: string; url: string | null; audience?: number }
type SocialBadge = SocialIdentity & { checkedAt: string; expiresAt: string; practice: boolean }
type SocialConnection = SocialBadge & { id: string; method: SocialMethod; visible: boolean }
type SocialDm = { kind: 'dm'; id: string; handle: string; code: string; expiresAt: string; received: boolean }
type SocialReview = { kind: 'review'; id: string; method: SocialMethod; choices: SocialIdentity[]; expiresAt: string }
type SocialPending = SocialDm | SocialReview
```

- `Snapshot.social?: SocialOptions` is the signed-in and guest method availability. Absent means legacy or disabled. `instagram` is professional login. `youtube` is Google authorization. `dm` is the operator inbox if enabled. Handles and Instagram labels include exactly one leading @. YouTube labels are channel titles. Audience is an optional number from that check. Omit if missing. URLs are canonical HTTPS platform links or null in practice. All dates are ISO strings. Never link simulated accounts to third parties.
- `Snapshot.connections?: SocialConnection[]` is owner-only. `Profile.socials?: SocialBadge[]` contains opted-in, current, public badges. Practice links can only display in the local setting with a clear Practice label. One current account per platform, one pending flow per session. Disconnection is required before replacement. A private draft stays private. No changes to the user's own portfolio links. `AccountExport.connections?: SocialConnection[]` contains the owner's linked accounts only.

## Calls

Use `ask` for the first five operations, `run` or `act` for snapshots. Drop late results when the member changes. Do not present raw technical errors.

| Function | Result |
| --- | --- |
| `api.pendingSocial()` | `SocialPending \| null` for this browser session. Resume on entry, including a direct return from the provider. |
| `api.startSocial(provider: SocialProvider)` | `{ url: string } \| SocialReview`. For login navigate the current tab to the returned HTTPS URL after checking the exact host and path, `www.instagram.com/oauth/authorize` or `accounts.google.com/o/oauth2/v2/auth`. Practice returns a review using invented identities, no redirect. |
| `api.startSocialDm(username: string)` | `SocialDm`. Accept an Instagram username, @name or HTTPS profile URL. New attempts replace earlier pending attempts in this session. |
| `api.practiceSocialDm(id: string)` | `SocialDm`. Explicit practice equivalent of sending the exact message. No external navigation. Never offer this action on a real site. |
| `api.verifySocialDm(id: string)` | `SocialReview`. Only a verified matching sender and received code qualify. `DM_WAITING` is recoverable, preserve the step. |
| `api.cancelSocial(id: string)` | `Snapshot`. Cancel the specified pending attempt only. |
| `api.connectSocial(id: string, choice: number, visible: boolean)` | `Snapshot`. Explicit final confirmation with the zero-based choice index and opt-in visibility. |
| `api.showSocial(id: string, visible: boolean)` | `Snapshot`. Change the visibility of that connection. |
| `api.disconnectSocial(id: string)` | `Snapshot`. Remove that connection. Confirm first. |

A provider redirects back to `/connect?result=review`, `cancelled`, `expired`, `empty`, `conflict` or `unavailable`. Show a review only when pending state confirms it. A query parameter never confirms a link. Clean up the result from the URL. API errors use `SOCIAL_EXPIRED`, `SOCIAL_CONFLICT`, `SOCIAL_UNAVAILABLE`, `DM_WAITING` or the standard validation and session errors. Let the user retry after delay, cancel and change method. Proof lifetime is ten minutes. Confirmed links last up to 28 days, with separate privacy and removal controls.

## Permissions and copy

Instagram login is for creator and business accounts. The requested profile permission allows reading basic profile information. The app uses the account ID, username and available follower count. The DM route needs no Instagram login to Featfolk. It matches a message sent from the named profile to the official inbox. Only share this Featfolk challenge and only if you requested it. Do not send security or sign-in codes. YouTube uses Google's read-only YouTube permission to check owned channels, their titles, IDs and available subscriber counts. No editing, uploads, or social passwords. Disclose authorized access, private server-side credentials where needed for revocation and automatic removal of expired checks. Link to YouTube Terms of Service, Google Privacy Policy and Google account permissions in the relevant consent/privacy screens. Disconnect affects Featfolk data and does not remove the channel. Include Instagram settings guidance. Explain that the check demonstrates access at that time and that multiple people can manage an account.

For the local demo and rehearsal use plain practice labels, a safe simulated send and connect path, no third-party authorization page or approval claims. Do not prompt for a real credential. Disable unavailable methods in production with an explanation and keep manual review accessible. Never invent activity counts, users, endorsements or promises.
