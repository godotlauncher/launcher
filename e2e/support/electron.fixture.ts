import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron as playwrightElectron } from '@playwright/test';

export * from '@playwright/test';

const preloadPath = fileURLToPath(
    new URL('./network-preload.cjs', import.meta.url),
);
const toolPreloadPath = fileURLToPath(
    new URL('./tool-preload.cjs', import.meta.url),
);

/** Starts the launcher with a disposable home and Electron user data.
 * @param home - Temporary home for this test.
 * @param options - Overrides for a custom bootstrap or production-mode test.
 */
export function launchFixture(
    home: string,
    options: { args?: string[]; env?: Record<string, string> } = {},
) {
    return launch({
        args: options.args ?? ['.', `--user-data-dir=${path.join(home, 'electron-user-data')}`],
        env: {
            ...process.env,
            ...options.env,
            GODOT_LAUNCHER_E2E_FIXTURES: '1',
            GODOT_LAUNCHER_E2E_HOME_DIR: home,
        },
    });
}

/** Isolates network and tool discovery before Electron starts migrations.
 * @param options - Playwright launch options, including isolated fixture paths.
 */
async function launch(
    options: Parameters<typeof playwrightElectron.launch>[0] = {},
) {
    const env = options.env;
    const home = env?.GODOT_LAUNCHER_E2E_HOME_DIR;
    if (env?.GODOT_LAUNCHER_E2E_FIXTURES !== '1' || !home || !path.isAbsolute(home))
        throw new Error('Electron tests require an isolated fixture home.');

    const isolated = { ...env };
    const profile = {
        HOME: home,
        USERPROFILE: home,
        PATH: path.join(home, 'empty-bin'),
        LOCALAPPDATA: path.join(home, 'AppData', 'Local'),
        APPDATA: path.join(home, 'AppData', 'Roaming'),
        XDG_DATA_HOME: path.join(home, '.local', 'share'),
        XDG_CONFIG_HOME: path.join(home, '.config'),
        XDG_CACHE_HOME: path.join(home, '.cache'),
        XDG_STATE_HOME: path.join(home, '.local', 'state'),
    };
    for (const key of Object.keys(isolated)) {
        if (Object.hasOwn(profile, key.toUpperCase()) ||
            /^(GIT_|GITHUB_|GH_|GCM_|SSH_|NODE_OPTIONS$|NODE_PATH$|ELECTRON_RUN_AS_NODE$)/i.test(key))
            delete isolated[key];
    }
    Object.assign(isolated, profile);

    const logDirectory = await fs.mkdtemp(
        path.join(os.tmpdir(), 'launcher-test-network-'),
    );
    const logPath = path.join(logDirectory, 'unexpected-requests.log');
    let application: Awaited<ReturnType<typeof playwrightElectron.launch>>;
    try {
        application = await playwrightElectron.launch({
            ...options,
            args: ['--require', preloadPath, '--require', toolPreloadPath, ...(options.args ?? [])],
            env: { ...isolated, GODOT_LAUNCHER_E2E_NETWORK_LOG: logPath },
        });
    } catch (error) {
        await fs.rm(logDirectory, { recursive: true, force: true });
        throw error;
    }
    const close = application.close.bind(application);
    let closed = false;
    application.close = async () => {
        if (closed) return;
        closed = true;
        try {
            await close();
            const unexpectedRequests = await fs
                .readFile(logPath, 'utf8')
                .catch((error: NodeJS.ErrnoException) => {
                    if (error.code === 'ENOENT') return '';
                    throw error;
                });
            if (unexpectedRequests.trim())
                throw new Error(unexpectedRequests.trim());
        } finally {
            await fs.rm(logDirectory, { recursive: true, force: true });
        }
    };
    return application;
}

/** Releases an Electron profile even if the network audit fails at shutdown.
 * @param application - Launched instance, if setup completed.
 * @param home - Temporary profile owned by this test.
 */
export async function closeFixture(
    application: Awaited<ReturnType<typeof launch>> | undefined,
    home: string | undefined,
): Promise<void> {
    try {
        await application?.close();
    } finally {
        if (home) await fs.rm(home, { recursive: true, force: true });
    }
}

export const _electron = { launch };
