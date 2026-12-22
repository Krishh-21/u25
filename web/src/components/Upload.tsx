import { useId, useState } from 'react'
import { ImagePlus, LoaderCircle } from 'lucide-react'
import { api } from '../../../shared/api.ts'
import { useStore } from '../lib/store.tsx'

const MAX_BYTES = 5 * 1024 * 1024
const accepted = ['image/jpeg', 'image/png', 'image/webp']
const byExtension: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }

/** Some browsers leave the type of a valid photo blank. Only then, go by its name. The server checks the real contents. */
function withType(file: File): Blob {
  if (file.type && file.type !== 'application/octet-stream') return file
  return new Blob([file], { type: byExtension[file.name.split('.').at(-1)!.toLowerCase()] ?? '' })
}

export function Upload({ label, value, onChange, shape = 'portrait' }: {
  label: string, value: string, onChange: (url: string) => void, shape?: 'portrait' | 'square' | 'wide'
}) {
  const id = useId()
  const { ask } = useStore()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pick = async (file: File | undefined) => {
    if (!file) return
    const photo = withType(file)
    if (!accepted.includes(photo.type)) return setError('Choose a JPEG, PNG or WebP photo.')
    if (file.size > MAX_BYTES) return setError('Choose a photo under 5 MB.')
    setError('')
    setBusy(true)
    const result = await ask(() => api.upload(photo))
    setBusy(false)
    if (result.ok) onChange(result.data.url)
    else setError(result.message)
  }
  return (
    <div className={`upload ${shape}`}>
      <input
        id={id} type="file" className="sr" accept={accepted.join(',')} disabled={busy} aria-describedby={error ? id + 'e' : id + 'h'}
        onChange={e => {
          void pick(e.target.files?.[0])
          e.target.value = ''
        }}
      />
      <label htmlFor={id} className="upload-label">{label}</label>
      <label htmlFor={id} className="upload-box" aria-hidden>
        {value && <img src={value} alt="" />}
        <span>{busy ? <LoaderCircle className="spin" /> : <ImagePlus />}{busy ? 'Uploading' : value ? 'Replace' : 'Add photo'}</span>
      </label>
      {value && !busy && <button type="button" className="link" onClick={() => onChange('')}>Remove photo</button>}
      <p className="hint" id={id + 'h'}>JPEG, PNG or WebP, up to 5 MB</p>
      {error && <p className="error" id={id + 'e'} role="alert">{error}</p>}
    </div>
  )
}
