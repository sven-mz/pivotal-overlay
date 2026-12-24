import { connectHud, weaponIcon } from './pivotal-hud.js';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

// The state arrives several times a second. Only touch what changed, so images and transitions do not restart.
function text(node, value) {
  if (node.textContent !== String(value)) node.textContent = value;
}
function image(node, url) {
  node.hidden = !url;
  if (url && node.getAttribute('src') !== url) node.src = url;
}
const clock = (seconds) => Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
const gunOf = (player) => {
  const all = Object.values(player.weapons || {});
  return all.find((w) => w.state === 'active' && w.type !== 'Knife') || all.find((w) => !['Pistol', 'Knife', 'Grenade', 'C4'].includes(w.type)) || all.find((w) => w.type === 'Pistol');
};

connectHud((state) => {
  const { scene, game, program, config } = state;
  document.body.style.setProperty('--panel', config.look.panel);
  document.body.style.setProperty('--corner', config.look.corners === 'round' ? '14px' : '0px');
  // Only the scenes named in hud.json cover the picture. For all others PivotalOverlay adds its own layout.
  $('#starting').hidden = scene !== 'starting';
  $('#game').hidden = scene === 'starting' || !game?.map;
  // The Director can switch single layers off.
  for (const node of $$('[data-layer]')) node.hidden = program.hidden.includes(node.dataset.layer);
  if (scene === 'starting') showStart(state);
  else if (game?.map) showGame(state);
  // In these scenes PivotalOverlay shows a strip in the same place.
  if (['round', 'ace', 'clutchWin', 'roundMvp'].includes(scene)) $('#watched').hidden = true;
});

function showGame({ game, teams, match, clutch, program, config }) {
  const boxes = $$('.team'), rosters = $$('.roster');
  teams.forEach((team, i) => {
    const box = boxes[i];
    box.style.setProperty('--side', team.color);
    image($('.logo', box), config.look.logos ? team.logo : '');
    $('.logo', box).style.filter = team.logoFilter;
    text($('.name', box), team.name);
    text($('.points', box), team.score);
    text($('.note', box), team.callout || (match.format !== 'BO1' && !program.hidden.includes('series') ? team.mapsWon + (team.mapsWon === 1 ? ' map won' : ' maps won') : ''));
    showRoster(rosters[i], team, game);
  });

  const left = Math.max(0, Math.ceil(Number(game.phase_countdowns?.phase_ends_in || 0)));
  text($('#clock b'), clock(left));
  text($('#clock small'), game.map.phase === 'live' ? 'Round ' + (game.map.round + (game.round?.phase === 'over' ? 0 : 1)) : game.map.phase.replace(/_.*/, ''));

  const planted = game.round?.bomb === 'planted';
  $('#bomb').hidden = !planted;
  if (planted) text($('#bomb'), game.bomb?.state === 'defusing' ? 'Defusing' : 'Bomb planted');
  $('#clutch').hidden = !clutch;
  if (clutch) text($('#clutch'), clutch.label);
  showWatched(game, teams, program);
}

function showRoster(root, team, game) {
  root.style.setProperty('--side', team.color);
  while (root.children.length < team.players.length) root.append($('#player').content.cloneNode(true));
  while (root.children.length > team.players.length) root.lastElementChild.remove();
  team.players.forEach((player, i) => {
    const row = root.children[i], gun = gunOf(player), { health, money } = player.state;
    row.classList.toggle('dead', health <= 0);
    row.classList.toggle('watched', player.steamid === game.player?.steamid);
    row.style.setProperty('--health', health + '%');
    text($('.key', row), player.observer_slot ?? '');
    text($('.name', row), player.name);
    image($('.gun', row), health > 0 && gun ? weaponIcon(gun.name) : '');
    text($('.kd', row), player.match_stats.kills + '/' + player.match_stats.deaths);
    text($('.money', row), '$' + money);
    text($('.health', row), health > 0 ? health : '');
  });
}

function showWatched(game, teams, program) {
  const root = $('#watched');
  const team = teams.find((t) => t.players.some((p) => p.steamid === game.player?.steamid));
  const player = team?.players.find((p) => p.steamid === game.player.steamid);
  if (!player || player.state.health <= 0) { root.hidden = true; return; }
  const gun = gunOf(player), camera = program.cameras ? player.profile?.camera : '';
  root.style.setProperty('--side', team.color);
  showFace(camera, player.profile?.picture || '');
  text($('.name', root), player.name);
  text($('.stats', root), player.match_stats.kills + ' kills, ' + player.match_stats.deaths + ' deaths, ' + player.state.armor + ' armor');
  image($('.gun', root), gun ? weaponIcon(gun.name) : '');
  text($('.ammo', root), gun?.ammo_clip !== undefined ? gun.ammo_clip + ', ' + (gun.ammo_reserve ?? 0) + ' mag' : '');
  text($('.health', root), player.state.health);
}

/** Shows the camera of a player, and the portrait when there is none or it does not work. */
function showFace(camera, picture) {
  const face = $('#face'), key = camera + '|' + picture;
  if (face.dataset.key === key) return;
  face.dataset.key = key;
  face.replaceChildren();
  face.hidden = !camera && !picture;
  if (face.hidden) return;
  const still = /\.m?jpe?g(?:[?#]|$)/i.test(camera);
  const node = document.createElement(!camera || still ? 'img' : 'video');
  if (node.tagName === 'VIDEO') Object.assign(node, { muted: true, autoplay: true, playsInline: true });
  node.src = camera || picture;
  node.onerror = () => {
    if (camera && picture && node.src !== picture) node.replaceWith(Object.assign(new Image(), { src: picture }));
    else node.remove();
  };
  face.append(node);
}

function showStart({ teams, match, program, config }) {
  image($('#event-logo'), config.event.logo);
  text($('#starting h1'), program.title || config.event.headline);
  text($('#starting h2'), teams.map((t) => t.name).join(' vs '));
  const end = program.seconds ? program.takenAt + program.seconds * 1000 : match.startsAt ? Date.parse(match.startsAt) : 0;
  const left = Math.ceil((end - Date.now()) / 1000);
  text($('#starting p'), left > 0 && left <= 3600 ? clock(left) : match.tournament);
}
