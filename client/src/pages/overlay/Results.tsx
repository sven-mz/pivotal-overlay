import { useLayoutEffect, useRef } from 'react';
import type { HudProps } from '@/huds/registry';
import LogoImage from '@/components/overlay/LogoImage';
import './results.css';

function Winner({ name }: { name: string }) {
  const title = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    const node = title.current;
    if (!node) return;
    function fit() {
      if (!node) return;
      node.style.fontSize = '';
      if (node.scrollWidth > node.clientWidth) {
        const size = parseFloat(getComputedStyle(node).fontSize);
        node.style.fontSize = Math.floor(size * node.clientWidth / node.scrollWidth) + 'px';
      }
    }
    fit();
    document.fonts.ready.then(fit);
  }, [name]);

  return <h1 ref={title}>{name} win</h1>;
}

export default function Results({ game, match, settings }: Pick<HudProps,'game'|'match'|'settings'>) {
  const { map, result, team1Side = 'CT' } = game;
  if (!map) return null;

  const teams = [match.team1_name, match.team2_name].map((name, i) => {
    const ct = (team1Side === 'CT') === (i === 0);
    const logo = i === 0 ? match.team1_logo_url : match.team2_logo_url;
    const players = Object.values(game.allplayers || {})
      .filter(p => p.match_stats && p.team === (ct ? 'CT' : 'T'))
      .sort((a,b) => b.match_stats.kills - a.match_stats.kills || a.match_stats.deaths - b.match_stats.deaths);
    return {
      name, players,
      score: ct ? map.team_ct.score : map.team_t.score,
      color: ct ? settings.ct_color : settings.t_color,
      badge: settings.show_team_logos !== 'false' && typeof logo === 'string' && logo
        ? <LogoImage url={logo} />
        : null,
    };
  });

  const showSeries = result && match.format !== 'BO1';
  const seriesFinal = showSeries && result.status === 'completed';
  const firstWon = seriesFinal ? result.wins1 > result.wins2 : teams[0].score > teams[1].score;
  const winner = teams[firstWon ? 0 : 1];
  const hasStats = teams.some(t => t.players.length > 0);

  return <main className="results">
    <header>{[match.tournament_name, match.format, map.name.replace(/^de_/, '')].filter(Boolean).join('   /   ')}</header>
    <div className="result-hero">
      <Winner name={winner.name} />
      <div className="result-accent" style={{ backgroundColor: winner.color }} />
      <div className="result-score">
        <div>{teams[0].badge}<span>{teams[0].name}</span></div>
        <strong>{teams[0].score} : {teams[1].score}</strong>
        <div><span>{teams[1].name}</span>{teams[1].badge}</div>
      </div>
    </div>
    {hasStats && <section>{teams.map(({name, badge, color, players}, i) =>
      <table key={i} aria-label={name}>
        <thead><tr style={{borderColor:color}}>
          <th><div>{badge}<span>{name}</span></div></th><th>K</th><th>A</th><th>D</th>
        </tr></thead>
        <tbody>{players.slice(0,5).map((p,index) =>
          <tr key={p.steamid || index}>
            <td>{p.name}</td><td>{p.match_stats.kills}</td><td>{p.match_stats.assists}</td><td>{p.match_stats.deaths}</td>
          </tr>
        )}</tbody>
      </table>
    )}</section>}
    <footer>{showSeries ? (seriesFinal ? 'Series final' : 'Series') + '   ' + result.wins1 + ' - ' + result.wins2 : 'Final score'}</footer>
  </main>;
}
