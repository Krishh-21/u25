import { useEffect, useRef, useState } from 'react'
import type { FocusEvent, PointerEvent, RefObject } from 'react'
import { useReducedMotion } from 'motion/react'
import { Pause, Play } from 'lucide-react'

/** True while any of the element is on screen. */
function useOnScreen(ref: RefObject<HTMLElement | null>) {
  const [on, setOn] = useState(typeof IntersectionObserver === 'undefined')
  useEffect(() => {
    if (!ref.current || typeof IntersectionObserver === 'undefined') return
    const watch = new IntersectionObserver(([entry]) => setOn(entry.isIntersecting))
    watch.observe(ref.current)
    return () => watch.disconnect()
  }, [ref])
  return on
}

/** For a section that moves on by itself. It waits off screen, while someone is busy with it, and once it has been stopped. */
export function useTurns(box: RefObject<HTMLElement | null>) {
  const [stopped, setStopped] = useState(false)
  const [picked, setPicked] = useState(false)
  const [pointed, setPointed] = useState(false)
  const [focused, setFocused] = useState(false)
  const moves = !useReducedMotion()
  const onScreen = useOnScreen(box)
  return {
    moves, stopped, setStopped, picked, setPicked, setPointed, held: stopped || pointed || focused || !onScreen,
    /** Someone choosing by keyboard shouldn’t have the choice move under them. */
    keys: {
      onFocus: (e: FocusEvent) => { if (e.target.matches(':focus-visible:not(.turn-btn)')) setFocused(true) },
      onBlur: () => setFocused(false),
    },
  }
}
type Turns = ReturnType<typeof useTurns>

/** Holds still while a mouse moves over something, and for three seconds after. A mouse left lying there doesn’t stop it for good. */
export function usePointing({ setPointed }: Turns) {
  const last = useRef('')
  const rest = useRef(0)
  useEffect(() => () => clearTimeout(rest.current), [])
  const settle = () => { clearTimeout(rest.current); setPointed(false) }
  return {
    onPointerMove: (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return
      const now = `${e.clientX} ${e.clientY}`
      // The page scrolling under a still mouse fires this too.
      if (last.current && last.current !== now) {
        setPointed(true)
        clearTimeout(rest.current)
        rest.current = window.setTimeout(settle, 3000)
      }
      last.current = now
    },
    onPointerLeave: () => { last.current = ''; settle() },
  }
}

export function TurnButton({ turns, of }: { turns: Turns, of: string }) {
  if (!turns.moves) return null
  return (
    <button type="button" className="icon-btn turn-btn" aria-label={`${turns.stopped ? 'Keep' : 'Stop'} ${of}`} onClick={() => turns.setStopped(!turns.stopped)}>
      {turns.stopped ? <Play aria-hidden /> : <Pause aria-hidden />}
    </button>
  )
}

/** The line is the timer, so holding it holds the change and letting go carries on from there. */
export function TurnLine({ turns, id, onTurn }: { turns: Turns, id: string, onTurn: () => void }) {
  if (!turns.moves) return null
  return (
    <span className="turn-line" aria-hidden>
      <span key={id} className={`${turns.picked ? 'slow' : ''} ${turns.held ? 'held' : ''}`} onAnimationEnd={onTurn} />
    </span>
  )
}
