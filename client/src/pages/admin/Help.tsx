import { useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { PageHeader } from '@/components/admin/page';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { desktopServer, SERVER_URL } from '@/config';
import { cn } from '@/lib/utils';

interface Entry { title: string; text: ReactNode; more?: ReactNode }
interface Topic { id: string; title: string; /** Entries follow one another and are numbered. */ steps?: boolean; entries: Entry[] }

const Code = ({ children }: { children: ReactNode }) => <code className="rounded-sm bg-muted px-1.5 py-0.5 text-[13px] break-all">{children}</code>;
const To = ({ to, children }: { to: string; children: ReactNode }) => <Link className="font-semibold text-accent-foreground underline" to={to}>{children}</Link>;

const File = ({ name }: { name: string }) => <a className="font-semibold text-accent-foreground underline" href={SERVER_URL + '/api/gsi/hud/' + name} download={name}>{name}</a>;

const folders = (
  <details className="mt-1.5">
    <summary className="w-fit cursor-pointer font-semibold">Where is the config folder?</summary>
    <dl className="mt-2 grid gap-1.5">
      <div><dt className="text-muted-foreground">Windows</dt><dd><Code>C:\Program Files (x86)\Steam\steamapps\common\Counter-Strike Global Offensive\game\csgo\cfg\</Code></dd></div>
      <div><dt className="text-muted-foreground">Linux</dt><dd><Code>~/.steam/steam/steamapps/common/Counter-Strike Global Offensive/game/csgo/cfg/</Code></dd></div>
      <div><dt className="text-muted-foreground">macOS</dt><dd><Code>~/Library/Application Support/Steam/steamapps/common/Counter-Strike Global Offensive/game/csgo/cfg/</Code></dd></div>
    </dl>
  </details>
);

const topics: Topic[] = [
  { id: 'setup', title: 'Before the first match', entries: [
    { title: 'Teams', text: <>Create at least two <To to="/admin/teams">teams</To> with a name and a short name. Logos can be PNG, JPG, WebP or SVG, up to 5 MB. Instead of uploading a logo or player photo, you can enter a full https link. Linked images need a working internet connection during the show.</> },
    { title: 'Players', text: <>Create <To to="/admin/players">players</To> with their Steam ID. During a live match, open its Players page and add a whole side to a team at once. Larger lists can be imported as CSV, also for teams.</> },
    { title: 'Maps', text: <>The CS2 <To to="/admin/maps">maps</To> are already there. Only maps in the active pool can be chosen in a veto.</> },
    { title: 'Events', text: <>Optional. An <To to="/admin/tournaments">event</To> sets the rules and the HUD for its matches. If a match decides the event, tick that in the match, and the winner scene follows after it.</> },
  ] },
  { id: 'on-air', title: 'Getting a match on air', steps: true, entries: [
    { title: 'Create the match', text: <>Choose both teams, the format and the start. Fill in the map veto as it happens. For picks and the decider, set the side team 1 starts on, so teams switch sides correctly at half time.</> },
    { title: 'Install the CS2 config', text: <>Edit the match under <To to="/admin/matches">Matches</To> and choose Install config, then restart CS2. It replaces the config of the previous match, and asks first if a live match still needs that one. It also adds the two files that hide the HUD of CS2. If CS2 runs on another PC, use Download and the next step.</> },
    { title: 'On another PC only: copy the config', text: <>Put the file into the CS2 config folder of that PC and restart CS2. Every match has its own file with a private token. The name must stay <Code>gamestate_integration_pivotaloverlay.cfg</Code>.</>, more: folders },
    { title: 'Hide the HUD of CS2', text: <>Open the console in CS2 and enter <Code>exec hud_off</Code>. Only the crosshair stays, so the overlay is not doubled. <Code>exec hud_on</Code> brings everything back. Install config puts both files into CS2. For another PC, download <File name="hud_off.cfg" /> and <File name="hud_on.cfg" /> here, in the match or on the Stations page, and put them into the same config folder. They switch <Code>sv_cheats</Code> on, which works in demos, on GOTV and on your own server.</>, more: folders },
    { title: 'Add the overlay to OBS', text: <>{desktopServer && 'In the app, open the scene for the match in OBS and press Add to OBS on the match. If that is not possible, the app says what to change in OBS. By hand: '}Copy the OBS link and add it as a browser source with 1920 × 1080. Every match has its own link, so several can run at once. Leave the custom CSS as it is. The background is transparent.</> },
    { title: 'Check everything', text: <>Open <To to="/admin/check">Broadcast, Setup check</To> before the show. It goes through CS2, its config, OBS, the overlay, the game data and every paired station, and says what to do where something is missing.{desktopServer && ' Whether OBS and the console port of CS2 are ready is only shown in the app on the main PC.'}</> },
    { title: 'Start the game', text: <>The match goes live with the first game data, scores and sides update on their own, and it is completed when a team wins.</> },
  ] },
  { id: 'streams', title: 'Streams', entries: [
    { title: 'Planning a stream', text: <>A <To to="/admin/streams">stream</To> is one broadcast. Give it a name and a start, and add its matches in the order you show them. The dashboard then lists what is still missing for the next stream.</> },
    { title: 'When a stream starts and ends', text: <>It is on air with the first live match, or as soon as OBS starts streaming, from three hours before the planned start. It is over when OBS stops streaming after the last match. Without OBS connected in the Director, choose Mark as over on the dashboard. This never starts or stops OBS. A wrong status can be corrected under Edit stream.</> },
    { title: 'OBS is unknown on the dashboard', text: <>Only the Director can ask OBS. Connect it there in the OBS tab and keep the Director or its dock open on a match of the stream.</> },
  ] },
  { id: 'show', title: 'Running the show', entries: [
    { title: 'Auto, Assist and Manual', text: <>In Auto the overlay runs the show: lineups, veto, buy time, half time, results and the break before the next map. Assist only suggests scenes. Manual leaves the scenes to you.</> },
    { title: 'Showing a scene', text: <>Choose a scene in the <To to="/director/console">Director</To>, check the preview, then use Cut or Fade below it. In auto it stays until the next round starts, or for the time you set. Resume auto ends it at once. Hold this scene keeps what is on air.</> },
    { title: 'Planning the next scenes', text: <>Up next in the Director lists what auto shows next. Move scenes, set their seconds or remove them, and use Add to queue in the preview for more. A scene without seconds stays until the moment is over. Your order counts once, for the next buy time or break, then the standard order returns. A caption, player, round or sponsor chosen in the preview stays with the scene. To plan a timeout, the next break or the end of the map before it comes, choose it above the list. What you add then waits for it, on this map only. Changes for good belong in the automation rules.</> },
    { title: 'A queue in Manual', text: <>A scene that Auto has on air stays when you switch to Manual. There, Up next is your own list. Pick a scene, choose its caption, time, player, round or sponsor, and press Add to queue, at any time in the match. Next puts the first scene on air and moves the list up, also with its shortcut, F4 unless you changed it, once shortcuts are switched on under Setup. Nothing changes before you press it, and the list stays when a round or a map begins. Auto and Assist do not use this list, and Manual does not use theirs.</> },
    { title: 'Round cards and pauses', text: <>The HUD shows won rounds, clutches, aces and the round MVP itself, in every mode. Switch them off with Round moments under Layers in the Director. Timeouts, technical pauses, half time and the start of an overtime stand below the clock. Callouts adds which team called the timeout and how many rounds win an overtime. When a technical pause lasts longer than a minute, Auto takes turns with the scoreboard, the series and a sponsor until play goes on.</> },
    { title: 'Radar zoom on the bomb', text: <>While the bomb is planted, the radar goes closer to it, up to twice the size. Everyone alive stays in the picture, so it starts wide and gets closer with the retake. Switch it off with Radar zoom on the bomb under Layers in the Director.</> },
    { title: 'A player leaves the game', text: <>After 5 seconds the HUD says who disconnected and how many players each team has. In a pause the note stays until they are back, otherwise it goes after a minute. Switch it off with Callouts under Layers in the Director.</> },
    { title: 'The match starts late', text: <>Once the planned time has passed, Starting soon says Starting shortly for up to an hour. Pick the scene in the Director and set New start in minutes for a new countdown. To say more, type a caption.</> },
    { title: 'Alarm in the Director', text: <>When the game data, the overlay or OBS is lost during a live match, or the stream or recording stops, the Director plays a short sound and its window title flashes. The same goes for a stream that drops frames and for a wrong map. If you stopped the stream or recording yourself, choose As planned. Switch the sound off under All systems working. If OBS records the desktop sound of this PC, viewers would hear it too, so switch it off there. The dock in OBS never plays it. A browser only plays it after a click in the window.</> },
    { title: 'Scoreboard at half time', text: <>Half time and the breaks before and during overtime show the scoreboard above the game. It then takes turns with the best player, the series and a sponsor. Switch off what you do not want in the automation rules of the Director.</> },
    { title: 'Preview before the match', text: <>Until CS2 sends data, the preview in the Director fills the HUD and the result scenes with demo data and says so next to its name. Teams, players and the map are those of the match, scores and numbers are invented. The output never shows demo data.</> },
    ...(desktopServer ? [{ title: 'Shortcuts while CS2 is in front', text: <>In the Director of the app, choose Setup, Shortcuts, Use in every program. Click a key to change it, and add a key for every scene you need often. Such a key cuts to its scene at once, and releases it when you press it again. If a key does nothing in CS2, check that CS2 does not run as administrator.</> }] : []),
    { title: 'Automation rules', text: <>They decide which scenes appear on their own, and for how long. Set them for every match on a station on the <To to="/admin/stations">Stations</To> page, or for one match in the Director under Setup. The match comes before its station.</> },
    { title: 'Player card in the buy time', text: <>A player with at least six kills in the last three rounds is shown for six seconds before the economy. Change these limits in the Director under Setup, Player card in the buy time. They then count for this match only. Limits for every match on a station are on the Stations page. To stop it, switch Player card off in the automation rules of the Director. It then no longer appears in breaks either.</> },
    { title: 'Scoreboard for the crew', text: <>Choose Live view next to a live match under <To to="/admin/matches">Matches</To>. It shows health, money, weapons, K/D/A, ADR, KAST and every round. It never changes what is on air.</> },
    { title: 'Rounds and player numbers', text: <>Choose History next to a match under <To to="/admin/completed">Completed</To>. For a live match, open Live view and then History.</> },
    { title: 'Replay of a round', text: <>Every round of a live match is recorded for a replay on the radar. Open a round in the History of the match and choose Watch the replay to play it, change the speed or go to a kill. On air, Round replay comes in breaks after the kill map and shows the best round of the last half: an ace, a won clutch or many kills, otherwise the latest one. For another round, pick Round replay in the Director and choose it under Scene. To stop it in breaks, switch it off in the automation rules. Rounds from before this was added, and those the server did not see from the buy time on, have no replay.</> },
    { title: 'Where a player starts a round', text: <>Choose Positions next to a player under <To to="/admin/players">Players</To>. The map shows where they stood 5, 10 and 15 seconds after the buy time, over all matches recorded since this was added. The list next to it names the zones they were in most often. Rename or move the zones when you edit a map under <To to="/admin/maps">Maps</To>. It needs the same game data as the radar.</> },
    { title: 'Usual position on the HUD', text: <>In the buy time and the first 20 seconds, Pivotal One says above the watched player where they usually start on this side, and if they went somewhere else this time. It needs at least ten recorded rounds on the map and side, half of them in one zone. Switch it off with Usual position under Layers in the Director.</> },
  ] },
  { id: 'several', title: 'Several matches', entries: [
    { title: 'Switching between live matches', text: <>The running order of the stream on the dashboard has a Live view for every live match. In the Director, the arrows next to the score switch the match you control.</> },
    { title: 'Several matches at once, one after the other', text: <>Create a <To to="/admin/stations">station</To> for every production PC. Add its OBS link and its CS2 config once and restart CS2. From then on you only choose the match on that station. Its dock link opens a Director in OBS that follows the station, and Switch OBS for this station stays on when the match changes. Tick Reconnect after a restart when connecting, and the dock comes back on its own after OBS was closed. Game data of the previous match is ignored until a new map starts. If you choose a match while it is already being played, press Use the running game.</> },
    { title: 'Stations on other PCs', text: <>Enter the network address of the server PC under <To to="/admin/stations">Stations</To> before you copy links and download configs. {desktopServer ? 'Turn on Let other PCs connect once, in the app under Settings, at the bottom of the menu. The address and the admin key for the other PCs are there too.' : <>The server must also be opened to the network once, with an admin key and a firewall rule. The steps are in <Code>README.md</Code> under Stations.</>} Only do this in a private network.</> },
    { title: 'The app on a station PC', text: <>Install the Windows app there too and choose Station at the first start. Under <To to="/admin/stations">Stations</To>, press Pair station PC, then choose this PC in the app there and enter the code. If the app does not list it, check that Let other PCs connect is on and that both PCs are in the same network, or enter the address by hand. It then keeps the CS2 config up to date, sets fixed observer keys and tells you here whether CS2 and OBS run. Press Add to OBS there once, with the scene for the match open in OBS. The overlay also works while the app is closed.</> },
    { title: 'One OBS link for a whole day', text: <>If you only ever show one match at a time, copy One OBS link for all matches below the match list. It shows the match that sends game data and moves on to the next planned match five minutes after the end. A scene taken by hand keeps the finished match on air. Do not use it when matches run in parallel.</> },
  ] },
  { id: 'players', title: 'Players in the game', entries: [
    { title: 'Unknown players', text: <>Select the live match and open Players. Add a whole side to a team, or one player at a time.</> },
    { title: 'Coaches on the server', text: <>Select the live match, open Players and use Make coach. They disappear from the HUD and no longer stop clutch graphics.</> },
    { title: 'Players change their observer key', text: <>{desktopServer ? <>CS2 needs its console port for that. Press Start CS2 in the app, on the main PC or on a paired station PC. Without the app, start it with <Code>-netconport 2020</Code>.</> : <>Start CS2 with <Code>-netconport 2020</Code>, on the server PC or on a station PC that is paired with the app.</>} Then use Fixed observer keys under Setup in the Director. Release them after the match, because CS2 can remember changed keys.</> },
    { title: 'Player cameras', text: <>Add a camera address to a <To to="/admin/players">player</To>, then adjust the picture under <To to="/admin/cameras">Cameras</To>. VDO.Ninja view links, browser video and MJPEG work. The HUD shows the camera of the player being watched. Only use feeds you have permission for.</> },
  ] },
  { id: 'design', title: 'HUD and sponsors', entries: [
    { title: 'Colors for CT and T', text: <>Choose them under <To to="/admin/huds">Broadcast, HUD</To>. Each HUD has its own, and they apply to every event with this HUD.</> },
    { title: 'Logos in one color', text: <>Under <To to="/admin/huds">Broadcast, HUD</To>, show all team or sponsor logos in white or a color of your choice, and sponsors also in black on a light plate. It needs logos with a transparent background. In their original colors, sponsors stand on the brand color set under <To to="/admin/sponsors">Sponsors</To>.</> },
    { title: 'Hiding parts of the HUD', text: <>Switch the kill feed, player money, bomb timer, the damage numbers at the crosshair and other elements off under <To to="/admin/huds">Broadcast, HUD</To>. That counts for every event with this HUD. For a single match, use Layers in the Director. To show one for a few seconds, pick it there under In-game, then use Show in the preview.</> },
    { title: 'Several sponsors', text: <>Choose their role, place and scenes under <To to="/admin/sponsors">Sponsors</To>. Pivotal One shows one at a time above the kill feed, the main sponsor between every partner. It also has places under the radar and on the player card. Full-screen scenes show two at a time: the main sponsor stays and the partners take turns. The Sponsor scene shows up to six together. Give a dark logo a light brand color.</> },
    { title: 'Adding your own HUD', text: <>{desktopServer && 'In the app, choose Settings, Open data folder. '}Copy the folder <Code>huds/starter</Code>, give the copy a new name and change the design. After a reload it appears under <To to="/admin/huds">Broadcast, HUD</To>. Nothing has to be built or restarted. The guide is in <Code>huds/README.md</Code>.</> },
    { title: 'A newer HUD template', text: <>When a new version brings a newer <Code>huds/starter</Code> or guide, <To to="/admin/huds">Broadcast, HUD</To> offers Update template. It asks first if you have changed them, and keeps the old version in the folder <Code>backups</Code>. Your own HUDs are never changed. To bring one up to date, copy <Code>pivotal-hud.js</Code> from the new <Code>starter</Code> into its folder.</> },
    { title: 'Using your own HUD', text: <>Choose it in the <To to="/admin/tournaments">event</To>. Matches without an event use Pivotal One.</> },
  ] },
  { id: 'problems', title: 'If something is wrong', entries: [
    { title: 'No game data arrives', text: <>Check that the config file is in the right folder and belongs to this match, or to the station the match is on. <To to="/admin/check">Setup check</To> tells both for the server PC. Then restart CS2. After a change of match, a station waits until a new map starts.</> },
    { title: 'Game data stops during a match', text: <>The HUD disappears after 6 seconds, so it never shows old numbers. After 15 seconds Auto covers the picture with Technical issues, also when the server was restarted during a map, and returns to the game once data has been back for 3 seconds. If the game picture is fine, hold Game HUD in the Director to show it. To never cover it, switch Technical issues off in the automation rules. You can also take the scene by hand at any time.</> },
    { title: 'Nothing appears in OBS', text: <>The HUD stays hidden until game data arrives, and the overlay shows no error messages. In Auto, an upcoming match shows Starting soon until then. Open the <To to="/director/console">Director</To> to see what is missing.</> },
    { title: 'The Director or the match list says Disconnected', text: <>{desktopServer ? 'The app on the server PC must run. Open it again if its icon is missing in the taskbar corner. If another program uses its port, choose a different one in the Settings of the app, which its icon there opens too.' : 'The server must run. Check that no other program uses port 3000.'}</> },
    { title: 'Team names are swapped after half time', text: <>Check the side of team 1 in the map veto. You can still change it while the map is live, then its scores and rounds change sides too.</> },
    { title: 'No maps in the veto', text: <>Activate maps under <To to="/admin/maps">Tournaments, Maps</To>.</> },
    { title: 'A round is restored from a backup', text: <>When CS2 loads an earlier round, the score follows on its own after about 3 seconds. The rounds after it leave the history, the player numbers and the replays, and are recorded again when they are played. </> },
    { title: 'A round is played again after the end of a map', text: <>Load the round in CS2, then choose Reopen map in the Director, in the line at the top or under Setup, Score recovery. The result is removed, the match is live again and the score follows CS2. Not possible once a later map has begun.</> },
    { title: 'CS2 plays another map than the veto', text: <>The HUD stays away until the veto fits. The Director says which map is loaded. Load the right one, or choose Use this map there: two maps in the wrong order change places, any other map replaces the next one. Then check the starting side in the veto.</> },
    { title: 'Go back to a backup', text: <>The server saves a copy of its database at the start, after every map and before every score recovery, and keeps the last 20. Open <To to="/admin/backups">Broadcast, Backups</To> and choose Restore next to the time you want. What is there now is saved first, so you can go back again. The server restarts, which takes the overlay off the stream for a few seconds. If the backup does not work, everything stays as it was. Uploaded images, HUD folders and recordings are not part of a backup and stay as they are. After going back, open <To to="/admin/check">Setup check</To>: CS2 may need its config again.</> },
    { title: 'Save everything or move to another PC', text: <>Under <To to="/admin/backups">Broadcast, Backups</To>, Export data saves the database, uploaded images and HUD folders as one file, with the recordings if you want. Keep a copy on another disk. On the other PC, choose Import data there. It shows what is in the file before anything changes, and saves the current data as a backup. Then install the CS2 config again. Keep the file private, because it holds the tokens of the CS2 configs and stations. The admin key{desktopServer ? ', the port and the file ' : ' and the file '}<Code>.env</Code> are not in it.</> },
    { title: 'The score is wrong', text: <>For a map that is still played, open the Director, choose Setup, then Score recovery. For a finished map, open the match under <To to="/admin/matches">Matches</To> and correct it under Map results.</> },
    { title: 'A map was forfeited or played without the overlay', text: <>Open the match under <To to="/admin/matches">Matches</To> and set the winner under Map results. The maps won and the match status follow. The map has to be in the saved veto. For a one map advantage, use a map that is not played.</> },
  ] },
];

/** The words of an answer, without its links and formatting. */
function plain(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(plain).join('');
  if (node && typeof node === 'object' && 'props' in node) return plain((node.props as { children?: ReactNode }).children);
  return '';
}
const index = new Map(topics.flatMap((t) => t.entries.map((e) => [e, [t.title, e.title, plain(e.text), plain(e.more)].join(' ').toLowerCase()] as const)));

function Section({ topic, entries }: { topic: Topic; entries: Entry[] }) {
  return (
    <section aria-label={topic.title}>
      <h2 className="mb-3 text-lg font-semibold">{topic.title}</h2>
      <div className="grid gap-4 leading-[22px]">
        {entries.map((e) => (
          <div key={e.title}>
            <h3 className="font-semibold">{topic.steps && topic.entries.indexOf(e) + 1 + '. '}{e.title}</h3>
            <p className="text-muted-foreground">{e.text}</p>
            {e.more}
          </div>
        ))}
      </div>
    </section>
  );
}

export default function Help() {
  const [params] = useSearchParams();
  const [query, setQuery] = useState('');
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const topic = topics.find((t) => t.id === params.get('topic')) ?? topics[0];
  const found = topics.map((t) => ({ topic: t, entries: t.entries.filter((e) => words.every((w) => index.get(e)!.includes(w))) })).filter((f) => f.entries.length);
  const searching = words.length > 0;
  return (
    <>
      <PageHeader title="Help">
        <Input type="search" aria-label="Search help" placeholder="Search help" className="w-64" value={query}
          onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setQuery(''); }} />
      </PageHeader>
      <div className="flex flex-col gap-x-8 gap-y-5 md:flex-row md:items-start">
        <nav aria-label="Help topics" className="flex flex-wrap gap-0.5 md:w-[210px] md:shrink-0 md:flex-col">
          {topics.map((t) => {
            const on = !searching && t === topic;
            return (
              <Link key={t.id} to={'?topic=' + t.id} aria-current={on ? 'page' : undefined} onClick={() => setQuery('')}
                className={cn('rounded-md px-2.5 py-1.5 font-semibold', on ? 'bg-secondary' : 'text-muted-foreground hover:bg-muted hover:text-foreground')}>{t.title}</Link>
            );
          })}
        </nav>
        <div className="grid max-w-[75ch] min-w-0 flex-1 gap-7">
          {!searching ? <Section key={topic.id} topic={topic} entries={topic.entries} />
            : found.length ? found.map((f) => <Section key={f.topic.id} {...f} />)
            : <div className="grid justify-items-start gap-2.5"><p role="status">Nothing found for “{query.trim()}”.</p><Button variant="outline" size="sm" onClick={() => setQuery('')}>Clear search</Button></div>}
        </div>
      </div>
    </>
  );
}
