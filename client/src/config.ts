export const SERVER_URL = import.meta.env.VITE_SERVER_URL || window.location.origin;
/** Images are paths on the server or full links, for example to a CDN. */
export const imageUrl = (url: string) => /^https?:/i.test(url) ? url : SERVER_URL + url;
/** The desktop app, where the admin and the Director have a window each. */
export const inApp = navigator.userAgent.includes('Electron/');
/** Opens the settings window of the app. */
export const openAppSettings = () => (window as { desktopApp?: { settings: () => void } }).desktopApp?.settings();
/** Whether the server belongs to the desktop app, also for a browser on another PC. There is no project folder then. */
export const desktopServer = typeof document !== 'undefined' && !!document.querySelector('meta[name=desktop-app]');
/** Where something the user creates is found, for texts. */
export const dataPath = (name: string) => desktopServer ? name + ' in the data folder' : 'server/data/' + name;
export const WS_URL = import.meta.env.VITE_WS_URL || window.location.origin.replace(/^http/, 'ws') + '/feed';

export const GSI_URL = import.meta.env.VITE_SERVER_URL ||
  'http://127.0.0.1:' + (document.querySelector<HTMLMetaElement>('meta[name=server-port]')?.content ?? '3000');
