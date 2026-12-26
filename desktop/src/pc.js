const $ = id => document.getElementById(id)
const say = (text, bad) => { $('note').textContent = text; $('note').className = bad ? 'bad' : '' }
function line(id, text, bad) {
  $(id).textContent = text
  $(id).className = bad ? 'bad' : ''
}

function show({ mode, paired, server, station, pc, version, update }) {
  $('choose').hidden = !!mode
  $('pair').hidden = mode !== 'station' || paired
  $('status').hidden = !paired
  $('foot').hidden = !mode
  $('version').textContent = version
  $('update').textContent = update
  if (!paired) return
  $('name').textContent = station.name
  line('server', station.online ? 'Connected' : station.unknown ? 'Does not know this station. Choose Disconnect and pair it again if that stays.' : `No answer from ${server.replace('http://', '')}`, !station.online)
  line('match', station.online ? station.match || 'None chosen on the main PC' : 'Unknown')
  const fresh = station.age !== null && station.age <= 6000
  line('data', !station.online ? 'Unknown' : fresh ? 'Arrives on the main PC' : 'None', station.online && station.live && !fresh)
  line('cs2', pc.problem ?? (pc.restart ? 'Restart CS2, it has a new config' : pc.cs2 ? 'Runs' : 'Closed'), pc.problem || pc.restart)
  line('obs', pc.obs ? 'Runs' : 'Closed')
}

$('main').onclick = () => window.pc.choose('main')
$('station').onclick = () => window.pc.choose('station')
$('switch').onclick = () => window.pc.choose('main')
$('unpair').onclick = () => window.pc.unpair()
for (const [id, wait, work] of [['add-obs', 'Asking OBS', window.pc.addToObs], ['start-cs2', 'Asking Steam', window.pc.startCs2]]) $(id).onclick = async () => {
  $(id).disabled = true
  say(wait)
  const { ok, text } = await work() ?? {}
  say(text ?? '', !ok)
  $(id).disabled = false
}
$('update').onclick = () => window.pc.update()
for (const what of ['overlay', 'dock']) $('copy-' + what).onclick = async () => { await window.pc.copy(what); say('Copied') }
$('form').onsubmit = async event => {
  event.preventDefault()
  $('connect').disabled = true
  say('Connecting')
  const problem = await window.pc.pair($('address').value, $('code').value)
  say(problem, true)
  $('connect').disabled = false
  if (!problem) $('code').value = ''
}
window.pc.onChange(show)
window.pc.get().then(show)
