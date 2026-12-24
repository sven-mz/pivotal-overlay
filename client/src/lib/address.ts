/** Whether a browser on this address runs on the server PC itself. */
export const isLocal = (name: string) => /^(localhost$|127\.|\[)/.test(name);
/** Installing always writes to the PC of the server, which is not the one of the reader on another address. */
export const serverPC = typeof location === 'undefined' || isLocal(location.hostname) ? 'this PC' : 'the server PC';

/** Whether this is a plain name or IP address that a link keeps as it is. "300.1.1.1" is none, and "192.168.1" would become another one. */
export function isAddress(text: string) {
  if (!/^\w[\w-]*(\.\w[\w-]*)*$/.test(text)) return false;
  try { return new URL('http://' + text).hostname === text.toLowerCase(); } catch { return false; }
}
/** The same address on another host, so links and configs also work on other PCs. */
export function onHost(host: string, address: string) {
  const url = new URL(address);
  url.hostname = host;
  return url.origin;
}
