import { useState, useEffect, useRef, useCallback } from 'react';
import type { CS2GameState, CS2Player } from '../types/gamestate';
import { creditKills, killWeapon, observe, throughSmoke, type Trace } from './killWeapon.ts';

export interface Kill {
  id: string;
  killerName: string;
  killerTeam: 'CT' | 'T';
  victimName: string;
  victimTeam: 'CT' | 'T';
  /** Best guess, see killWeapon. Empty when nothing fits. */
  weapon: string;
  headshot: boolean;
  /** The killer was flashed when the kill happened. */
  blind?: boolean;
  /** The killer or the victim stood in smoke. */
  smoke?: boolean;
  timestamp: number;
  assistName?: string;
  assistTeam?: 'CT' | 'T';
}

interface PlayerSnapshot {
  health: number;
  kills: number;
  assists: number;
  round_kills: number;
  round_killhs: number;
  deaths: number;
  name: string;
  team: 'CT' | 'T';
}

/** Names the round the feed belongs to. The feed is cleared when it changes.
    CS2 can raise the round number while a round is over, so that round goes on until the next one starts. */
export function feedRound(current: string, { map, round }: Pick<CS2GameState, 'map' | 'round'>) {
  const over = round?.phase === 'over' || map!.phase === 'gameover';
  if (over) return current.startsWith(map!.name + '/') ? current : map!.name + '/over';
  return map!.name + '/' + map!.round;
}

export function useKillFeed() {
  const [kills, setKills] = useState<Kill[]>([]);
  const previousSnapshots = useRef<Record<string, PlayerSnapshot>>({});
  const currentRound = useRef('');
  const lastPhase = useRef<string | undefined>(undefined);
  const previousPlayers = useRef<Record<string, CS2Player>>({});
  const traces = useRef<Record<string, Trace>>({});

  const ingest = useCallback((gameState: CS2GameState | null) => {
    if (!gameState) {
      currentRound.current = '';
      previousSnapshots.current = {};
      previousPlayers.current = {};
      traces.current = {};
      setKills([]);
      return;
    }
    if (!gameState?.allplayers || !gameState?.map) return;

    const allPlayers = gameState.allplayers;
    if (Object.values(allPlayers).some(p=>!p.state || !p.match_stats)) return;
    const newRound = feedRound(currentRound.current, gameState);
    const now = Date.now();

    // Reset on new round, also when the same one is played again from a backup
    const again = gameState.round?.phase === 'freezetime' && lastPhase.current === 'live';
    lastPhase.current = gameState.round?.phase;
    if (newRound !== currentRound.current || again) {
      currentRound.current = newRound;
      setKills([]);

      // Snapshot all players for the new round
      const snapshots: Record<string, PlayerSnapshot> = {};
      Object.entries(allPlayers).forEach(([steamId, player]) => {
        snapshots[steamId] = {
          health: player.state.health,
          kills: player.match_stats.kills,
          assists: player.match_stats.assists,
          round_kills: player.state.round_kills,
          round_killhs: player.state.round_killhs,
          deaths: player.match_stats.deaths,
          name: player.name,
          team: player.team,
        };
      });
      previousSnapshots.current = snapshots;
      previousPlayers.current = allPlayers;
      traces.current = {};
      return;
    }

    // Shots and throws since the last update, which the weapon guess below reads.
    for (const [steamId, player] of Object.entries(allPlayers))
      traces.current[steamId] = observe(traces.current[steamId], previousPlayers.current[steamId], player, now);

    // Find players who JUST died (health went from >0 to 0)
    const newlyDead: Array<{ steamId: string; name: string; team: 'CT' | 'T' }> = [];
    Object.entries(allPlayers).forEach(([steamId, player]) => {
      const prev = previousSnapshots.current[steamId];
      if (prev && prev.health > 0 && player.state.health === 0) {
        newlyDead.push({ steamId, name: player.name, team: player.team });
      }
    });

    // Find players who just got a new kill (round_kills increased)
    const newKillers: Array<{
      steamId: string;
      name: string;
      team: 'CT' | 'T';
      killsGained: number;
      headshotsGained: number;
    }> = [];

    Object.entries(allPlayers).forEach(([steamId, player]) => {
      const prev = previousSnapshots.current[steamId];
      if (!prev) return;

      const killsGained = player.state.round_kills - prev.round_kills;
      if (killsGained > 0) {
        const headshotsGained = player.state.round_killhs - prev.round_killhs;
        newKillers.push({
          steamId,
          name: player.name,
          team: player.team,
          killsGained,
          headshotsGained,
        });
      }
    });

    // Find players who just got a new assist (match_stats.assists increased)
    const newAssisters: Array<{ steamId: string; name: string; team: 'CT' | 'T' }> = [];
    Object.entries(allPlayers).forEach(([steamId, player]) => {
      const prev = previousSnapshots.current[steamId];
      if (!prev) return;
      if (player.match_stats.assists > prev.assists) {
        newAssisters.push({ steamId, name: player.name, team: player.team });
      }
    });

    const pairs = creditKills(newKillers, newlyDead);
    if (pairs.length > 0) {
      const newKillEntries: Kill[] = pairs.map(({ killer, victim }) => {
        // With several kills at once nobody can tell which of them was the headshot or had the assist.
        const isHeadshot = killer.headshotsGained === killer.killsGained;
        const assister = pairs.length === 1 && newAssisters.length === 1 &&
          newAssisters.find(a => a.team === killer.team && a.steamId !== killer.steamId);
        // GSI does not report kills, so the weapon is a guess from what the killer did just before.
        const burning = Math.max(allPlayers[victim.steamId].state.burning, previousPlayers.current[victim.steamId]?.state.burning ?? 0) > 0;
        const weapon = killWeapon(traces.current[killer.steamId], allPlayers[killer.steamId], { headshot: isHeadshot, burning }, now);
        return {
          id: `${now}-${killer.steamId}-${victim.steamId}`,
          killerName: killer.name,
          killerTeam: killer.team,
          victimName: victim.name,
          victimTeam: victim.team,
          weapon,
          headshot: isHeadshot,
          ...(allPlayers[killer.steamId]?.state.flashed > 0 && { blind: true }),
          // The victim as last seen alive: the value of a dead player belongs to their camera.
          ...(throughSmoke(weapon, allPlayers[killer.steamId], previousPlayers.current[victim.steamId]) && { smoke: true }),
          timestamp: now,
          ...(assister && { assistName: assister.name, assistTeam: assister.team }),
        };
      });

      if (newKillEntries.length > 0) {
        setKills(prev => [...prev, ...newKillEntries].slice(-5));
      }
    }

    // Update snapshots for next comparison
    const snapshots: Record<string, PlayerSnapshot> = {};
    Object.entries(allPlayers).forEach(([steamId, player]) => {
      snapshots[steamId] = {
        health: player.state.health,
        kills: player.match_stats.kills,
        assists: player.match_stats.assists,
        round_kills: player.state.round_kills,
        round_killhs: player.state.round_killhs,
        deaths: player.match_stats.deaths,
        name: player.name,
        team: player.team,
      };
    });
    previousSnapshots.current = snapshots;
    previousPlayers.current = allPlayers;
  }, []);

  // Remove expired kills one at a time so they exit individually
  // Only run interval when there are kills to expire
  useEffect(() => {
    if (kills.length === 0) return;

    const interval = setInterval(() => {
      const now = Date.now();
      setKills(prev => {
        const expiredIndex = prev.findIndex(kill => now - kill.timestamp >= 30000);
        if (expiredIndex !== -1) {
          return [...prev.slice(0, expiredIndex), ...prev.slice(expiredIndex + 1)];
        }
        return prev;
      });
    }, 500);

    return () => clearInterval(interval);
  }, [kills.length]);

  return {kills,ingest};
}
