import {useState} from 'react';
import {useLive} from '@/contexts/LiveContext';

/** Whether a match was deleted while its page is open. A match that was never in the list, such as a new one, is not. */
export function useDeleted(id?:string) {
  const {matches} = useLive();
  const here = matches.some(m=>m.id===id);
  const [seen,see] = useState<string>();
  if (here && seen!==id) see(id);
  return !!id && seen===id && !here;
}
