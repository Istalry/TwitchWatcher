import dgram from 'dgram';
import os from 'os';

type Interfaces = ReturnType<typeof os.networkInterfaces>;

/**
 * The address a phone on the same network can reach, for the QR code. Skips adapters that a phone
 * cannot use: 169.254.x.x means "not connected", and a /32 netmask is a VPN tunnel (Tailscale, WireGuard).
 * Among the others, `routed` (the address this PC reaches the internet with) wins over virtual adapters.
 */
export function pickLanAddress(interfaces: Interfaces, routed: string | null): string | null {
    const usable = Object.values(interfaces).flatMap(list => list ?? [])
        .filter(a => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.') && a.netmask !== '255.255.255.255')
        .map(a => a.address);
    if (routed && usable.includes(routed)) return routed;
    return usable.find(a => a.startsWith('192.168.')) ?? usable[0] ?? null;
}

/** Asks Windows which address it would use to go out. Connecting a UDP socket sends nothing. */
function routedAddress(): Promise<string | null> {
    return new Promise(resolve => {
        const socket = dgram.createSocket('udp4');
        const done = (address: string | null) => {
            socket.close();
            resolve(address);
        };
        socket.once('error', () => done(null)); // no network
        socket.connect(53, '192.0.2.1', () => done(socket.address().address));
    });
}

export const lanAddress = async (): Promise<string | null> => pickLanAddress(os.networkInterfaces(), await routedAddress());
