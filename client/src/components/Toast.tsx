import { useEffect, useRef } from 'react';
import { Check, Info, TriangleAlert, X } from 'lucide-react';
import { cn } from '@/lib/utils';

interface ToastProps {
  message: string;
  type: 'success' | 'error' | 'info';
  onClose: () => void;
}

const icons = { success: Check, error: TriangleAlert, info: Info };

export default function Toast({ message, type, onClose }: ToastProps) {
  // The parent renders often. The countdown must not restart with it.
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useEffect(() => {
    const timer = setTimeout(() => close.current(), type === 'error' ? 8000 : 3000);
    return () => clearTimeout(timer);
  }, [type]);

  const Icon = icons[type];
  return (
    <div role={type === 'error' ? 'alert' : 'status'}
      className={cn('app animate-slide-in flex max-w-sm min-w-64 items-center gap-2.5 rounded-lg border bg-popover py-2 pr-2 pl-3 shadow-lg motion-reduce:animate-none', type === 'error' ? 'border-destructive' : 'border-input')}>
      <Icon aria-hidden className={cn('size-[18px] shrink-0', type === 'error' ? 'text-destructive' : 'text-primary')} />
      <p className="flex-1 font-semibold break-words">{message}</p>
      <button onClick={onClose} aria-label="Dismiss" className="grid size-7 shrink-0 place-items-center rounded-md hover:bg-border"><X className="size-4" /></button>
    </div>
  );
}
