import crypto from 'crypto';
import { isIP } from 'net';

/**
 * Keeps other websites away from the API. Any page open in the streamer's browser can send requests
 * to http://localhost:3000, and `/api/settings` holds OAuth tokens. The dashboard itself is opened on
 * this PC or from the local network (QR code), so its requests always have a local host name and
 * come from the page's own origin.
 */

interface GuardedHeaders {
    host?: string;
    origin?: string;
    'sec-fetch-site'?: string | string[];
}

/** Endings a home router or Tailscale adds to a computer's name. Nobody can register these for another machine. */
const LOCAL_SUFFIX = /^(local|lan|home|internal|home\.arpa|[a-z0-9-]+\.ts\.net)$/;

function parseHost(host: string | undefined): URL | null {
    if (!host) return null;
    try {
        return new URL(`http://${host}`);
    } catch {
        return null;
    }
}

/**
 * True for an IP address, `localhost` or this PC's name. A public domain name that someone points at
 * 127.0.0.1 (DNS rebinding) would make their page share the dashboard's origin, so it is refused.
 */
export function isLocalHost(host: string | undefined, computerName: string): boolean {
    const name = parseHost(host)?.hostname.replace(/^\[|\]$/g, '');
    if (!name) return false;
    if (name === 'localhost' || isIP(name) !== 0) return true;
    const computer = computerName.toLowerCase();
    return name === computer || (name.startsWith(`${computer}.`) && LOCAL_SUFFIX.test(name.slice(computer.length + 1)));
}

function isSameOrigin({ origin, host }: GuardedHeaders): boolean {
    try {
        const url = new URL(origin ?? '');
        return /^https?:$/.test(url.protocol) && url.host === parseHost(host)?.host;
    } catch {
        return false; // absent, or "null" from a sandboxed page
    }
}

/**
 * True when a browser says that another website sent the request. A browser adds `Origin` to every
 * request that can change something, and to every cross-origin read a page can see. Requests with neither
 * header are fine: the installer sends none, and browsers leave `Sec-Fetch-Site` out on plain-http
 * network addresses, which is what a phone uses.
 */
export function isFromAnotherSite(headers: GuardedHeaders): boolean {
    if (headers.origin !== undefined) return !isSameOrigin(headers);
    const site = headers['sec-fetch-site'];
    return site === 'cross-site' || site === 'same-site';
}

/** Stricter, for the riskiest routes: the request must prove that it comes from the dashboard's page. */
export const isDashboardRequest = (headers: GuardedHeaders, computerName: string): boolean =>
    isLocalHost(headers.host, computerName) && isSameOrigin(headers);

/**
 * Sent to Twitch and Google at sign-in and required back by the callbacks. Without it, another page
 * could send the browser to a callback with its own code and connect the app to its own account.
 */
export const OAUTH_STATE = crypto.randomBytes(24).toString('hex');
