import { describe, expect, it } from 'vitest';
import { isDashboardRequest } from '../services/requestGuard';

const ok = (origin: string | undefined, host: string | undefined) => isDashboardRequest({ origin, host }, 'STREAM-PC');

describe('isDashboardRequest', () => {
    it('accepts the dashboard on this PC, on the local network and by computer name', () => {
        expect(ok('http://localhost:3000', 'localhost:3000')).toBe(true);
        expect(ok('http://127.0.0.1:3000', '127.0.0.1:3000')).toBe(true);
        expect(ok('http://[::1]:3000', '[::1]:3000')).toBe(true);
        expect(ok('http://192.168.1.20:3000', '192.168.1.20:3000')).toBe(true);
        expect(ok('http://stream-pc:3000', 'STREAM-PC:3000')).toBe(true);
    });

    it('refuses another website, another port and a request without a page', () => {
        expect(ok('https://evil.example', 'localhost:3000')).toBe(false);
        expect(ok('http://localhost:8080', 'localhost:3000')).toBe(false);
        expect(ok('http://127.0.0.1:3000', 'localhost:3000')).toBe(false);
        expect(ok('null', 'localhost:3000')).toBe(false);
        expect(ok(undefined, 'localhost:3000')).toBe(false);
        expect(ok('http://localhost:3000', undefined)).toBe(false);
    });

    it('refuses a public name pointed at this PC (DNS rebinding)', () => {
        expect(ok('http://evil.example:3000', 'evil.example:3000')).toBe(false);
        expect(ok('http://localhost.evil.example:3000', 'localhost.evil.example:3000')).toBe(false);
    });
});
