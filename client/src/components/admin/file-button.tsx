import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/** A button that lets people choose files. The same file can be chosen twice in a row. */
export function FileButton({ children, accept, multiple, disabled, size, onFiles }: {
  children: ReactNode; accept: string; multiple?: boolean; disabled?: boolean; size?: 'sm'; onFiles: (files: File[]) => void
}) {
  return (
    <Button asChild variant="outline" size={size} className={cn(disabled && 'pointer-events-none opacity-50')}><label className="focus-within:outline-2 focus-within:outline-ring">{children}
      <input type="file" className="sr-only" multiple={multiple} accept={accept} disabled={disabled} onChange={(e) => { const files = [...e.target.files ?? []]; e.target.value = ''; if (files.length) onFiles(files) }} /></label></Button>
  )
}
