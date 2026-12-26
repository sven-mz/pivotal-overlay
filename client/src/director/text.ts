/** The look of an explanation below a setting. */
export const help='text-[13px] leading-[17px] text-muted-foreground';
/** A time left, as somebody would say it. */
export const clock=(n:number)=>n<60?n+' s':Math.floor(n/60)+':'+String(n%60).padStart(2,'0');
