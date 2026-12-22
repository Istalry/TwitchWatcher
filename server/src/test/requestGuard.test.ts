import { describe, expect, it } from 'vitest';
import { isDashboardRequest, isFromAnotherSite, isLocalHost } from '../services/requestGuard';

const PC = 'STREAM-PC';
/** Everything the dashboard is opened with: on this PC, by QR code, by computer name, through the Vite dev server. */
const DASHBOARDS = [
    'localhost:3000', '127.0.0.1:3000', '[::1]:3000', '192.168.1.20:3000', '10.0.0.4:3000', '100.101.102.103:3000',
    'stream-pc:3000', 'STREAM-PC:3000', 'stream-pc.local:3000', 'stream-pc.lan:3000', 'stream-pc.tail1234.ts.net:3000',
    'localhost:5173', '192.168.1.20:5173',
];

describe('the dashboard', () => {
    it.each(DASHBOARDS)('reads and writes from %s', host => {
        const origin = `http://${host.toLowerCase()}`;
        expect(isLocalHost(host, PC)).toBe(true);
        expect(isFromAnotherSite({ host })).toBe(false); // a read, as a phone sends it: no Origin, no Sec-Fetch-Site
        expect(isFromAnotherSite({ host, 'sec-fetch-site': 'same-origin' })).toBe(false);
        expect(isFromAnotherSite({ host, origin })).toBe(false);
        expect(isDashboardRequest({ host, origin }, PC)).toBe(true);
    });

    it('works behind an https proxy that keeps the host, such as tailscale serve', () => {
        const headers = { host: 'stream-pc.tail1234.ts.net', origin: 'https://stream-pc.tail1234.ts.net' };
        expect(isDashboardRequest(headers, PC)).toBe(true);
        expect(isFromAnotherSite(headers)).toBe(false);
    });

    it('leaves the installer and an address typed by hand alone', () => {
        expect(isFromAnotherSite({ host: '127.0.0.1:3000' })).toBe(false);
        expect(isFromAnotherSite({ host: 'localhost:3000', 'sec-fetch-site': 'none' })).toBe(false);
    });
});

describe('another website', () => {
    const host = 'localhost:3000';

    it.each(['https://evil.example', 'http://localhost:8080', 'http://127.0.0.1:3000', 'null', ''])('is refused with origin "%s"', origin => {
        expect(isFromAnotherSite({ host, origin })).toBe(true);
        expect(isDashboardRequest({ host, origin }, PC)).toBe(false);
    });

    it('is refused when only Sec-Fetch-Site gives it away', () => {
        expect(isFromAnotherSite({ host, 'sec-fetch-site': 'cross-site' })).toBe(true);
        expect(isFromAnotherSite({ host, 'sec-fetch-site': 'same-site' })).toBe(true);
    });

    it.each(['evil.example:3000', 'localhost.evil.example:3000', 'stream-pc.evil.example:3000', 'other-pc.lan:3000', '127.0.0.1.evil.example', 'stream-pc.ts.net.evil.example', '', undefined])(
        'cannot use its own name for this PC (DNS rebinding): %s', name => {
            expect(isLocalHost(name, PC)).toBe(false);
        });

    it('cannot start an update without an Origin', () => {
        expect(isDashboardRequest({ host }, PC)).toBe(false);
    });
});
