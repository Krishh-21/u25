import type { Store } from '../db/store.ts'
import type { BriefDraft, Terms } from '../../shared/contracts.ts'
import { indiaToday } from '../terms.ts'
import { publishBrief } from '../market/briefs.ts'
import { decide, propose } from '../market/negotiation.ts'
import { save } from '../market/safety.ts'
import { samplePeople, photo } from './people.ts'

const date = (days: number) => indiaToday(Date.now() + days * 86_400_000)
const sample = (name: string) => 'sample_' + name

function terms(partial: Partial<Terms> & Pick<Terms, 'mode' | 'work'>): Terms {
  const gift = partial.mode === 'gift'
  return {
    currency: 'INR',
    fee: 0,
    perk: '',
    payment: partial.fee ? 'Bank transfer within 7 days of approval' : '',
    rights: gift ? '' : 'Organic reposts for 30 days. No paid ads or exclusivity.',
    credit: gift ? '' : 'Credit all contributors by name and handle.',
    due: date(25),
    revisions: gift ? 0 : 1,
    posting: false,
    ...partial,
  }
}

function opportunities() {
  return [
    {
      owner: 'goodform',
      image: 'skate',
      title: 'Streetwear in motion',
      category: 'Fashion',
      location: 'Mumbai',
      description:
        'Style and shoot our new skate collection on a neighbourhood street. Bring a friend and pitch a route in the city.',
      terms: terms({
        mode: 'mixed',
        fee: 18000,
        perk: 'Two outfits to keep, shipped at our cost before the shoot.',
        work: 'One 30-second vertical video and three edited stills. Post the video to Instagram.',
        posting: true,
      }),
    },
    {
      owner: 'slowday',
      image: 'citrus',
      title: 'A first sip of the citrus menu',
      category: 'Food',
      location: 'Bengaluru',
      description:
        'Try our three new iced drinks with a friend. We’d love a short, honest café diary in English or Kannada.',
      languages: ['English', 'Kannada'],
      terms: terms({
        mode: 'perks',
        perk: 'A guided tasting for two, including food, on a weekday of your choice.',
        work: 'One 20-second café diary posted to your account. We will reserve your table.',
        posting: true,
      }),
    },
    {
      owner: 'smallhours',
      image: 'gig',
      title: 'Backstage, on film',
      category: 'Music',
      location: 'Pune',
      description:
        'Photograph a night of indie music from load-in to the last train. A film grain look is welcome. Venue access is arranged.',
      terms: terms({
        mode: 'paid',
        fee: 12500,
        work: 'Deliver a set of 15 edited photographs and one vertical artist portrait.',
      }),
    },
    {
      owner: 'solkind',
      image: 'skin',
      title: 'The first-try skincare box',
      category: 'Beauty',
      location: 'India',
      remote: true,
      description:
        'Get our new travel-size set in the mail and try it at your own pace. No review or public coverage is expected.',
      terms: terms({
        mode: 'gift',
        perk: 'A travel skincare set delivered anywhere in India. Shipping covered by us.',
        work: '',
      }),
    },
    {
      owner: 'fieldpost',
      image: 'hills',
      title: 'Postcards from the hills',
      category: 'Travel',
      location: '',
      remote: true,
      description:
        'Send us a story from a recent mountain journey. We are commissioning self-shot visual essays for our digital journal.',
      languages: ['English', 'Hindi', 'Tamil'],
      terms: terms({
        mode: 'paid',
        fee: 320,
        currency: 'USD',
        work: 'Six landscape images and a 300-word field note.',
        rights: 'Non-exclusive use in one issue of our digital journal for 12 months. No ads.',
      }),
    },
    {
      owner: 'anika',
      image: 'tote',
      title: 'A printmaker meets a stylist',
      category: 'Design',
      location: 'Hyderabad',
      remote: true,
      description:
        'I’ve printed a small run of illustrated bags. Looking for a stylist to build a one-day editorial with me for our books.',
      terms: terms({
        mode: 'unpaid',
        work: 'You style two looks. I supply illustrated pieces, shoot and edit four final images.',
        credit: 'Equal name and role credits in both portfolios.',
        rights: 'Both can use the final images in portfolios only.',
      }),
    },
    {
      owner: 'kabir',
      image: 'flowers',
      title: 'A new score for a short film',
      category: 'Music',
      location: 'Bengaluru',
      remote: true,
      description:
        'I’m editing a two-minute film about flower markets at dawn. Looking for an original score with space for natural sound.',
      terms: terms({
        mode: 'paid',
        fee: 9500,
        work: 'A two-minute original score and one clean mix.',
        rights: 'Festival screenings and online release of this film only. No additional licensing.',
      }),
    },
    {
      owner: 'paperlane',
      image: 'leopard',
      title: 'Studio days with Paperlane',
      category: 'Illustration',
      location: 'Hyderabad',
      description:
        'Join our print workshop and illustrate a small botanical series for a limited run of cards. We will cover materials.',
      languages: ['Telugu', 'English'],
      terms: terms({
        mode: 'mixed',
        fee: 14500,
        perk: 'A two-day workshop pass with printing supplies and lunch.',
        work: 'Deliver three original botanical drawings in print-ready format.',
        rights: 'One edition of 500 cards within six months. Artist retains all other rights.',
      }),
    },
  ]
}

export function seed(store: Store) {
  store.transaction(() => {
    if (store.one('SELECT 1 FROM people WHERE demo=1 LIMIT 1')) return
    samplePeople(store)
    const listings = opportunities()
    const ids = new Map<string, string>()
    for (const [index, item] of [...listings.entries()].reverse()) {
      const { owner, image, ...details } = item
      const draft: BriefDraft = {
        languages: ['English', 'Hindi'],
        remote: false,
        ...details,
        deadline: date(8 + index),
        image: photo(image),
      }
      ids.set(owner, publishBrief(store, sample(owner), draft))
    }
    const tara = sample('tara')
    const kabir = sample('kabir')
    const brand = sample('goodform')
    const accepted = propose(store, tara, {
      recipientId: kabir,
      makerId: tara,
      title: 'Rooftop portrait exchange',
      message: 'I can style two looks for a portrait session. Want to trade for a set of your frames?',
      terms: terms({
        mode: 'unpaid',
        work: 'Tara styles two looks and Kabir shoots and edits four portraits.',
        rights: 'Personal portfolio use only. No resale or commercial use.',
      }),
    })
    decide(store, kabir, accepted.id, { action: 'accept', version: 1 })
    decide(store, kabir, accepted.id, {
      action: 'message',
      version: 2,
      text: 'Count me in. I can bring the camcorder as well.',
    })
    propose(store, brand, {
      recipientId: tara,
      makerId: tara,
      title: 'A rooftop lookbook',
      message: 'We loved the movement in your skate series. Would you style our next lookbook in Mumbai?',
      terms: terms({
        mode: 'mixed',
        fee: 22000,
        perk: 'Two looks to keep. Courier arranged by the studio.',
        work: 'Style three looks and deliver six campaign stills.',
        rights: 'Website and organic social use for 60 days.',
      }),
    })
    propose(store, sample('kai'), {
      recipientId: brand,
      makerId: sample('kai'),
      briefId: ids.get('goodform'),
      title: listings[0].title,
      message:
        'I’d love to build the edit around a short movement sequence. My crew can join in Mumbai next week.',
      terms: listings[0].terms,
    })
    save(store, brand, sample('kai'), true)
    save(store, tara, ids.get('anika')!, true)
  })
}
