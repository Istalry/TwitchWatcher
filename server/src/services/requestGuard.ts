import { isIP } from 'net';

/**
 * True when the request comes from the dashboard's own page. The API answers any origin (CORS is
 * open), so a route that must not be triggered by another website checks this first:
 *  - browsers always send `Origin` on a POST, and a page cannot change it: it must be this server;
 *  - the host must be an address or this PC's name. A public domain name that someone points at
 *    127.0.0.1 (DNS rebinding) would otherwise look like the same origin.
 */
export function isDashboardRequest(headers: { origin?: string; host?: string }, computerName: string): boolean {
    const { origin, host } = headers;
    if (!origin || !host) return false;
    let url: URL;
    try {
        url = new URL(origin);
    } catch {
        return false;
    }
    if (url.protocol !== 'http:' || url.host !== host.toLowerCase()) return false;
    const name = url.hostname.replace(/^\[|\]$/g, '');
    return name === 'localhost' || isIP(name) !== 0 || name === computerName.toLowerCase();
}
