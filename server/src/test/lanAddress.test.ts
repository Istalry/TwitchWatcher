import type os from 'os';
import { describe, expect, it } from 'vitest';
import { pickLanAddress } from '../services/lanAddress';

const net = (address: string, netmask = '255.255.255.0', internal = false) =>
    [{ address, netmask, internal, family: 'IPv4', mac: '', cidr: null }] as os.NetworkInterfaceInfo[];
const LOOPBACK = { Loopback: net('127.0.0.1', '255.0.0.0', true) };

describe('pickLanAddress', () => {
    it('skips an adapter that is not connected', () => {
        expect(pickLanAddress({ Tailscale: net('169.254.83.107', '255.255.0.0'), 'Wi-Fi': net('192.168.0.37'), ...LOOPBACK }, '192.168.0.37')).toBe('192.168.0.37');
    });

    it('skips a VPN tunnel, even when all traffic goes through it', () => {
        expect(pickLanAddress({ WireGuard: net('10.8.0.2', '255.255.255.255'), 'Wi-Fi': net('192.168.0.37') }, '10.8.0.2')).toBe('192.168.0.37');
    });

    it('prefers the real network over a virtual machine adapter', () => {
        expect(pickLanAddress({ VirtualBox: net('192.168.56.1'), Ethernet: net('10.0.0.5') }, '10.0.0.5')).toBe('10.0.0.5');
    });

    it('works without internet, and without any network', () => {
        expect(pickLanAddress({ 'Wi-Fi': net('192.168.0.37') }, null)).toBe('192.168.0.37');
        expect(pickLanAddress(LOOPBACK, null)).toBeNull();
    });
});
