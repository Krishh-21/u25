import type { Store } from '../db/store.ts'
import type { Mode, Profile, ProfileFields, Role } from '../../shared/contracts.ts'
import { blankProfile, createPerson } from '../people/profiles.ts'

export const photo = (name: string) => '/media/' + name + '.webp'
function work(name: string, title: string, role: string) {
  return { image: photo(name), title, role, url: '' }
}
type Creator = {
  handle: string
  name: string
  headline: string
  city: string
  categories: string[]
  languages: string[]
  bio: string
  formats: string[]
  startingFee: number
  portfolio: ProfileFields['portfolio']
  remote: boolean
  accepts?: Mode[]
}
const creators: Creator[] = [
  {
    handle: 'tara',
    name: 'Tara Mehta',
    headline: 'Fashion stylist & art director',
    city: 'Mumbai',
    categories: ['Fashion', 'Lifestyle'],
    languages: ['English', 'Hindi', 'Marathi'],
    bio: 'I build looks out of vintage finds and pieces from homegrown labels. Usually on a terrace in Bandra by 6 am, chasing the last bit of blue before the city wakes up.',
    formats: ['Reels', 'Photo shoots', 'Lookbooks'],
    startingFee: 8500,
    remote: true,
    portfolio: [
      work('rooftop', 'Above the city', 'Styling and direction'),
      work('sunnies', 'Things I carry', 'Still life styling'),
      work('skate', 'The Sunday skate crew', 'Wardrobe styling'),
    ],
  },
  {
    handle: 'kabir',
    name: 'Kabir Singh',
    headline: 'Filmmaker & photographer',
    city: 'Bengaluru',
    categories: ['Film', 'Photography'],
    languages: ['Kannada', 'English', 'Hindi'],
    bio: 'Short documentaries, small cameras, long walks. I shoot kitchens, gigs and the communities that turn up for them. Happy to edit remotely.',
    formats: ['Short films', 'Reels', 'YouTube'],
    startingFee: 12000,
    remote: true,
    portfolio: [
      work('train', 'Last train west', 'Director of photography'),
      work('flowers', 'Before the stalls open', 'Director and editor'),
      work('citrus', 'First pour', 'Camera and edit'),
    ],
  },
  {
    handle: 'dev',
    name: 'Dev Nair',
    headline: 'DJ & music producer',
    city: 'Pune',
    categories: ['Music', 'Audio'],
    languages: ['Malayalam', 'Hindi', 'English'],
    bio: 'Club sets and original scores built from field recordings. I make room for a little city noise in every track. Looking for voices and independent filmmakers.',
    formats: ['Live sets', 'Music videos', 'Sound design'],
    startingFee: 10000,
    remote: true,
    portfolio: [
      work('vinyl', 'Side B', 'DJ set'),
      work('stage', 'Velvet room', 'Live producer'),
      work('gig', 'Indigo hour', 'Sound engineer'),
    ],
    accepts: ['paid', 'mixed', 'unpaid'],
  },
  {
    handle: 'mira',
    name: 'Mira D’Souza',
    headline: 'Beauty & lifestyle creator',
    city: 'Goa',
    categories: ['Beauty', 'Lifestyle'],
    languages: ['English', 'Konkani', 'Hindi'],
    bio: 'Skincare in real humidity, beach days and small Goan studios. I make warm, direct-to-camera stories in Konkani and English.',
    formats: ['UGC', 'Reels', 'Product photography'],
    startingFee: 6000,
    remote: true,
    portfolio: [
      work('pool', 'After a swim', 'Product styling'),
      work('skin', 'Sundown routine', 'Concept and UGC'),
    ],
  },
  {
    handle: 'isha',
    name: 'Isha Jain',
    headline: 'Food writer & recipe creator',
    city: 'Jaipur',
    categories: ['Food', 'Travel'],
    languages: ['Hindi', 'English', 'Rajasthani'],
    bio: 'Finding the good seats at family-run cafés and learning recipes from the people behind the counter. Available for hosted tastings in Jaipur.',
    formats: ['Reels', 'Editorial', 'Photography'],
    startingFee: 4500,
    remote: false,
    portfolio: [
      work('dosa', 'Breakfast down south', 'Food photography'),
      work('chaat', 'Five corners of Jaipur', 'Writer and host'),
      work('citrus', 'The afternoon menu', 'Recipe and photography'),
    ],
  },
  {
    handle: 'kai',
    name: 'Kai Lemtur',
    headline: 'Dancer & choreographer',
    city: 'Delhi',
    categories: ['Dance', 'Fashion'],
    languages: ['English', 'Hindi', 'Ao'],
    bio: 'Freestyle, footwork and movement direction. I work with streetwear labels and independent musicians, and run open sessions on weekends.',
    formats: ['Performance', 'Reels', 'Music videos'],
    startingFee: 9000,
    remote: false,
    portfolio: [
      work('duet', 'Walk the line', 'Choreography'),
      work('skate', 'A moving fit check', 'Movement direction'),
    ],
  },
  {
    handle: 'anika',
    name: 'Anika Rao',
    headline: 'Illustrator & print designer',
    city: 'Hyderabad',
    categories: ['Illustration', 'Design'],
    languages: ['Telugu', 'English', 'Hindi'],
    bio: 'I draw plants, portraits and scenes from local markets. I turn sketchbook pages into packaging, prints and small runs of wearable art.',
    formats: ['Illustration', 'Prints', 'Packaging'],
    startingFee: 7500,
    remote: true,
    portfolio: [
      work('leopard', 'After the monsoon', 'Screenprint artist'),
      work('tote', 'Indigo garden', 'Textile illustration'),
    ],
  },
  {
    handle: 'arjun',
    name: 'Arjun Shah',
    headline: 'Travel photographer',
    city: 'Kochi',
    categories: ['Travel', 'Photography'],
    languages: ['Malayalam', 'Tamil', 'English'],
    bio: 'On the road between the coast and the hills. I document slow travel, small stays and the people who keep the routes alive.',
    formats: ['Photo essays', 'YouTube', 'Reels'],
    startingFee: 15000,
    remote: true,
    portfolio: [
      work('hills', 'High road home', 'Landscape photography'),
      work('river', 'A quiet crossing', 'Documentary photographer'),
    ],
    accepts: ['paid', 'mixed', 'perks'],
  },
]

const brands = [
  [
    'goodform',
    'Goodform Studio',
    'Independent streetwear label',
    'Mumbai',
    'Fashion',
    'skate',
    'Small runs, easy layers and a home in skate culture. We collaborate on styling, dance and campaign films.',
  ],
  [
    'slowday',
    'Slowday Coffee',
    'Coffee bar & all-day kitchen',
    'Bengaluru',
    'Food',
    'citrus',
    'A neighbourhood café in Indiranagar. We host tastings and work with storytellers across food, design and music.',
  ],
  [
    'solkind',
    'Solkind',
    'Everyday skincare',
    'Goa',
    'Beauty',
    'skin',
    'We make simple skincare for humid cities. Open to thoughtful product diaries, still life photography and honest independent feedback.',
  ],
  [
    'smallhours',
    'Small Hours Live',
    'Live music collective',
    'Pune',
    'Music',
    'gig',
    'We put emerging artists on small stages. Looking for local music writers, photographers and sound artists.',
  ],
  [
    'fieldpost',
    'Fieldpost',
    'Independent travel journal',
    'Delhi',
    'Travel',
    'hills',
    'Slow photo essays and short films about the places we pass through. We commission work in India and from remote collaborators.',
  ],
  [
    'paperlane',
    'Paperlane',
    'Printed goods & creative studio',
    'Hyderabad',
    'Design',
    'tote',
    'An artist-led studio bringing original prints to everyday objects. We love collaborating on short-run editions.',
  ],
]

function option(
  role: Role,
  handle: string,
  name: string,
  city: string,
  category: string,
  image: string,
): Profile {
  return {
    ...blankProfile(name),
    id: 'sample_' + handle,
    handle,
    role,
    demo: true,
    completed: 0,
    city,
    categories: [category],
    avatar: photo(image),
  }
}

/** A hidden practice profile can still log back in. Never project a draft into the picker. */
export const sampleOptions = [
  ...creators.map((c) => option('creator', c.handle, c.name, c.city, c.categories[0], c.handle)),
  ...brands.map(([handle, name, , city, category, image]) =>
    option('brand', handle, name, city, category, image),
  ),
]

export function samplePeople(store: Store) {
  for (const { handle, ...fields } of creators) {
    const data = { ...blankProfile(fields.name), ...fields, published: true, avatar: photo(handle) }
    createPerson(store, 'creator', data, { demoHandle: handle })
  }
  for (const [handle, name, headline, city, category, image, bio] of brands) {
    const data = {
      ...blankProfile(name),
      headline,
      city,
      categories: [category],
      avatar: photo(image),
      bio,
      published: true,
      languages: ['English', 'Hindi'],
      remote: true,
    }
    createPerson(store, 'brand', data, { demoHandle: handle })
  }
}
