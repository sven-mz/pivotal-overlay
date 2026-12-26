import {randomBytes} from 'node:crypto';
import express,{type Response} from 'express';

/* Downloads that need the admin key. A browser saves a file straight to the disk only from a link, and a link cannot carry the key.
   So the page asks with the key first and gets a link that works once, for a minute. */
type Offer = {send:(res:Response)=>void;drop:()=>void;timer:NodeJS.Timeout};
const offers = new Map<string,Offer>();

/** The link for a download. `drop` runs when nobody used it in time. */
export function offerDownload(send:Offer['send'],drop=()=>{},time=60000) {
  const key = randomBytes(24).toString('hex');
  const timer = setTimeout(()=>{offers.delete(key);drop();},time).unref();
  offers.set(key,{send,drop,timer});
  return {url:'/api/downloads/'+key};
}
export const downloadsRouter = express.Router();
downloadsRouter.get('/:key',(req,res)=>{
  const offer = offers.get(req.params.key);
  if (!offer) return res.status(404).json({error:'This download has expired. Start it again.'});
  // Express answers HEAD here too, which must not use up the link.
  if (req.method==='HEAD') return res.sendStatus(200);
  offers.delete(req.params.key);
  clearTimeout(offer.timer);
  res.set('Cache-Control','no-store');
  return offer.send(res);
});
