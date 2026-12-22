import fs from 'fs';
import path from 'path';
import { DATA_DIR } from '../paths';
import { APP_VERSION } from '../version';
import { shutdown } from './shutdown';
import { UPDATE_FEED, updateChecker } from './updateCheck';
import { helperFiles, launchHelper } from './updateHelper';
import { HelperResult, UpdateInstaller } from './updateInstaller';
import { MANIFEST_NAME, SIGNATURE_NAME, verifyManifest } from './updateManifest';
import { downloadFile, fetchSmallFile, isInstalledBySetup, releaseFolder, verifySetupFile } from './updateSource';

const UPDATE_DIR = path.join(DATA_DIR, 'updates');
const RESULT_FILE = path.join(UPDATE_DIR, 'result.json');

/** Reads and removes what the last update left, keeping its logs. */
function collectLastResult(): HelperResult | null {
    let result: HelperResult | null = null;
    try {
        const raw = JSON.parse(fs.readFileSync(RESULT_FILE, 'utf8'));
        result = { version: String(raw.version), code: Number(raw.code) };
    } catch {
        // no update ran since the last start
    }
    try {
        for (const name of fs.readdirSync(UPDATE_DIR)) {
            if (!name.endsWith('.log')) fs.rmSync(path.join(UPDATE_DIR, name), { force: true });
        }
    } catch {
        // nothing to clean, or a file is still in use: the next start removes it
    }
    return result;
}

/** False until the check below has answered, then true only for the copy the setup installed. */
let installedBySetup = false;

/** The app's update installer, wired to GitHub, the helper script and the normal shutdown. */
export const updateInstaller = new UpdateInstaller({
    currentVersion: APP_VERSION,
    findUpdate: () => updateChecker.find(),
    canInstall: () => installedBySetup,
    async readManifest(version) {
        const folder = releaseFolder(version, UPDATE_FEED);
        const [bytes, signature] = await Promise.all([
            fetchSmallFile(`${folder}/${MANIFEST_NAME}`),
            fetchSmallFile(`${folder}/${SIGNATURE_NAME}`),
        ]);
        return verifyManifest(bytes, signature.toString('utf8'), version);
    },
    async download(manifest, onProgress) {
        const setupPath = path.join(UPDATE_DIR, manifest.file);
        fs.mkdirSync(UPDATE_DIR, { recursive: true });
        try {
            await downloadFile(`${releaseFolder(manifest.version, UPDATE_FEED)}/${manifest.file}`, setupPath, manifest.size, onProgress);
            await verifySetupFile(setupPath, manifest);
        } catch (err) {
            fs.rmSync(setupPath, { force: true });
            throw err;
        }
        return setupPath;
    },
    startHelper: (version, setupPath) => launchHelper({
        pid: process.pid,
        version,
        setupPath,
        exePath: process.execPath,
        args: process.argv.slice(2),
        files: helperFiles(UPDATE_DIR),
    }),
    shutdown,
}, collectLastResult());

if ((process as any).pkg) {
    isInstalledBySetup(process.execPath).then(installed => {
        installedBySetup = installed;
        updateInstaller.emit('change');
    });
}

/** Everything the dashboard needs to draw the update banner. */
export const updateSnapshot = () => ({
    update: updateChecker.available(),
    canInstallUpdate: installedBySetup,
    updateState: updateInstaller.state(),
});
