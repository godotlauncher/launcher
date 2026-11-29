import { _electron, expect, test } from './support/electron.fixture';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { ToolIntegrationSummary, UserPreferences } from '@shared/contracts';
import {
    createFixtureHome,
    setAppLanguage,
} from './support/e2e-fixture-runtime';
import { getMainWindow } from './splashscreen/getMainWindow';

let electronApp: Awaited<ReturnType<typeof _electron.launch>>;
let mainPage: Awaited<ReturnType<typeof electronApp.firstWindow>>;
let fixtureHome: string;

test.beforeEach(async () => {
    fixtureHome = await createFixtureHome();
    electronApp = await _electron.launch({
        args: [
            '.',
            `--user-data-dir=${path.join(fixtureHome, 'electron-user-data')}`,
        ],
        env: createIsolatedLaunchEnvironment(fixtureHome),
    });
    mainPage = await getMainWindow(electronApp);
    await setAppLanguage(mainPage, 'English', false);
    const settingsView = await mainPage.getByTestId('settingsTitle');
    await expect(settingsView).toHaveCount(1);
    await expect(settingsView).toBeVisible();
});

test.afterEach(async () => {
    await electronApp?.close();
    await fs.rm(fixtureHome, { recursive: true, force: true });
});

test('isolates persisted preferences and Electron user data', async () => {
    const userDataPath = await electronApp.evaluate(({ app }) =>
        app.getPath('userData'),
    );
    const preferences = JSON.parse(
        await fs.readFile(
            path.join(fixtureHome, '.gd-launcher', 'prefs.json'),
            'utf-8',
        ),
    ) as UserPreferences;

    expect(await fs.realpath(userDataPath)).toBe(
        await fs.realpath(path.join(fixtureHome, 'electron-user-data')),
    );
    expect(preferences.projects_location).toBe(
        path.join(fixtureHome, 'Godot', 'Projects'),
    );
    expect(preferences.install_location).toBe(
        path.join(fixtureHome, 'Godot', 'Editors'),
    );
    expect(preferences.config_location).toBe(
        path.join(fixtureHome, '.gd-launcher'),
    );
});

test('Can set theme light', async () => {
    await mainPage.getByTestId('themeLight').click();
    const theme = await mainPage.evaluate(() =>
        window.localStorage.getItem('theme'),
    );
    expect(theme).toBe('light');
});

test('Can set theme dark', async () => {
    await mainPage.getByTestId('themeDark').click();
    const theme = await mainPage.evaluate(() =>
        window.localStorage.getItem('theme'),
    );
    expect(theme).toBe('dark');
});

test('Can set theme auto', async () => {
    await mainPage.getByTestId('themeAuto').click();
    const theme = await mainPage.evaluate(() =>
        window.localStorage.getItem('theme'),
    );
    expect(theme).toBe('auto');
});

test('finds settings and focuses the selected control', async ({}, testInfo) => {
    await mainPage.setViewportSize({ width: 1024, height: 600 });
    const search = mainPage.getByRole('combobox', { name: 'Search settings' });
    const options = mainPage.getByRole('listbox', { name: 'Search settings' });

    await expect(search).toHaveAttribute('aria-keyshortcuts', 'Control+K');
    await mainPage.keyboard.press('Control+k');
    await expect(search).toBeFocused();
    await search.fill('remove project');
    await options.getByRole('option', { name: /Ask for confirmation.*Behaviour/ }).click();
    await expect(mainPage).toHaveURL(/\/settings\/behavior$/);
    await expect(mainPage.getByTestId('chkConfirmProjectRemoveCheckbox')).toBeFocused();

    await search.fill('tray');
    await expect(options.getByRole('option', { name: /Window Close/ })).toBeVisible();
    await mainPage.keyboard.press('Control+k');
    expect(await search.evaluate((field: HTMLInputElement) => field.value.slice(field.selectionStart ?? 0, field.selectionEnd ?? 0))).toBe('tray');
    await search.press('Escape');
    await expect(options).toBeHidden();
    await search.click();
    await expect(options).toBeVisible();
    await search.press('Escape');
    await search.press('ArrowDown');
    await search.press('Enter');
    await expect(mainPage.getByRole('heading', { name: 'Window Close' })).toBeFocused();

    await search.fill('godot flags');
    await expect(options.getByRole('option', { name: /Default Godot arguments.*Launch Arguments/ })).toBeVisible();
    await mainPage.screenshot({ path: testInfo.outputPath('settings-search.png') });
    await search.press('Enter');
    await expect(mainPage).toHaveURL(/\/settings\/editorLaunch$/);
    await expect(mainPage.getByRole('heading', { name: 'Default Godot arguments' })).toBeFocused();

    await search.fill('dotnet_root');
    await expect(options.getByRole('option', { name: /Default environment variables.*Environment Variables/ })).toBeVisible();
    await search.press('Enter');
    await expect(mainPage).toHaveURL(/\/settings\/editorEnvironment$/);
    await expect(mainPage.getByRole('heading', { name: 'Environment Variables', exact: true })).toBeFocused();
    await expect(mainPage.getByRole('heading', { name: 'Default Godot arguments' })).toBeHidden();

    await search.fill('THÉME');
    await search.press('Enter');
    await expect(mainPage).toHaveURL(/\/settings\/appearance$/);
    await expect(mainPage.getByRole('heading', { name: 'Theme' })).toBeFocused();

    await search.fill('official templates');
    await options.getByRole('option', { name: /Official export templates/ }).click();
    await expect(mainPage.getByRole('heading', { name: 'Official export templates' })).toBeFocused();

    await search.fill('terminal');
    await options.getByRole('option', { name: /Terminal settings/ }).click();
    await expect(mainPage.getByRole('heading', { name: 'Terminal', exact: true })).toBeFocused();

    await search.fill('editor symlinks');
    await options.getByRole('option', { name: /Editor symlinks/ }).click();
    await expect(mainPage.getByRole('heading', { name: /Editor symlinks/ })).toBeFocused();

    await electronApp.evaluate(({ ipcMain }) => {
        ipcMain.removeHandler('app.getPlatform');
        ipcMain.handle('app.getPlatform', () => ({ success: true, data: 'darwin' }));
    });
    await mainPage.reload();
    await expect(search).toHaveAttribute('aria-keyshortcuts', 'Meta+K');
    await mainPage.keyboard.press('Meta+k');
    await expect(search).toBeFocused();
    await search.fill('editor symlinks');
    await expect(mainPage.getByRole('status').filter({ hasText: 'No matching settings.' })).toBeAttached();
    await expect(search).toHaveAttribute('aria-expanded', 'false');
    await expect(options).toBeHidden();
});

test('keeps a new search focused when a previous result finishes loading', async () => {
    await electronApp.evaluate(({ ipcMain }) => {
        const tools = new Promise<ToolIntegrationSummary[]>((resolve) => {
            ipcMain.once('settings-test:release-tools', () =>
                resolve([
                    {
                        id: 'terminal',
                        displayName: 'Terminal',
                        status: 'available',
                        executablePath: null,
                        version: null,
                    },
                ]),
            );
        });
        ipcMain.removeHandler('toolIntegration.listIntegrations');
        ipcMain.handle('toolIntegration.listIntegrations', async () => ({
            success: true,
            data: await tools,
        }));
    });

    const search = mainPage.getByRole('combobox', { name: 'Search settings' });
    const options = mainPage.getByRole('listbox', { name: 'Search settings' });
    const terminal = mainPage.getByRole('heading', {
        name: 'Terminal',
        exact: true,
    });

    await search.fill('terminal');
    await options.getByRole('option', { name: /Terminal settings/ }).click();
    await expect(mainPage).toHaveURL(/\/settings\/tools$/);
    await expect(terminal).toBeHidden();

    await mainPage.keyboard.press('Control+k');
    await search.fill('tray');
    await electronApp.evaluate(({ ipcMain }) => {
        ipcMain.emit('settings-test:release-tools');
    });

    await expect(terminal).toBeVisible();
    await expect(search).toBeFocused();
    await expect(
        options.getByRole('option', { name: /Window Close/ }),
    ).toBeVisible();
});

test('uses search keywords from the selected language', async () => {
    await setAppLanguage(mainPage, 'Français', false);
    const search = mainPage.getByRole('combobox', {
        name: 'Rechercher dans les paramètres',
    });
    await search.fill('flags');
    await expect(
        mainPage.getByRole('status').filter({
            hasText: 'Aucun paramètre correspondant.',
        }),
    ).toBeAttached();

    await search.fill('drapeaux');
    await mainPage.getByRole('option', { name: /Arguments Godot par défaut/ }).click();
    await expect(mainPage).toHaveURL(/\/settings\/editorLaunch$/);
    await expect(
        mainPage.getByRole('heading', { name: 'Arguments Godot par défaut' }),
    ).toBeFocused();
});

test('Can open Extensions and return to Connections through Settings', async () => {
    const extensionsShortcut = mainPage.getByTestId('btnExtensions');
    await extensionsShortcut.click();
    await expect(mainPage).toHaveURL(/\/extensions$/);
    await expect(
        mainPage.getByRole('heading', { name: 'Extensions', exact: true }),
    ).toBeVisible();
    await expect(
        mainPage.getByText('A new way to extend and customise Godot Launcher is coming soon.', {
            exact: true,
        }),
    ).toBeVisible();
    await expect(mainPage.getByText('Have something to discuss?', { exact: false })).toBeVisible();
    await expect(mainPage.getByRole('button', { name: 'Join Discord', exact: true })).toBeVisible();
    await expect(extensionsShortcut).toHaveAttribute('aria-current', 'page');
    await expect(mainPage.getByTestId('btnConnections')).toHaveCount(0);
    await mainPage.reload();
    await expect(
        mainPage.getByRole('heading', { name: 'Extensions', exact: true }),
    ).toBeVisible();
    await mainPage.getByTestId('btnSettings').click();
    await mainPage.getByTestId('tabConnections').click();

    await expect(mainPage).toHaveURL(/\/settings\/connections$/);
    await expect(mainPage.getByTestId('tabConnections')).toHaveAttribute(
        'aria-selected',
        'true',
    );
    const githubCard = mainPage.getByTestId('app-integration-github');
    await expect(githubCard).toBeVisible();
    await expect(
        mainPage.getByRole('button', {
            name: /Connect GitHub|Add connection/,
        }),
    ).toBeEnabled();
});

const locationConfigurations = [
    {
        name: 'Projects',
        tabTestId: 'tabProjects',
        pathTestId: 'projectLocationPath',
        browseTestId: 'btnSelectProjectDir',
        preferenceKey: 'projects_location' as const,
        currentPath: (homeDir: string) =>
            path.join(homeDir, 'Godot', 'Projects'),
        selectedPath: '/Users/docs/Work/Projects',
        dialogTitle: 'Select Project Directory',
    },
    {
        name: 'Installs',
        tabTestId: 'tabInstalls',
        pathTestId: 'editorInstallLocationPath',
        browseTestId: 'btnSelectInstallDir',
        preferenceKey: 'install_location' as const,
        currentPath: (homeDir: string) =>
            path.join(homeDir, 'Godot', 'Editors'),
        selectedPath: '/Users/docs/Work/Editors',
        dialogTitle: 'Select Install Directory',
    },
];

for (const configuration of locationConfigurations) {
    test(`${configuration.name} location preserves dialog, focus, and layout behaviour`, async () => {
        const currentPath = configuration.currentPath(fixtureHome);
        await mainPage.getByTestId(configuration.tabTestId).click();
        const pathField = mainPage.getByTestId(configuration.pathTestId);
        const browseButton = mainPage.getByTestId(
            configuration.browseTestId,
        );

        await expect(pathField).toHaveValue(currentPath);
        await expect(pathField).toHaveAttribute('readonly', '');
        await pathField.selectText();
        expect(
            await pathField.evaluate((input: HTMLInputElement) => ({
                start: input.selectionStart,
                end: input.selectionEnd,
                length: input.value.length,
            })),
        ).toEqual({
            start: 0,
            end: currentPath.length,
            length: currentPath.length,
        });

        await stubSettingsLocationHandlers({
            result: { canceled: true, filePaths: [] },
            pending: true,
        });
        await browseButton.focus();
        await browseButton.press('Enter');

        const waitingMessage = mainPage.getByText('Waiting for dialog...', {
            exact: true,
        });
        await expect(waitingMessage).toBeVisible();
        await expect
            .poll(() => readSettingsLocationCalls('directory'))
            .toEqual([
                [currentPath, configuration.dialogTitle],
            ]);

        await releaseSettingsLocationDialog();
        await expect(waitingMessage).not.toBeVisible();
        await expect(pathField).toHaveValue(currentPath);
        await expect(browseButton).toBeFocused();
        expect(await readSettingsLocationCalls('preferences')).toEqual([]);

        await stubSettingsLocationHandlers({
            result: {
                canceled: false,
                filePaths: [configuration.selectedPath],
            },
        });
        await browseButton.click();

        await expect(pathField).toHaveValue(configuration.selectedPath);
        await expect
            .poll(() => readSettingsLocationCalls('preferences'))
            .toHaveLength(1);
        const savedPreferences = (
            await readSettingsLocationCalls('preferences')
        )[0]?.[0] as UserPreferences;
        expect(savedPreferences[configuration.preferenceKey]).toBe(
            configuration.selectedPath,
        );

        await mainPage.setViewportSize({ width: 1024, height: 600 });
        const viewportWidth = await mainPage.evaluate(() => window.innerWidth);
        for (const locator of [pathField, browseButton]) {
            const box = await locator.boundingBox();
            expect(box).not.toBeNull();
            expect(box?.x).toBeGreaterThanOrEqual(0);
            expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(
                viewportWidth,
            );
        }
    });
}

type SettingsLocationHandlerOptions = {
    result: { canceled: boolean; filePaths: string[] };
    pending?: boolean;
};

/**
 * Stubs and records Settings directory selection and preference saves.
 *
 * @param options - Directory result and optional pending state.
 */
async function stubSettingsLocationHandlers(
    options: SettingsLocationHandlerOptions,
): Promise<void> {
    await electronApp.evaluate(
        ({ ipcMain }, injected: SettingsLocationHandlerOptions) => {
            const state = globalThis as typeof globalThis & {
                __settingsLocationE2E?: {
                    directoryCalls: unknown[][];
                    preferenceCalls: unknown[][];
                    release?: () => void;
                };
            };
            const handlerState = {
                directoryCalls: [],
                preferenceCalls: [],
            } as NonNullable<typeof state.__settingsLocationE2E>;
            state.__settingsLocationE2E = handlerState;

            ipcMain.removeHandler('app.openDirectoryDialog');
            ipcMain.handle(
                'app.openDirectoryDialog',
                async (_event, ...args) => {
                    handlerState.directoryCalls.push(args);
                    if (injected.pending) {
                        await new Promise<void>((resolve) => {
                            handlerState.release = resolve;
                        });
                    }
                    return { success: true, data: injected.result };
                },
            );

            ipcMain.removeHandler('app.setUserPreferences');
            ipcMain.handle(
                'app.setUserPreferences',
                async (_event, nextPreferences: UserPreferences) => {
                    handlerState.preferenceCalls.push([nextPreferences]);
                    return { success: true, data: nextPreferences };
                },
            );
        },
        options,
    );
}

/**
 * Reads recorded Settings location IPC arguments.
 *
 * @param kind - Handler whose calls should be returned.
 * @returns Recorded argument arrays.
 */
async function readSettingsLocationCalls(
    kind: 'directory' | 'preferences',
): Promise<unknown[][]> {
    return await electronApp.evaluate((_electron, injectedKind) => {
        const state = globalThis as typeof globalThis & {
            __settingsLocationE2E?: {
                directoryCalls: unknown[][];
                preferenceCalls: unknown[][];
            };
        };
        return injectedKind === 'directory'
            ? (state.__settingsLocationE2E?.directoryCalls ?? [])
            : (state.__settingsLocationE2E?.preferenceCalls ?? []);
    }, kind);
}

/** Releases the pending Settings directory dialog response. */
async function releaseSettingsLocationDialog(): Promise<void> {
    await electronApp.evaluate(() => {
        const state = globalThis as typeof globalThis & {
            __settingsLocationE2E?: { release?: () => void };
        };
        const release = state.__settingsLocationE2E?.release;
        if (!release) {
            throw new Error('No pending Settings directory dialog.');
        }
        release();
    });
}

/**
 * Creates an isolated environment for one Electron E2E app.
 *
 * @param homeDir - Fixture home used for launcher state.
 * @returns Environment variables for the isolated app.
 */
function createIsolatedLaunchEnvironment(
    homeDir: string,
): Record<string, string> {
    const launchEnvironment: Record<string, string> = {
        ...Object.fromEntries(
            Object.entries(process.env).filter(
                (entry): entry is [string, string] =>
                    typeof entry[1] === 'string',
            ),
        ),
        APPDATA: path.join(homeDir, 'AppData', 'Roaming'),
        HOME: homeDir,
        LOCALAPPDATA: path.join(homeDir, 'AppData', 'Local'),
        USERPROFILE: homeDir,
        XDG_CACHE_HOME: path.join(homeDir, '.cache'),
        XDG_CONFIG_HOME: path.join(homeDir, '.config'),
        XDG_DATA_HOME: path.join(homeDir, '.local', 'share'),
        XDG_STATE_HOME: path.join(homeDir, '.local', 'state'),
        GODOT_LAUNCHER_E2E_FIXTURES: '1',
        GODOT_LAUNCHER_E2E_HOME_DIR: homeDir,
    };
    delete launchEnvironment.ELECTRON_RUN_AS_NODE;
    return launchEnvironment;
}
