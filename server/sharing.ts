import type { Store } from './db/store.ts'
import type { Express } from 'express'
import { indiaToday } from './terms.ts'
import { listPeople, person } from './people/profiles.ts'
import { getBrief } from './market/briefs.ts'

type Preview = { title: string; description: string; image?: string }
const publicPages = new Map<string, Preview>([
  [
    '/',
    {
      title: 'Find your feat.',
      description: 'Show your work, find creators and brands, and agree on a fee, perks or a shared project.',
    },
  ],
  [
    '/creators',
    {
      title: 'Meet creators',
      description:
        'Find creators by language, location, format and the kinds of collaborations they welcome.',
    },
  ],
  [
    '/brands',
    {
      title: 'Meet brands',
      description: 'Explore brand profiles, their latest opportunities and the ways they work with creators.',
    },
  ],
  [
    '/briefs',
    {
      title: 'Open briefs',
      description: 'Browse collaboration briefs with clear fees, perks, usage rights and deadlines.',
    },
  ],
  [
    '/how-it-works',
    {
      title: 'How Featfolk works',
      description: 'Learn how to build a portfolio, propose terms, share work and record what you received.',
    },
  ],
  [
    '/terms',
    { title: 'Terms', description: 'Read the current terms for creators and brands using Featfolk.' },
  ],
  [
    '/privacy',
    {
      title: 'Privacy notice',
      description: 'Learn what is visible on Featfolk and how to control, download and close your account.',
    },
  ],
  [
    '/support',
    {
      title: 'Support',
      description: 'Get help with a Featfolk account, payment, safety concern or privacy request.',
    },
  ],
])

function profilePreview(store: Store, handle: string, piece?: string): Preview | undefined {
  const row = store.one<{ id: string }>('SELECT id FROM people WHERE handle=?', handle)
  if (!row) return
  const member = person(store, row.id)
  if (!member.published) return
  if (piece) {
    const work = member.portfolio[Number(piece) - 1]
    if (!work) return
    return {
      title: work.title + ' by ' + member.name,
      description: work.role || member.headline,
      image: work.image || member.avatar,
    }
  }
  return {
    title: member.name,
    description: [member.headline, member.city, member.country].filter(Boolean).join(' · '),
    image: member.avatar || member.portfolio.find((work) => work.image)?.image,
  }
}

function briefPreview(store: Store, id: string): Preview | undefined {
  const row = store.one<{ owner: string }>('SELECT owner FROM briefs WHERE id=?', id)
  if (!row) return
  const owner = person(store, row.owner)
  if (!owner.published) return
  const brief = getBrief(store, id)
  if (!brief.open) return
  return {
    title: brief.title + ' with ' + owner.name,
    description: brief.description.slice(0, 220),
    image: brief.image || owner.avatar,
  }
}

function preview(store: Store, path: string): Preview | undefined {
  const profile = /^\/p\/([a-z0-9-]+)(?:\/work\/([1-9][0-9]?))?\/?$/.exec(path)
  if (profile) return profilePreview(store, profile[1], profile[2])
  const listing = /^\/briefs\/(b_[a-f0-9-]+)\/?$/.exec(path)
  if (listing) return briefPreview(store, listing[1])
  return undefined
}

function escape(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}

const early = (href: string, media?: string) =>
  '<link rel="preload" as="image" fetchpriority="high" href="' +
  escape(href) +
  (media ? '" media="' + media : '') +
  '" />'

/** The photos a page opens with, in the order the web client shows them, so they need not wait for its code. */
function openingPhotos(store: Store, path: string, samples: boolean) {
  const role = path === '/' || path === '/creators' ? 'creator' : path === '/brands' ? 'brand' : undefined
  if (!role) return [preview(store, path)?.image]
  const listed = listPeople(store).filter(
    (member) => member.role === role && member.published && (samples || !member.demo),
  )
  // The front page skips anyone without a photo. The directory shows them a lettered plate.
  return (path === '/' ? listed.filter((member) => member.avatar) : listed)
    .slice(0, 2)
    .map((member) => member.avatar)
}

/** Link unfurlers get only public information, independent of the request's session. */
export function sharePage(
  store: Store,
  source: string,
  path: string,
  origin: string,
  demo: boolean,
  samples = demo,
) {
  const links = openingPhotos(store, path, samples)
    .filter((image) => image !== undefined && image !== '')
    .flatMap((image) =>
      // Phones ask for the smaller copy of a member's photo, so each screen loads one version only.
      image!.startsWith('/api/')
        ? [early(image + '?size=small', '(max-width: 820px)'), early(image!, '(min-width: 820.02px)')]
        : [early(image!)],
    )
  const template = links.length ? source.replace('</head>', () => links.join('\n') + '\n</head>') : source
  const data = publicPages.get(path) ?? preview(store, path)
  const robots = '<meta name="robots" content="noindex,nofollow" />'
  if (!data) return template.replace('</head>', robots + '\n</head>')
  if (demo && publicPages.has(path)) return template.replace('</head>', robots + '\n</head>')
  const title = escape(data.title + ' | Featfolk')
  const description = escape(data.description)
  const tags = [
    demo ? robots : '<link rel="canonical" href="' + escape(origin + path) + '" />',
    '<meta property="og:site_name" content="Featfolk" />',
    '<meta property="og:type" content="website" />',
    '<meta property="og:title" content="' + title + '" />',
    '<meta property="og:description" content="' + description + '" />',
    '<meta property="og:url" content="' + escape(origin + path) + '" />',
    ...(data.image
      ? [
          '<meta property="og:image" content="' + escape(origin + data.image) + '" />',
          '<meta name="twitter:card" content="summary_large_image" />',
        ]
      : []),
  ].join('\n')
  return template
    .replace(/<title>[^<]*<\/title>/, () => '<title>' + title + '</title>')
    .replace(
      /<meta name="description"[^>]*>/,
      () => '<meta name="description" content="' + description + '" />',
    )
    .replace('</head>', () => tags + '\n</head>')
}

/** Only an explicit live origin can opt the public catalog in to search. Never read a visitor's session. */
export function discovery(app: Express, store: Store, origin?: string) {
  app.get('/robots.txt', (_req, res) => {
    res
      .set('Cache-Control', 'no-store')
      .type('text')
      .send(
        origin
          ? 'User-agent: *\nDisallow: /api/v1/auth/\nDisallow: /api/v1/payments/\nSitemap: ' +
              origin +
              '/sitemap.xml\n'
          : 'User-agent: *\nDisallow: /\n',
      )
  })
  app.get('/sitemap.xml', (_req, res) => {
    if (!origin) return res.status(404).end()
    const listings = store.all<{ path: string }>(
      `SELECT '/p/'||handle AS path FROM people
      WHERE demo=0 AND json_extract(fields,'$.published')=1
      UNION ALL SELECT '/briefs/'||b.id FROM briefs b JOIN people p ON b.owner=p.id
      WHERE p.demo=0 AND json_extract(p.fields,'$.published')=1 AND b.closed=0 AND json_extract(b.body,'$.deadline')>=?
      LIMIT ?`,
      indiaToday(),
      50_000 - publicPages.size,
    )
    const paths = [...publicPages.keys(), ...listings.map((item) => item.path)]
    const entries = paths.map((path) => '<url><loc>' + escape(origin + path) + '</loc></url>').join('')
    res
      .set('Cache-Control', 'no-store')
      .type('application/xml')
      .send(
        '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
          entries +
          '</urlset>',
      )
  })
}
