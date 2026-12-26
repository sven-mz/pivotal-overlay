import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** Something that is only shown in a section, with what can be done about it. `bad` marks a state that needs a look. */
export function Row({ label, bad, children, action }: { label: string; bad?: boolean; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-2">
      <div className="min-w-0 flex-[1_1_160px]"><p className="text-[13px] leading-[17px] text-muted-foreground">{label}</p><p className={cn('font-semibold break-words', bad && 'text-warning')}>{children}</p></div>
      {action && <div className="flex flex-wrap gap-2.5">{action}</div>}
    </div>
  );
}
