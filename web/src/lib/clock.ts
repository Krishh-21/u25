/** Reads 1:05, 01:02:03 or plain seconds. Null when it isn’t a time. */
export function seconds(typed: string): number | null {
  const parts = typed.trim().split(':')
  if (parts.length > 3 || !parts.every(p => /^\d{1,5}$/.test(p)) || parts.slice(1).some(p => Number(p) > 59)) return null
  const total = parts.reduce((sum, p) => sum * 60 + Number(p), 0)
  return total <= 86_400 ? total : null
}
export function clock(total: number) {
  const two = (n: number) => String(n).padStart(2, '0')
  const h = Math.floor(total / 3600)
  const m = Math.floor(total / 60) % 60
  return h ? `${h}:${two(m)}:${two(total % 60)}` : `${m}:${two(total % 60)}`
}
/** Opens a YouTube link at the moment a note is about. Other sites have no agreed way to do that. */
export function linkAt(link: string, at: number) {
  const url = new URL(link)
  if (!/^((www|m)\.)?youtube\.com$|^youtu\.be$/.test(url.hostname)) return link
  url.searchParams.set('t', at + 's')
  return url.href
}
