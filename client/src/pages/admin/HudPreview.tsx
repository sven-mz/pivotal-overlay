import {useCallback,useEffect,useState} from 'react';
import {Link} from 'react-router-dom';
import {Band,ConfirmDialog,PageHeader} from '@/components/admin/page';
import RadarTheme from '@/components/admin/RadarTheme';
import HudColors from '@/components/admin/HudColors';
import HudLogos from '@/components/admin/HudLogos';
import HudSettings from '@/components/admin/HudSettings';
import type {Hud} from '@/huds/state';
import {Button} from '@/components/ui/button';
import {NativeSelect} from '@/components/ui/native-select';
import {Switch} from '@/components/ui/switch';
import {useToast} from '@/contexts/ToastContext';
import {groupedSamples,layerGroups,sceneGroups,scenes} from '@/director/program';
import {isMain,type Sponsor} from '@/director/sponsors';
import {hudName} from '@/lib/hud';
import {retry} from '@/lib/retry';
import api,{apiError,liveQuestion} from '@/services/api';
import {FormSection} from '@/components/admin/form';

const manifests=import.meta.glob<{version?:string}>('../../huds/*/hud.json',{eager:true,import:'default'});

export default function HudPreview() {
  const {showToast} = useToast();
  const [view,setView] = useState('normal');
  const [sponsor,setSponsor] = useState('0');
  const [saved,setSaved] = useState<Sponsor[]>();
  const [themed,reload] = useState(0);
  const [huds,setHuds] = useState<Hud[]>([]);
  const [saving,setSaving] = useState(false);
  const [chosen,choose] = useState(0);
  const hud=huds.find(h=>h.id===chosen)||huds[0];
  const [problems,setProblems] = useState<{folder:string;error:string}[]>([]);
  /** What the program has newer than the data folder, and the question about replacing it. */
  const [outdated,setOutdated] = useState<{name:string;changed:boolean}[]>([]);
  const [replacing,askUpdate] = useState<string>();
  /** An element that a live match shows, and the question about hiding it. */
  const [asked,ask] = useState<{hud:Hud;element:string;text:string}>();
  const [version,bump] = useState(0);
  // Changes by others show up on their own.
  useEffect(()=>{
    let next:ReturnType<typeof setTimeout>|undefined;
    const stop=retry(()=>Promise.all([api.get<Hud[]>('/huds'),api.get('/huds/problems'),api.get('/sponsors')]),([h,p,s])=>{
      // A template that lost its folder stays until the page is loaded again, so nobody edits another one by mistake.
      setHuds(old=>[...h.data,...old.filter(o=>!h.data.some(n=>n.id===o.id)).map(o=>({...o,available:0,live:null}))]);
      setProblems(p.data.problems);
      setOutdated(p.data.outdated);
      setSaved(s.data);
      next=setTimeout(()=>bump(n=>n+1),5000);
    },()=>showToast('Could not load the HUD.','error'));
    return ()=>{stop();clearTimeout(next);};
  },[showToast,version]);
  const refresh=useCallback(()=>reload(n=>n+1),[]);
  const tested=saved?.some(s=>String(s.id)===sponsor)?sponsor:'0';
  const previewUrl=(id:number)=>'/preview/'+id+'/'+view+'?sponsor='+tested;
  /** The preview starts again when this changes. */
  const look=hud&&JSON.stringify([themed,hud.settings,hud.hidden,hud.config,hud.available,saved?.map(s=>[s.id,s.name,s.logo,s.color,s.group_name,s.seconds,s.placement,s.screens])]);
  // A list that was asked for before the save must not bring the old values back.
  const replace=(saved:Hud)=>{setHuds(list=>list.map(x=>x.id===saved.id?saved:x));bump(n=>n+1);};
  async function update(live=false){
    setSaving(true);
    try{
      await api.post('/huds/update',{live});
      showToast('Template updated','success');
      setOutdated([]);refresh();bump(n=>n+1);
    }catch(error){
      const text=liveQuestion(error);
      if(text)askUpdate(text);
      else showToast(apiError(error,'Could not update the template.'),'error');
    }
    finally{setSaving(false);}
  }
  async function display(target:Hud,element:string,hide:boolean,live=false){
    setSaving(true);
    try{
      replace((await api.put<Hud>('/huds/'+target.id+'/hidden',{element,hide,live})).data);
      showToast('HUD elements saved','success');
    }catch(error){
      const text=liveQuestion(error);
      if(text)ask({hud:target,element,text});
      else showToast(apiError(error,'Could not save the HUD elements.'),'error');
    }
    finally{setSaving(false);}
  }
  return <>
    <PageHeader title="HUD" note="Sample match with your sponsors, not on air">
      {huds.length>1&&<NativeSelect aria-label="HUD" className="w-44" value={hud.id} onChange={e=>choose(Number(e.target.value))}>
        {huds.map(h=><option key={h.id} value={h.id}>{hudName(h,huds)}{!h.available&&', folder missing'}</option>)}</NativeSelect>}
      <NativeSelect aria-label="Test sponsor" className="w-44"value={tested} onChange={e=>setSponsor(e.target.value)}>
        <option value="0">{saved&&!saved.length?'No sponsors set up':'All sponsors'}</option>
        {saved?.map(s=><option key={s.id} value={s.id}>{s.name} · {isMain(s)?'Main':'Partner'}</option>)}
      </NativeSelect>
      <NativeSelect aria-label="Preview scene" className="w-44" value={view} onChange={e=>setView(e.target.value)}>
        {/* The closed list shows only the option, so samples keep their full names. */}
        {groupedSamples().map(g=><optgroup key={g.name} label={'Samples: '+g.name}>{g.items.map(([k,name])=><option key={k} value={k}>{name}</option>)}</optgroup>)}
        {sceneGroups.map(g=><optgroup key={g.name} label={g.name}>{g.scenes.map(k=><option key={k} value={k==='game'?'normal':k}>{scenes[k]}</option>)}</optgroup>)}
      </NativeSelect>
    </PageHeader>
    {problems.length>0&&<div role="alert" ><strong className="text-warning">Problems with HUD templates</strong>
      <ul className="mt-1">{problems.map(p=><li key={p.folder+p.error}><code>huds/{p.folder}</code>: {p.error}</li>)}</ul></div>}
    {outdated.length>0&&<div role="status" className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <p>There is a newer version of {outdated.map((o,i)=><span key={o.name}>{i>0&&' and '}<code>huds/{o.name}</code></span>)}, the template to copy. Your own HUDs stay as they are.</p>
      <Button variant="outline" disabled={saving} onClick={()=>update()}>Update template</Button></div>}
    {/* With enough room the settings stand beside the preview, which stays in view while they scroll. */}
    <div className="@container flex flex-1 flex-col">
    <div className="grid flex-1 content-start gap-6 @4xl:grid-cols-[minmax(0,1fr)_minmax(360px,420px)] @4xl:content-stretch">
    {hud&&<section aria-label={hud.name} className="mx-auto flex w-full max-w-[calc(45dvh*16/9)] flex-col gap-2 self-start @4xl:sticky @4xl:top-5 @4xl:max-w-[calc((100dvh-240px)*16/9)]">
      <iframe allowFullScreen key={hud.id+'-'+look} title={hud.name} tabIndex={view==='simulation'?undefined:-1} className={(view==='simulation'?'':'pointer-events-none ')+'aspect-video w-full rounded-lg border-0 bg-[#2b3038] [color-scheme:light]'} src={previewUrl(hud.id)}/>
      <div className="flex items-center justify-between gap-3"><span><strong>{hudName(hud,huds)}</strong> <span className="text-muted-foreground">version {hud.version||manifests['../../huds/'+hud.component+'/hud.json']?.version||'1.0.0'}{hud.author&&' by '+hud.author}</span>
        {!hud.available&&<span className="ml-2 text-warning">Folder missing. Its events show Pivotal One, and nothing can be saved here.</span>}</span>
        <Button asChild variant="outline"><Link target="_blank" to={previewUrl(hud.id)}>Open full size</Link></Button></div>
      <p className="text-[13px] leading-[17px] text-muted-foreground">The scene list only changes this preview. When scenes appear on their own is set in the <Link className="underline" to="/director/console">Director</Link> under Setup, Automation rules, or for a whole <Link className="underline" to="/admin/stations">station</Link>.</p>
    </section>}
    <Band aria-label="HUD settings" className="!py-0 -mb-6 [--section-label:100%] [&>*+*]:border-t @4xl:col-start-2 @4xl:!ml-0 @4xl:!border-b-0 @4xl:border-l">
    {hud?.live&&<p className="py-3 text-warning">On in a live match: {hud.live}. What you save shows there at once.</p>}
    {/* All stay mounted, so switching the HUD keeps unsaved settings. */}
    {huds.map(h=><div key={h.id} hidden={h.id!==hud?.id} className="[&>*+*]:border-t">
      <HudColors hud={h} onSaved={replace}/><HudLogos hud={h} onSaved={replace}/></div>)}
    {hud&&<FormSection title="Elements" hint="Saved at once. Applies to every event with this HUD. For a single match, use Layers in the Director.">
      <div className="grid w-full grid-cols-[repeat(auto-fill,minmax(165px,1fr))] gap-x-8 gap-y-4">
        {layerGroups(hud.component).map(g=><fieldset key={g.name} className="min-w-0">
          <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{g.name}</legend>
          {g.layers.map(([key,name])=><label key={key} className="flex min-h-8 w-fit cursor-pointer items-center gap-2.5">
            <Switch checked={!hud.hidden.includes(key)} disabled={saving||!hud.available} onCheckedChange={on=>display(hud,key,!on)}/>{name}</label>)}
        </fieldset>)}
      </div>
    </FormSection>}
    {huds.map(h=>h.panel.length>0&&<div key={h.id} hidden={h.id!==hud?.id}>
      <HudSettings hud={h} onSaved={replace}/></div>)}
    <RadarTheme live={[...new Set(huds.flatMap(h=>h.live?.split(', ')??[]))].join(', ')||undefined} onSaved={refresh}/>
    </Band>
    </div>
    </div>
    <ConfirmDialog open={!!replacing} onOpenChange={on=>{if(!on)askUpdate(undefined);}} title="Replace the template?" action="Replace template" onConfirm={()=>update(true)}>{replacing}</ConfirmDialog>
    <ConfirmDialog open={!!asked} onOpenChange={on=>{if(!on)ask(undefined);}} title="Hide it in a live match?" action="Hide it anyway" onConfirm={()=>asked&&display(asked.hud,asked.element,true,true)}>{asked?.text}</ConfirmDialog>
  </>;
}
