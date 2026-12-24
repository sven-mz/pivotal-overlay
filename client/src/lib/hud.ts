import type {Hud} from '@/huds/state';
import api from '@/services/api';

/** Templates can share a name. Then the folder tells them apart. */
export const hudName=(hud:{name:string;component?:string},all:{name:string}[])=>all.filter(h=>h.name===hud.name).length>1&&hud.component?hud.name+' (huds/'+hud.component+')':hud.name;
/** The HUD as it is saved now, so a form only replaces what its operator changed. */
export const latestHud=async(hud:Hud)=>(await api.get<Hud[]>('/huds')).data.find(h=>h.id===hud.id)??hud;
