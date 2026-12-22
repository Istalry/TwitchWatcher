import { platformRegistry } from '../platforms/registry';
import { banRegistry } from '../store/banRegistry';
import { historyStore } from '../store/history';
import { sanctionLog } from '../store/sanctionLog';

const DISCONNECT_TIMEOUT_MS = 5000;

const flushStores = () => {
    historyStore.flush();
    banRegistry.flush();
    sanctionLog.flush();
};

/**
 * The one way the app stops itself: saves the stores, leaves the chats, exits.
 * `beforeExit` runs last, when nothing is left to write.
 */
export async function shutdown(beforeExit?: () => void): Promise<void> {
    flushStores();
    // A platform that does not answer must not keep the app open.
    await Promise.race([platformRegistry.disconnectAll(), new Promise(r => setTimeout(r, DISCONNECT_TIMEOUT_MS))]);
    flushStores(); // messages received while disconnecting
    try {
        beforeExit?.();
    } finally {
        process.exit(0);
    }
}
