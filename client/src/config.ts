export const SERVER_URL = import.meta.env.VITE_SERVER_URL || window.location.origin;
/** Images are paths on the server or full links, for example to a CDN. */
export const imageUrl = (url: string) => /^https?:/i.test(url) ? url : SERVER_URL + url;
/** The desktop app, where the admin and the Director have a window each. */
export const inApp = navigator.userAgent.includes('Electron/');
/** `reachable` tells whether the Windows firewall lets other PCs in, if that is known. `path` is the page a source in OBS shows. */
export type PcCheck = { cs2: { runs: boolean; port: boolean }; obs: { ok: boolean; text?: string; overlays: { scene: string; path: string }[] }; reachable?: boolean };
/** What the app offers to its pages. */
export const desktopApp = typeof window === 'undefined' ? undefined : (window as { desktopApp?: {
  settings: () => void;
  /** Adds the overlay of a match, or `live`, to the OBS of this PC. Resolves to what was done or went wrong. */
  addToObs?: (id: string) => Promise<{ ok: boolean; text: string } | undefined>;
  /** Starts CS2 on this PC with this console port. */
  startCs2?: (port: number) => Promise<{ ok: boolean; text: string } | undefined>;
  /** What only the app can see on this PC. `port` is the console port of CS2. */
  checkPc?: (port: number) => Promise<PcCheck | undefined>;
  /** How to reach the OBS of this PC, or why that is not possible. */
  obsLogin?: () => Promise<{ port: number; password: string } | string | undefined>;
  /** Takes these keys, given as action and key, in place of the ones before. Resolves to the actions whose key was not free. */
  hotkeys: (keys: [string, string][]) => Promise<string[] | undefined>;
  onHotkey: (perform: (action: string) => void) => () => void;
} }).desktopApp;
/** The console port of CS2 that was last used in the Director. */
export const consolePort = () => Number(localStorage.getItem('director.netcon')) || 2020;
/** Opens the settings window of the app. */
export const openAppSettings = () => desktopApp?.settings();
/** Whether the server belongs to the desktop app, also for a browser on another PC. There is no project folder then. */
export const desktopServer = typeof document !== 'undefined' && !!document.querySelector('meta[name=desktop-app]');
/** Where something the user creates is found, for texts. */
export const dataPath = (name: string) => desktopServer ? name + ' in the data folder' : 'server/data/' + name;
export const WS_URL = import.meta.env.VITE_WS_URL || window.location.origin.replace(/^http/, 'ws') + '/feed';

export const GSI_URL = import.meta.env.VITE_SERVER_URL ||
  'http://127.0.0.1:' + (document.querySelector<HTMLMetaElement>('meta[name=server-port]')?.content ?? '3000');
