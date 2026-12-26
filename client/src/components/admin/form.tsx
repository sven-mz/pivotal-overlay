import { cloneElement, useContext, useEffect, useId, useRef, useState, type FormEvent, type ReactElement, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { X } from 'lucide-react'
import { imageUrl } from '@/config'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { useToast } from '@/contexts/ToastContext'
import { apiError, uploadApi } from '@/services/api'
import { cn } from '@/lib/utils'
import { leaving, useUnsaved } from '@/lib/unsaved'
import { FormErrors, FormUploads } from './form-context'
import { LeaveDialog } from './leave-guard'
import { PageHeader } from './page'

const blank = (f: HTMLInputElement | HTMLSelectElement) => f.required && !f.value.trim()
/** Every form: title with a way back, sections, and a save bar that stays in view. `gone` says that the record was deleted meanwhile.
    While it is `loading` nothing can be typed or saved, because that would replace what is not shown yet.
    A field can explain its limits with `data-error`. `note` replaces what the bar says about changes. */
export function FormPage({ title, back, onBack, dirty, saving, loading = false, gone, note, save, onSave, children }: {
  title: string; back?: string; onBack?: () => void; dirty: boolean; saving: boolean; loading?: boolean; gone?: ReactNode; note?: string
  save: string; onSave: () => unknown; children: ReactNode
}) {
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [asking, ask] = useState(false)
  const [uploads, setUploads] = useState(0)
  const [count] = useState(() => (change: number) => setUploads((n) => n + change))
  useUnsaved(dirty)
  const bad = Object.keys(errors).length
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const invalid = [...e.currentTarget.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input,select')]
      .filter((f) => !f.validity.valid || blank(f))
    setErrors(Object.fromEntries(invalid.map((f) => [f.id,
      f.validity.valueMissing || blank(f) ? (f.tagName === 'SELECT' ? 'Choose an option.' : 'Fill in this field.') : f.dataset.error ?? 'Check this value.'])))
    if (invalid.length) invalid[0].focus()
    else onSave()
  }
  return (
    <>
      <PageHeader title={title} back={back} onBack={onBack && (() => { if (saving) return; if (dirty) ask(true); else onBack() })} />
      {onBack && <LeaveDialog open={asking} onOpenChange={ask} onLeave={onBack} />}
      <form noValidate onSubmit={submit} className="band flex flex-col !py-0"
        onChange={(e) => {
          const { id } = e.target as HTMLElement
          if (errors[id]) setErrors((old) => Object.fromEntries(Object.entries(old).filter(([key]) => key !== id)))
        }}>
        {gone && <p role="alert" className="py-4 text-warning">{gone}</p>}
        <FormUploads.Provider value={count}><FormErrors.Provider value={errors}><fieldset disabled={loading} className="contents">{children}</fieldset></FormErrors.Provider></FormUploads.Provider>
        <div className="sticky bottom-0 z-10 mx-[calc(var(--gutter)*-1)] mt-auto flex flex-wrap items-center gap-2.5 border-t bg-card px-(--gutter) py-3">
          <span role="status" className={cn('mr-auto', bad ? 'text-destructive' : dirty ? 'text-warning' : 'text-muted-foreground')}>
            {bad ? `Not saved. Check ${bad === 1 ? 'the marked field' : bad + ' fields'}.` : note ? note : gone ? 'Cannot be saved' : loading ? 'Loading' : saving ? 'Saving' : uploads ? 'Uploading the image' : dirty ? 'Unsaved changes' : 'No changes'}
          </span>
          {back ? <Button asChild variant="outline"><Link to={back} {...(dirty && leaving)}>{dirty ? 'Cancel' : 'Back'}</Link></Button>
            : onBack && <Button type="button" variant="outline" disabled={saving} onClick={onBack}>Cancel</Button>}
          <Button type="submit" disabled={saving || loading || uploads > 0 || !!gone}>{save}</Button>
        </div>
      </form>
    </>
  )
}

export function FormSection({ title, hint, children }: { title: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-wrap gap-x-10 gap-y-3 border-t py-5 first:border-t-0">
      <div className="w-full sm:w-(--section-label,220px)">
        <h2 className="font-semibold">{title}</h2>
        {hint && <p className="mt-0.5 text-[13px] leading-[17px] text-muted-foreground">{hint}</p>}
      </div>
      <div className="flex max-w-[800px] min-w-0 flex-[1_1_320px] flex-wrap content-start gap-x-4 gap-y-3.5">{children}</div>
    </section>
  )
}

type Control = ReactElement<{ id?: string; 'aria-invalid'?: boolean; 'aria-describedby'?: string }>
export function Field({ id, label, hint, className, children }: { id: string; label: string; hint?: ReactNode; className?: string; children: Control }) {
  const error = useContext(FormErrors)[id]
  const note = error || hint
  return (
    <div className={cn('flex min-w-0 flex-[1_1_200px] flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-[13px] leading-[17px] font-semibold">{label}</label>
      {cloneElement(children, { id, 'aria-invalid': !!error, 'aria-describedby': note ? id + '-note' : undefined })}
      {note && <p id={id + '-note'} role={error ? 'alert' : undefined} className={cn('text-[13px] leading-[17px]', error ? 'text-destructive' : 'text-muted-foreground')}>{note}</p>}
    </div>
  )
}

/** Something that is on or off, over the whole width of a section. */
export function SwitchField({ label, hint, checked, onChange }: { label: string; hint?: ReactNode; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="flex w-full items-center justify-between gap-3 pt-1 font-semibold">
      <span>{label}{hint && <span className="block text-[13px] leading-[17px] font-normal text-muted-foreground">{hint}</span>}</span>
      <Switch checked={checked} onCheckedChange={onChange} />
    </label>
  )
}

/** An uploaded file, or a link to an image elsewhere. */
export function ImageField({ label, url, contain, wide, dark, onChange }: { label: string; url: string; contain?: boolean; wide?: boolean; dark?: boolean; onChange: (url: string) => void }) {
  const { showToast } = useToast()
  const [busy, setBusy] = useState(false)
  const count = useContext(FormUploads)
  // Other fields may change during an upload, so its result goes to the newest version of the form.
  const change = useRef(onChange)
  useEffect(() => { change.current = onChange })
  // Text that is no full link yet. It stays in the field but is never used as an image.
  const [draft, setDraft] = useState<string>()
  const id = useId()
  const external = /^https?:/i.test(url)
  function set(next: string) { setDraft(undefined); change.current(next) }
  function link(text: string) {
    const next = text.trim()
    if (/^https:\/\/[^/\s]+\/\S+$/i.test(next) && URL.canParse(next)) return set(next)
    setDraft(next || undefined)
    if (external) onChange('')
  }
  async function upload(file?: File) {
    if (!file) return
    setBusy(true)
    count(1)
    try { set((await uploadApi.uploadImage(file)).data.url) }
    catch (error) { showToast(apiError(error, 'Could not upload the image.'), 'error') }
    finally { setBusy(false); count(-1) }
  }
  return (
    <div className="flex w-full flex-wrap items-center gap-3">
      {url && <img src={imageUrl(url)} alt={label} className={cn('size-16 rounded-md', contain ? 'bg-[#e9ebef] object-contain p-1.5' : 'bg-muted object-cover', wide && 'w-40', dark && 'bg-[#101114]')} />}
      <Button asChild variant="outline">
        <label className={cn('focus-within:outline-2 focus-within:outline-ring', busy && 'pointer-events-none opacity-50')}>
          {busy ? 'Uploading' : (url ? 'Replace ' : 'Upload ') + label.toLowerCase()}
          <input type="file" className="sr-only" disabled={busy} accept="image/png,image/jpeg,image/webp,image/svg+xml"
            onChange={(e) => { upload(e.target.files?.[0]); e.target.value = '' }} />
        </label>
      </Button>
      {url && <Button type="button" variant="ghost" onClick={() => set('')}><X /> Remove</Button>}
      <span className="text-[13px] text-muted-foreground">PNG, JPG, WebP or SVG, up to 5 MB</span>
      <Field id={id} label={label + ' link'} hint="Optional, instead of an upload. A full https link, for example to a CDN." className="flex-[1_1_100%]">
        <Input type="url" pattern="[Hh][Tt][Tt][Pp][Ss]://[^\/\s]+\/\S+" maxLength={2000} data-error="Use a full https link." value={draft ?? (external ? url : '')} onChange={(e) => link(e.target.value)} placeholder="https://cdn.example.com/image.webp" />
      </Field>
    </div>
  )
}
