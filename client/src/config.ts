export const SERVER_URL = import.meta.env.VITE_SERVER_URL || window.location.origin;
/** Images are paths on the server or full links, for example to a CDN. */
export const imageUrl = (url: string) => /^https?:/i.test(url) ? url : SERVER_URL + url;
/** The desktop app, where the admin and the Director have a window each. */
export const inApp = navigator.userAgent.includes('Electron/');
export const WS_URL = import.meta.env.VITE_WS_URL || window.location.origin.replace(/^http/, 'ws') + '/feed';

export const GSI_URL = import.meta.env.VITE_SERVER_URL ||
  'http://127.0.0.1:' + (document.querySelector<HTMLMetaElement>('meta[name=server-port]')?.content ?? '3000');
