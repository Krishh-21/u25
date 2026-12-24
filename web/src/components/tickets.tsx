import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { withNext } from '../lib/format.ts'

const sides = [
  { role: 'creator', photo: '/media/kai.webp', gets: ['One page for all your work', 'Casting calls you can apply to', 'Terms agreed before you start'] },
  { role: 'brand', photo: '/media/tote.webp', gets: ['Creators by craft, city and language', 'Briefs that creators apply to', 'Terms agreed before work starts'] },
] as const

/** One way in for each role. */
export function Tickets({ page = 'signup', next = null, level }: { page?: 'signup' | 'login', next?: string | null, level: 2 | 3 }) {
  const Heading = `h${level}` as const
  return (
    <div className="tickets">
      {sides.map(({ role, photo, gets }) => (
        <div key={role} className={`ticket for-${role}`}>
          <img src={photo} alt="" loading="lazy" />
          <div>
            <Heading>I’m a {role}</Heading>
            <ul>{gets.map(g => <li key={g}>{g}</li>)}</ul>
            <Link to={withNext(`/${role}/${page}`, next)} className="btn">{page === 'login' ? 'Log in' : 'Join'} as a {role}<ArrowRight aria-hidden /></Link>
          </div>
        </div>
      ))}
    </div>
  )
}
