// Never cache match data, controls or admin requests. A disconnected
// director must not look like a functioning broadcast console.
self.addEventListener('fetch', event => {
  if (event.request.mode !== 'navigate') return;
  event.respondWith(fetch(event.request).catch(()=>new Response(
    '<!doctype html><meta name="viewport" content="width=device-width"><title>Pivotal Director</title><body style="background:#101114;color:white;font:18px system-ui;padding:8%"><h1>Director offline</h1><p>Live controls unavailable. These rehearsal checks stay on this page and reset on reload.</p><h2>Before going live</h2><style>label{display:block;margin:20px 0}input{accent-color:#78e1cc}</style><label><input type="checkbox"> Confirm teams, sides, map order and rules</label><label><input type="checkbox"> Verify OBS capture and audio levels</label><label><input type="checkbox"> Check camera consent and fallback images</label><label><input type="checkbox"> Confirm sponsor order and break duration</label><label><input type="checkbox"> Rehearse replay and return to game</label><p>Reconnect and verify the live feed before taking a scene.</p><a style="color:#78e1cc" href="">Retry connection</a></body>',
    {headers:{'Content-Type':'text/html; charset=utf-8'}}
  )));
});
