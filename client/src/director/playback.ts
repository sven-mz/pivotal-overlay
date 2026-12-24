/** The match in which the server plays a recording. */
export const demoMatch='demo-playback';
/** In place of a file: the invented map of the server. */
export const sampleMap='rehearsal';
export type PlaybackRound={t:number;map:string;round:number;warmup:boolean;score:[number,number]};

/** The round being played at a position in the recording. */
export const roundAt=(rounds:PlaybackRound[],position:number)=>Math.max(0,rounds.filter(r=>r.t<=position).length-1);
export const roundName=(r:PlaybackRound)=>r.warmup?'Warmup':`Round ${r.round+1}, ${r.score.join(' : ')}`;
export function clock(ms:number){
  const s=Math.floor(ms/1000),h=Math.floor(s/3600),two=(n:number)=>String(n).padStart(2,'0');
  return (h?h+':'+two(Math.floor(s/60)%60):Math.floor(s/60))+':'+two(s%60);
}
