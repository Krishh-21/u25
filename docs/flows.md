# Featfolk · journeys and permissions

## Connect a social account

From Settings or the workspace, either role can open the [social connection flow](social.plan.md). The account holder sends a specific Instagram message or authorizes Instagram or YouTube. After provider evidence is checked, the member chooses the account, decides whether to show it on a public profile and confirms. This does not publish a draft or activate a payout. Only the member can change visibility or disconnect. See the [client contract](social.contract.md).

The front page has a crate of up to eight portfolio pieces, with a different craft on each tab first. It is left out when there are fewer than three pieces. A record behind comes to the front when picked, and the front one opens the work. The crate moves on every four seconds, or twelve after someone picks. A button stops it. It also waits off screen, during keyboard use and while a mouse moves over it, and never moves on its own for visitors who prefer reduced motion.

The front page shows five example offers in turn, about five seconds each and longer after someone picks one. A button stops them. They also wait while the example is being read or is off screen, and never move on their own for visitors who prefer reduced motion.

Visitors who are not logged in end the front page with two tickets, one for creators and one for brands. The Join and Log in pages use the same two and keep the page the visitor was heading for.

## Move around as a member

Both roles share seven sections: **Home**, **Discover**, **Casting calls**, **Bookings**, **Messages**, **Wallet** and **Profile**. A side menu holds them on wide screens. Phones and tablets show the first five as tabs and keep Wallet and Profile in the menu.

- **Home** shows a published member with no projects yet a short list of first steps: a photo, a piece of work or a first brief, a channel where linking is available, and a call or a creator to approach. Nothing on it is required, and it leaves once the first offer exists.
- **Unsent text** is never dropped silently. Leaving a brief, offer, application, setup step, message, note or report asks first. So do closing a dialog that holds text and logging out. This is a warning, not a saved draft: leaving anyway, or a crash, still loses the text.
- **Casting calls** lists open briefs, the member's own calls with applicant counts, and a creator's applications.
- **Bookings** starts when both people accept. It groups work by due date and never lists an open offer as booked. Submitted work is not late.
- **Messages** keeps offers and conversations together. Free chat still opens only after acceptance.
- **Wallet** records agreed fees and perks and whether the maker confirmed them. It is not a balance. Currencies stay separate, and test payments never count towards a total.
- **Notifications** cover the other person's decisions and messages, due dates, matching calls, payment updates, expiring social links and answers from support. Opening the page marks them as read. Reading a conversation also clears its own. Reminders and matching calls can be switched off. Offers and replies cannot. Paused contacts are left out.

## Find someone

```mermaid
flowchart LR
  Home[Landing] --> Explore[Browse portfolios and briefs]
  Explore --> Detail[Profile or brief]
  Detail --> Action[Save, apply or invite]
  Action -->|Visitor| Choose{Choose a role}
  Choose --> Creator[Creator login or signup]
  Choose --> Brand[Brand login or signup]
  Creator --> Return[Resume selection]
  Brand --> Return
  Action -->|Member| Return
  Return --> Propose[Write terms or use a brief]
  Propose --> Inbox[Recipient inbox]
```

- **Creator.** Lead with work, a short headline, city, remote availability, languages, formats, starting rate, accepted deal types and portfolio links. Choose what to publish. Find peers by craft, locality or language and brands open to ideas. Save a shortlist, pitch directly, post a peer call or apply to an opportunity.
- **Brand.** Lead with company name, industry, website, location, product and open campaigns. Search and save creators, offer a deal or publish a brief. Review applicants, shortlist privately, accept one or more, close intake separately. A company cannot apply to its own campaign or send another company a creator deal.
- **Everyone.** Distinct role entry paths share one authentication system. Bad credentials or role mismatch keep the user outside. Registration starts a private draft. Publishing is explicit. Editing, pausing requests and hiding the listing are separate controls. Return to the intended profile or brief after onboarding. A hidden profile is omitted from public discovery. A signed-out visitor can still see public data.

## Reach a decision

```mermaid
stateDiagram-v2
  [*] --> Pending: invitation, pitch or application
  Pending --> Pending: counter replaces offer and flips decision
  Pending --> Declined: recipient declines
  Pending --> Withdrawn: proposer withdraws
  Pending --> Active: recipient accepts latest version
  Active --> Submitted: maker shares delivery
  Submitted --> Active: partner requests an allowed revision
  Submitted --> Completed: partner approves
  Active --> Completed: gift recipient confirms receipt
  Active --> Cancelled: both agree
  Submitted --> Cancelled: both agree
  Completed --> Completed: record receipt or review partner
```

Every proposal decision checks membership, authority and the current version. New proposals, counters and acceptances also check the delivery date. Once work begins, people can still send late work or acknowledge a late payment. Only the other person can accept the latest terms. A counter creates a fresh version and keeps both perspectives in the timeline. A message cannot change an agreement. The maker delivers work and receives the agreed cash or benefit. In a peer request either creator may take that role. The partner is always the other participant. A counter never silently reverses who pays whom.

| Situation | Expected result | Recovery |
| --- | --- | --- |
| A sends a gift request for a stay | No post, work, usage, revisions or credit fields | B can counter with a barter exchange, requiring fresh acceptance |
| A brand closes intake | Existing applications and agreements stay accessible | New applications stop, existing offers can be decided |
| Two tabs decide the same version | Only the first succeeds | Reload the newer terms before acting |
| Due date elapses before acceptance | Expired terms cannot be accepted | Send a counter with a new date, decline or withdraw |
| Work link needs changes | Partner may request a revision within the agreed count | Maker resubmits, preserving prior links |
| Work approved, money outstanding | Work is complete, payment stays unconfirmed | Only the maker can record an external receipt |
| Project cannot proceed | Either side can request cancellation | Partner agrees or rejects, preserving an audit record |
| Unwanted contact | Report saves a private record, block stops new contact in both directions | Keep the agreement history visible, offer unblock |
| Profile is hidden or a link is invalid | Reveal no unrelated private data | Offer a path back to discovery |

## Run a campaign

1. A brand opens **Casting calls**, then **Campaigns**, and groups its briefs and projects under one planning budget.
2. A brief lists its applicants with filters, a side-by-side view and one answer for several people. **Creators who fit** gives reasons taken from public profiles, never a score.
3. During the work, the maker can share a draft. Either person can point at the photo or name a time in the video, and mark a note as sorted.
4. After delivery, the maker can add post figures. The campaign adds them up.
5. Each person writes a review without seeing the other one. **Work together again** starts a new offer from the last terms with an empty date.

Members can switch the menu, offers and project steps to Hindi in **Settings**. Text written by members is never translated.

## A complete example

Mira sends a café a proposal for one short video, ₹8,000 and a tasting for two. She asks for creator credit, one revision and 30 days of organic reposts. The café counters with ₹9,000 and 60 days. Mira can compare the original terms, then accept or counter. She acknowledges the tasting when she visits. The café asks for a shorter opening, then approves the second link. The cash stays marked unconfirmed until Mira records receipt. Both can leave a public review without publishing the fee or private conversation.

## On a configured site

```mermaid
flowchart TD
  A[Choose creator or brand] --> B[Verify the mailbox]
  B --> C[Confirm age, review terms and create account]
  C --> D[Private profile]
  D --> E[Publish]
  E --> F[Invite a collaborator or apply to a brief]
  F --> G[Review the current proposal]
  G -->|Counter| G
  G -->|Other participant accepts| H[Work and delivery]
  H -->|Changes requested| H
  H -->|Approved| I[Completed record]
  I --> J{Agreed exchange}
  J -->|Eligible hosted INR| K[Payer opens checkout]
  K --> L[Provider confirms payment facts]
  L --> M[Maker confirms receipt separately]
  J -->|Direct fee or perk| M
  J -->|No compensation| N[Review]
  M --> N
```

A no-obligation gift has no delivery requirement. The gift recipient confirms receipt. A maker confirms a perk separately on mixed work. Both people can review completed work independently of the fee receipt.

| Member action | Authority and result |
| --- | --- |
| Verify ownership | The email code is specific to the address, role and purpose. Accounts from the earlier pilot require both the old password and an email reset in the same browser. |
| Save a draft | Each setup step requires a still-private profile. A stale tab cannot publish a private change to an already listed profile. |
| Check a portfolio | A published member requests a check on one listed link. An operator compares the public name and proof. The badge can be revoked. It does not certify legal identity. |
| Make a decision | The sender cannot accept their own proposal. If another tab changes the project, an open confirmation requires review of the newer version. |
| Pay an eligible fee | Only the payer starts checkout. A browser return never settles the record. Webhooks and provider lookups establish status. A refund or final loss is separate from any receipt. |
| Report or block | A report has a private reference. A block ends further contact. An operator can close frozen work after reviewing a project report. That does not decide what remains owed. |
| Reset a password | A signed-in user first logs out. Either an emailed code or a saved recovery code works on a verified account. Reset retires existing sessions. A saved-code reset shows a new code once. |
| Review new terms | A member may hide the profile, download data, sign out, request support or close an eligible account before accepting the new version. |
| Close an account | A fresh password and confirmation are required. Resolve unfinished work and payments first. Private login and public material are removed. Counterparty, safety and payment records can remain under the retention policy. |

See [deployment](engineering/deploy.md), [support and account closure](engineering/trust.md) and [hosted fees](engineering/payments.md) before public access.
