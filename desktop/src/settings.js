const $ = id => document.getElementById(id)
let current

async function show() {
  current = await window.settings.get()
  $('version').textContent = current.version
  $('update').textContent = current.update
  $('network').checked = current.network
  $('port').value = current.port
  $('access').hidden = !current.network
  $('addresses').textContent = current.addresses.join(', ') || 'This PC has no network connection.'
  $('copy-address').disabled = !current.addresses.length
}
async function copy(text) {
  await window.settings.copy(text)
  $('note').textContent = 'Copied'
}
$('copy-address').onclick = () => copy(current.addresses[0])
$('copy-key').onclick = () => copy(current.key)
$('folder').onclick = () => window.settings.folder()
$('station').onclick = () => window.settings.station()
$('update').onclick = () => window.settings.update()
window.settings.onUpdate(label => { $('update').textContent = label })
$('form').onsubmit = async event => {
  event.preventDefault()
  $('save').disabled = true
  $('note').textContent = 'Saving'
  const problem = await window.settings.save({ port: Number($('port').value), network: $('network').checked })
  await show()
  $('note').textContent = problem || 'Saved'
  $('save').disabled = false
}
show()
