import { Sparkle } from 'lucide-react'
import type { Profile, Signal } from '../../../shared/contracts.ts'
import { useT } from '../lib/language.tsx'

export const signalNames: Record<Signal, string> = {
  replies: 'Replies within a day', 'on-time': 'Delivers on time', pays: 'Pays promptly', again: 'People work with them again',
}

/** Good habits from finished work here. With none to show, nothing appears at all. */
export function Signals({ p }: { p: Profile | undefined }) {
  const t = useT()
  if (!p?.signals?.length) return null
  return (
    <ul className="signals" aria-label={`What ${p.name} is known for here`}>
      {p.signals.map(s => <li key={s}><Sparkle aria-hidden />{t(signalNames[s])}</li>)}
    </ul>
  )
}
