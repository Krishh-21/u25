# Web client handoff

See the [social account contract](social.contract.md) for Instagram and YouTube consent, proof and connection management.

The typed contract is in [shared/contracts.ts](../shared/contracts.ts) and [shared/api.ts](../shared/api.ts). Import these directly. Most operations resolve to a new full Snapshot. Replace the previous state on success. Upload, downloads and recovery use their own results. Errors throw ApiError with message, status and code. Refresh state on a 409. Periodically refresh when a member is in a workspace, on focus and after the other person might have acted. Never replace active inputs with polled data. Keep form drafts on transient errors. Use safe text rendering and HTTPS links.

## Account recovery and records

- The web store sets expectMember after rendering the active account. The transport includes X-Featfolk-Actor on mutations. A different cookie identity causes 409 and a refresh. This header is a stale-tab check only. Every permission comes from the server session. Use sparse profile changes. Only an explicit publish or hide action should include published.

- For login in demo mode, use snapshot.demoOptions if present and fall back to the demo profiles for older snapshots. These are the original fictional identities. All other screens use profiles.
- A member other than a sample can use api.issueRecovery(currentPassword) for a replacement one-use code in Settings. Return value is {code}. Display once, allow copying, keep out of URLs and storage and dismiss explicitly. Refresh afterwards for recoveryReady. Creating a code replaces older codes. Changing the password invalidates any recovery code.
- Each role login can open a recovery form. api.recover({email, role, code, password}) takes the new password and a previously saved code, accepts hyphens and spaces in the code and returns a fresh {code}. Require normal login afterwards. Local pilot mode sends no email. Configured sites send a security notice. Support a clear path back to login. All sessions are revoked upon recovery.
- api.exportData(currentPassword) returns the member's AccountExport. Offer a local JSON download with their private account records, including conversations and image references. No image bytes, other accounts' contact details or credentials. Use a distinct form with its own current-password field or a dialog. Exclude sample accounts from downloads of account data.
- api.calendarUrl(collabId) returns a same-origin .ics download URL. Offer this in active and submitted threads. The calendar event contains only a project title and an all-day due date, never the payment or messages. It is a one-off file. A project change cannot update the device calendar.

## Notifications

- Signed-in snapshots include `notices`, newest first and at most 60, and `noticePrefs`. The server derives them from the member's own records, so they never carry message text or fees. Only the read position and two choices are stored, in `notice_state` (schema version 6).
- `api.readNotices(through)` takes the `at` of the newest notice on screen. It never moves backwards and never marks a conversation as read. `api.noticePrefs({ calls, reminders })` replaces both choices.
- Reminders go to whoever owes the next step, by the India calendar: two days before, on the day and once late.

## Working together

- `collab.drafts` holds early versions and their notes. Only the maker shares one, and only while work is in progress. A note may carry a spot (`x`, `y` in percent) or a time (`seconds`). Drafts never count as delivery or use a revision.
- `collab.results` holds post figures. `checked` means they were read from the maker's own connected YouTube channel. Those figures are deleted after 28 days or when the channel is disconnected. Everything else was typed in by the maker.
- A review is `sealed` for its reader until both are written or 14 India calendar days have passed. A sealed item has no stars or text. After it opens, the other person can no longer add theirs.
- `profile.signals` lists good habits only. Its absence says nothing about a member, so never show a gap, a score or a warning.
- `campaigns` is sent to the brand that owns them and to nobody else. The budget is a planning figure. Currencies are never converted or added together.
- `noticePrefs.email` is present only when the site can send email.

## Photos and unsent text

- An uploaded photo is also available at `/api/v1/media/:id?size=small`, at most 720 pixels on its longer side. The same visibility rules apply. Use it on phones and for thumbnails, and the full photo where someone looks closely.
- The server adds preload links for the first public photos on the front page, the directories, a profile and a brief. They depend on the address alone, never on who is signed in. Keep `openingPhotos` in `server/sharing.ts` in step with the order the pages use.
- Mount `UnsavedGuard` in anything that holds typed text, or pass `unsaved` to `Dialog`. The layout holds the single router blocker. Navigate with `sent` after a successful send.

## Identity and discovery

- api.state() works anonymously. api.demo(id) enters a seeded account only when demoEnabled. Show a choice of sample personas on each login view. Profiles flagged demo are fictional. /media/{tara,kabir,dev,mira,isha,kai,anika,arjun}.webp are 4:5 creator portraits in that order, from Tara (fashion, red jacket), Kabir (film, yellow), Dev (music), Mira (beauty), Isha (food), Kai (dance), Anika (illustration), Arjun (travel). Handles match file stems in demo. /media/{skate,citrus,gig,skin,hills,tote}.webp are square samples. Include direct profile URLs.
- Register name 2–60, email, password 10–128, role. Login email, password and role. User has a permanent generated handle. Registration starts private with default accepts all, available true, currency INR, country India. Let them publish early. api.edit sends only fields in ProfileFields. Required to publish are name, headline (2–90), city (1–70) or remote, country (1–60), one category, one accepted mode. All members must publish to propose or post briefs. Availability only controls inbound direct offers. A recipient's accepts list limits direct offers. No brand to brand, no self offers.
- Profile fields bio up to 900, categories up to 8, languages 12, formats 10, each 1–40 chars. Up to 6 public HTTPS links (max 500 each), 12 portfolio pieces with title (1–90), role (0–70), image and/or HTTPS url. Empty strings for absent image, link or role. api.upload accepts JPEG, PNG or WebP files up to 5 MiB, returns {url} for avatar, portfolio image or brief image. Starting fee is optional via 0. All cash fields up to 99,999,999.99 (positive for paid/mixed). Dates YYYY-MM-DD, today or later, India calendar.
- Publish a brief for either role. Title 3–100, description 10–1800, category 1–40, location 0–70 if remote otherwise required, languages array, deadline <= due, image optional via ''. Only creators apply. Apply using the actual brief terms or customize the pitch. Creator applying is always maker. Only one application per creator per brief. The owner may close it at any time, leaving existing negotiations intact. Use api.save for profiles, briefs and applicant collab IDs.

For production account ownership, member controls and hosted fees follow [the release additions](production.contract.md). They override pilot defaults when the server supplies site settings.

## Offers

- Proposal title 3–100, message 3–1500, makerId as specified in contracts. Brands always pay / provide perks to a creator. When the creator asks a brand, the creator is maker. Either peer can be the maker when proposing directly. Show names and the direction of the exchange. Do not assume the initiating party pays. For gifts maker means recipient of the gift.
- Modes paid, perks (barter), mixed, unpaid (peer work or pro bono), gift (nothing owed). Include ALL Terms fields always. fee 0 and payment '' unless paid/mixed, when both required. perk (max 500) required only for perks/mixed/gift, else ''. payment (300) includes when due. Work (1200) and rights (500) required except gift. Credit (300) required for unpaid. Posting switch. Revisions 0–10. Gift MUST send work, rights, credit as '', revisions 0 and posting false. Due always required, for a gift when to receive it. Include an India material connection disclosure reminder where relevant. Currency as defined in contracts. The pilot records external payment. Configured sites may offer hosted INR checkout after completion.
- api.decide(id,{action,version,...}) always uses current version. Omit irrelevant optional fields. 'pending' allows only proposerId to withdraw and the other user to accept, decline, or counter (new full terms plus text). History includes each version. No free chat before acceptance. After acceptance, message with text, max 1500. In active stage non-gift maker submits HTTPS url and optional text. In submitted stage other participant can complete, or revise with text only while revisionsUsed < terms.revisions. No unilateral cancellation. In active or submitted either may cancel-request with text. While cancelBy is set only the other can cancel-accept or cancel-reject, besides chat and recording receipts. No changes once blocked.
- Maker alone can record cash-received / perk-received once for relevant rewards in active, submitted or completed. For a gift, perk-received completes the deal, no submit/complete step. In completed, either side may submit ONE public review (stars integer 1–5, text 3–600). Reviews in snapshot. Both can message in completed. api.read(id,version) acknowledges unread state without advancing version. api.report reason 5–1000. api.block toggles, prevents new contact, keeps read-only history. Password change unavailable to demo profiles. Reports are stored, never pretend moderation was performed.
