import type { ReactNode } from 'react';
import type { CS2GameState } from '@/types/gamestate';
import type { Kill } from '@/hooks/useKillFeed';

export interface HudProps {
  game: CS2GameState;
  match: { team1_name:string; team2_name:string; tournament_name?:string; format:string; [key:string]:unknown };
  settings: Record<string,string>;
  kills: Kill[];
  players: readonly Record<string,unknown>[];
  maps: readonly Record<string,unknown>[];
  children: ReactNode;
}

