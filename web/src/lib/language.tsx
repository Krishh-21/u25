import { createContext, use, useCallback, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { hindi } from './hindi.ts'

export type Language = 'en' | 'hi'
export type Say = (text: string, values?: { name: string }) => string
const KEY = 'featfolk-language'

const fill = (text: string, values?: { name: string }) => values ? text.replace('{name}', () => values.name) : text
export const inEnglish: Say = fill
const inHindi: Say = (text, values) => fill(Object.hasOwn(hindi, text) ? hindi[text] : text, values)

function stored(): Language {
  try {
    return localStorage.getItem(KEY) === 'hi' ? 'hi' : 'en'
  } catch {
    return 'en'
  }
}
const Context = createContext<{ language: Language, choose: (next: Language) => void, t: Say }>({ language: 'en', choose() {}, t: inEnglish })

/** The choice stays in this browser. It changes the site’s own words, never what a member wrote. */
export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguage] = useState(stored)
  useEffect(() => { document.documentElement.lang = language === 'hi' ? 'hi' : 'en-IN' }, [language])
  const choose = useCallback((next: Language) => {
    setLanguage(next)
    try {
      localStorage.setItem(KEY, next)
    } catch {
      // Private windows can refuse storage. The choice then lasts until the page closes.
    }
  }, [])
  const value = useMemo(() => ({ language, choose, t: language === 'hi' ? inHindi : inEnglish }), [language, choose])
  return <Context value={value}>{children}</Context>
}
export const useLanguage = () => use(Context)
export const useT = () => use(Context).t
