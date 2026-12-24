// Connects a HUD template to PivotalOverlay. Copy this file with the template and leave it as it is.
let assets = '';

/** Calls `render` with the full state whenever something changes, at least twice a second. Returns a function that stops it. */
export function connectHud(render) {
  function listen(event) {
    if (event.source !== window.parent || event.data?.type !== 'pivotal:state') return;
    assets = event.data.assets;
    render(event.data);
  }
  if (window.parent === window) {
    document.body.textContent = 'Open this HUD in PivotalOverlay under Broadcast, HUD. It gets its data there.';
    return () => {};
  }
  window.addEventListener('message', listen);
  window.parent.postMessage({ type: 'pivotal:ready', api: 1 }, '*');
  return () => window.removeEventListener('message', listen);
}

/** Icon of a weapon or grenade, from its name in the game data such as "weapon_ak47". */
export function weaponIcon(name) {
  return assets + '/images/equipment/' + name.replace('weapon_', '').replace(/^m4a4$/, 'm4a1') + '.svg';
}
