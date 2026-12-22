import crypto from 'crypto';

/**
 * Public half of the Ed25519 key that signs every release (base64 SPKI). The private half is the
 * `UPDATE_SIGNING_KEY` GitHub Actions secret. Installed copies only accept updates signed with this
 * key, so replace it only in a release that is itself signed with the old one.
 * `scripts/update-manifest.mjs` reads this line to check its own signature: keep it on one line.
 */
export const UPDATE_PUBLIC_KEY = 'MCowBQYDK2VwAyEAwduVlcffUxFbcXRvd1kBNGTQwHiGfhjn2aJfy3Z/ez4=';

export const MANIFEST_NAME = 'update.json';
export const SIGNATURE_NAME = 'update.json.sig';

/** An installer far bigger than this is not ours (v2.2.0 is about 23 MB). */
const MAX_SETUP_BYTES = 500 * 1024 * 1024;

/** A failure whose message is written for the streamer and shown in the dashboard as is. */
export class UpdateError extends Error {}

/** The signed description of one release's installer. */
export interface UpdateManifest {
    version: string;
    file: string;
    size: number;
    sha256: string;
}

/** Only plain `x.y.z` / `x.y.z-pre.N` versions ever reach a URL, a file name or the update helper. */
export const isReleaseVersion = (v: unknown): v is string => typeof v === 'string' && /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(v);

export const setupFileName = (version: string) => `TwitchWatcher-v${version}-setup.exe`;

/**
 * Checks the signature over the exact bytes received, then that the manifest describes the version
 * the user was offered: a signed manifest from another release must not pass for this one.
 */
export function verifyManifest(bytes: Buffer, signature: string, expectedVersion: string, publicKey = UPDATE_PUBLIC_KEY): UpdateManifest {
    const key = crypto.createPublicKey({ key: Buffer.from(publicKey, 'base64'), format: 'der', type: 'spki' });
    let signed = false;
    try {
        signed = crypto.verify(null, bytes, key, Buffer.from(signature.trim(), 'base64'));
    } catch {
        // malformed signature: not signed
    }
    if (!signed) throw new UpdateError("The release is not signed with TwitchWatcher's key, so it was not installed.");

    let manifest: Partial<UpdateManifest> | null;
    try {
        manifest = JSON.parse(bytes.toString('utf8'));
    } catch {
        manifest = null;
    }
    const valid = manifest
        && isReleaseVersion(manifest.version)
        && manifest.file === setupFileName(manifest.version)
        && Number.isInteger(manifest.size) && manifest.size! > 0 && manifest.size! <= MAX_SETUP_BYTES
        && typeof manifest.sha256 === 'string' && /^[0-9a-f]{64}$/.test(manifest.sha256);
    if (!valid) throw new UpdateError('The signed update file is not readable, so nothing was installed.');
    if (manifest!.version !== expectedVersion) {
        throw new UpdateError(`The signed release is ${manifest!.version}, not ${expectedVersion}, so it was not installed.`);
    }
    return manifest as UpdateManifest;
}
