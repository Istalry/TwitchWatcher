import crypto from 'crypto';
import { describe, expect, it } from 'vitest';
import { UPDATE_PUBLIC_KEY, UpdateError, isReleaseVersion, setupFileName, verifyManifest } from '../services/updateManifest';

const pair = () => {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    return { publicKey: publicKey.export({ type: 'spki', format: 'der' }).toString('base64'), privateKey };
};
const ours = pair();
const manifest = (over: Record<string, unknown> = {}) => Buffer.from(JSON.stringify({
    version: '2.4.0', file: setupFileName('2.4.0'), size: 1000, sha256: 'a'.repeat(64), ...over,
}));
const sign = (bytes: Buffer, key = ours.privateKey) => crypto.sign(null, bytes, key).toString('base64');

describe('verifyManifest', () => {
    it('accepts a manifest signed with our key for the expected version', () => {
        const bytes = manifest();
        expect(verifyManifest(bytes, `${sign(bytes)}\n`, '2.4.0', ours.publicKey)).toMatchObject({ version: '2.4.0', size: 1000 });
    });

    it('refuses another key, changed bytes and a malformed signature', () => {
        const bytes = manifest();
        const refuse = (b: Buffer, sig: string) => expect(() => verifyManifest(b, sig, '2.4.0', ours.publicKey)).toThrow(/not signed with TwitchWatcher's key/);
        refuse(bytes, sign(bytes, pair().privateKey));
        refuse(manifest({ sha256: 'b'.repeat(64) }), sign(bytes));
        refuse(bytes, '');
        refuse(bytes, 'not base64 !!');
    });

    it('refuses a signed manifest of another version, so an old release cannot be replayed', () => {
        const bytes = manifest();
        expect(() => verifyManifest(bytes, sign(bytes), '2.5.0', ours.publicKey)).toThrow(/is 2\.4\.0, not 2\.5\.0/);
    });

    it.each([
        ['a path as file name', { file: '..\\evil.exe' }],
        ['a missing hash', { sha256: undefined }],
        ['an absurd size', { size: 1e12 }],
        ['a version that is not one', { version: "2.4.0'; calc" }],
    ])('refuses %s even when signed', (_name, over) => {
        const bytes = manifest(over);
        expect(() => verifyManifest(bytes, sign(bytes), '2.4.0', ours.publicKey)).toThrow(UpdateError);
    });

    it('ships a usable Ed25519 public key', () => {
        const key = crypto.createPublicKey({ key: Buffer.from(UPDATE_PUBLIC_KEY, 'base64'), format: 'der', type: 'spki' });
        expect(key.asymmetricKeyType).toBe('ed25519');
    });
});

describe('isReleaseVersion', () => {
    it('accepts release versions only', () => {
        expect(['2.3.0', '2.3.0-beta.1'].every(isReleaseVersion)).toBe(true);
        expect(['', 'v2.3.0', '2.3', '2.3.0/../x', '2.3.0 ', undefined].some(isReleaseVersion)).toBe(false);
    });
});
