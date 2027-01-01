import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { dialog } from 'electron';
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    type MockedObject,
    suite,
    vi,
} from 'vitest';
import { __resetCurrentAppConfigForTesting } from '../config/index';
import { APP_INTERNAL_NAME } from '../constants';
import { getDefaultDirs } from './platform.utils';
import {
    __resetPrefsCacheForTesting,
    ensurePreferencesStorage,
    getConfigDir,
    getDefaultPrefs,
    getPrefsPath,
    readPrefsFromDisk,
    readPrefsSnapshotFromDisk,
    writePrefsToDisk,
} from './prefs.utils';

const platformMock = os.platform as unknown as vi.Mock<[], string>;
const homedirMock = os.homedir as unknown as vi.Mock<[], string>;

// Mock electron-updater
vi.mock('electron-updater', () => ({
    default: {
        autoUpdater: {
            on: vi.fn(),
            logger: null,
            channel: null,
            checkForUpdates: vi.fn(),
            checkForUpdatesAndNotify: vi.fn(),
            downloadUpdate: vi.fn(),
            quitAndInstall: vi.fn(),
            setFeedURL: vi.fn(),
            addAuthHeader: vi.fn(),
            isUpdaterActive: vi.fn(),
            currentVersion: '1.0.0',
        },
    },
    UpdateCheckResult: {},
}));

// Mock electron
vi.mock('electron', () => ({
    Menu: {
        setApplicationMenu: vi.fn(),
    },
    app: {
        getAppPath: vi.fn(() => '/app/path'),
        isPackaged: false,
        getName: vi.fn(),
        getVersion: vi.fn(() => '1.0.0'),
        getLocale: vi.fn(),
        getPath: vi.fn(),
        on: vi.fn(),
        whenReady: vi.fn(),
        quit: vi.fn(),
        requestSingleInstanceLock: vi.fn(() => true),
        dock: {
            show: vi.fn(),
            hide: vi.fn(),
        },
    },
    BrowserWindow: vi.fn(),
    shell: {
        showItemInFolder: vi.fn(),
        openExternal: vi.fn(),
    },
    dialog: {
        showOpenDialog: vi.fn(),
        showMessageBox: vi.fn(),
    },
}));

vi.mock('os', () => ({
    homedir: vi.fn().mockReturnValue('/home/user'),
    platform: vi.fn().mockReturnValue('win32'),
}));

vi.stubEnv('LOCALAPPDATA', '/local/app/data');
vi.stubEnv('APPDATA', '/app/data');

vi.mock('fs', () => ({
    existsSync: vi.fn(),
    promises: {
        readFile: vi.fn(),
        writeFile: vi.fn(),
        mkdir: vi.fn(),
    },
}));

const fsMock = fs as unknown as MockedObject<typeof fs>;
const fsPromisesMock = fs.promises as unknown as MockedObject<
    typeof fs.promises
>;

suite('prefs.util', (_test) => {
    afterEach(async () => {
        __resetCurrentAppConfigForTesting();
        await __resetPrefsCacheForTesting();
        vi.clearAllMocks();
    });
    describe('should be able to get default data and config locations for Windows', () => {
        beforeEach(() => {
            platformMock.mockReturnValue('win32');
            homedirMock.mockReturnValue('c:\\Users\\User');
        });
        it('should return correct data and config locations (Windows)', () => {
            const dirs = getDefaultDirs();
            const mockedHomeDir = 'c:\\\\Users\\\\User';
            expect(dirs).toEqual({
                configDir: path.win32.join(
                    mockedHomeDir,
                    `.${APP_INTERNAL_NAME}`,
                ),
                dataDir: path.win32.join(mockedHomeDir, 'Godot', 'Editors'),
                templateDir: path.win32.join(
                    mockedHomeDir,
                    'Godot',
                    'ExportTemplates',
                ),
                prefsPath: path.win32.join(
                    mockedHomeDir,
                    `.${APP_INTERNAL_NAME}`,
                    'prefs.json',
                ),
                installedReleasesCachePath: path.win32.join(
                    mockedHomeDir,
                    `.${APP_INTERNAL_NAME}`,
                    'installed-releases.json',
                ),
                prereleaseCachePath: path.win32.join(
                    mockedHomeDir,
                    `.${APP_INTERNAL_NAME}`,
                    'prereleases.json',
                ),
                migrationStatePath: path.win32.join(
                    mockedHomeDir,
                    `.${APP_INTERNAL_NAME}`,
                    'migrations.json',
                ),
                projectDir: path.win32.join(mockedHomeDir, 'Godot', 'Projects'),
                releaseCachePath: path.win32.join(
                    mockedHomeDir,
                    `.${APP_INTERNAL_NAME}`,
                    'releases.json',
                ),
            });
        });
    });

    describe('should be able to get default data and config locations for Linux', () => {
        beforeEach(() => {
            platformMock.mockReturnValue('linux');
            homedirMock.mockReturnValue('/home/user');
        });
        it('should return correct data and config locations (Linux)', () => {
            const dirs = getDefaultDirs();
            expect(dirs).toEqual({
                configDir: path.posix.resolve(
                    `/home/user/.${APP_INTERNAL_NAME}`,
                ),
                dataDir: path.posix.resolve(`/home/user/Godot/Editors`),
                templateDir: path.posix.resolve(
                    '/home/user/Godot/ExportTemplates',
                ),
                prefsPath: path.posix.resolve(
                    `/home/user/.${APP_INTERNAL_NAME}/prefs.json`,
                ),
                installedReleasesCachePath: path.posix.resolve(
                    `/home/user/.${APP_INTERNAL_NAME}/installed-releases.json`,
                ),
                prereleaseCachePath: path.posix.resolve(
                    `/home/user/.${APP_INTERNAL_NAME}/prereleases.json`,
                ),
                migrationStatePath: path.posix.resolve(
                    `/home/user/.${APP_INTERNAL_NAME}/migrations.json`,
                ),
                projectDir: path.posix.resolve(`/home/user/Godot/Projects`),
                releaseCachePath: path.posix.resolve(
                    `/home/user/.${APP_INTERNAL_NAME}/releases.json`,
                ),
            });
        });
    });

    describe('prefs.util Windows', () => {
        beforeEach(() => {
            platformMock.mockReturnValue('win32');
            homedirMock.mockReturnValue('c:\\Users\\User');
        });

        it('should get default prefs path (Windows)', async () => {
            const configPath = await getPrefsPath();
            expect(configPath).toBe(
                path.win32.resolve(
                    `c:\\Users\\User/.${APP_INTERNAL_NAME}/prefs.json`,
                ),
            );
        });

        it('should get default config path (Windows)', async () => {
            const configPath = await getConfigDir();
            expect(configPath).toBe(
                path.win32.resolve(`c:\\Users\\User/.${APP_INTERNAL_NAME}`),
            );
        });

        it('should get default prefs (Windows)', async () => {
            const defaultDirs = getDefaultDirs();
            const prefs = await getDefaultPrefs();
            expect(prefs).toEqual({
                prefs_version: 4,
                projects_view_mode: 'cards',
                projects_group_order: ['pinned', 'new', 'recents'],
                projects_tag_filter: [],
                install_location: defaultDirs.dataDir,
                config_location: defaultDirs.configDir,
                projects_location: defaultDirs.projectDir,
                auto_check_updates: true,
                auto_start: true,
                start_in_tray: true,
                close_window_to_tray: true,
                confirm_project_remove: true,
                post_launch_action: 'close_to_tray',
                auto_open_code_editor: true,
                auto_create_editor_aliases: false,
                first_run: true,
                windows_enable_symlinks: false,
                linux_credential_storage: 'automatic',
                receive_beta_updates: false,
                skipped_app_update_version: undefined,
                language: 'system',
            });
        });
    });

    describe('prefs.util Linux', () => {
        beforeEach(() => {
            platformMock.mockReturnValue('linux');
            homedirMock.mockReturnValue('/home/user');
        });

        it('should get default prefs path (Linux)', async () => {
            const configPath = await getPrefsPath();
            expect(configPath).toBe(
                path.posix.resolve(
                    `/home/user/.${APP_INTERNAL_NAME}/prefs.json`,
                ),
            );
        });

        it('should get default config path (Linux)', async () => {
            const configPath = await getConfigDir();
            expect(configPath).toBe(
                path.posix.resolve(`/home/user/.${APP_INTERNAL_NAME}`),
            );
        });

        it('should get default prefs (Linux)', async () => {
            const defaultDirs = getDefaultDirs();
            const prefs = await getDefaultPrefs();
            expect(prefs).toEqual({
                prefs_version: 4,
                projects_view_mode: 'cards',
                projects_group_order: ['pinned', 'new', 'recents'],
                projects_tag_filter: [],
                install_location: defaultDirs.dataDir,
                config_location: defaultDirs.configDir,
                projects_location: defaultDirs.projectDir,
                auto_check_updates: true,
                auto_start: true,
                start_in_tray: true,
                close_window_to_tray: true,
                confirm_project_remove: true,
                post_launch_action: 'close_to_tray',
                auto_open_code_editor: true,
                auto_create_editor_aliases: false,
                first_run: true,
                windows_enable_symlinks: false,
                linux_credential_storage: 'automatic',
                receive_beta_updates: false,
                skipped_app_update_version: undefined,
                language: 'system',
            });
        });
    });

    it.each([
        [undefined, false],
        [false, false],
        [true, true],
        ['true', false],
        [1, false],
    ])('normalises automatic aliases %s to %s', async (value, expected) => {
        fsMock.existsSync.mockReturnValueOnce(true);
        fsPromisesMock.readFile.mockResolvedValueOnce(
            JSON.stringify({ auto_create_editor_aliases: value }),
        );
        const prefs = await readPrefsFromDisk(
            '/home/user/.godot/prefs.json',
            await getDefaultPrefs(),
        );
        expect(prefs.auto_create_editor_aliases).toBe(expected);
    });

    it.each([
        [undefined, true],
        [true, true],
        [false, false],
    ])(
        'loads saved automatic code editor opening %s as %s',
        async (storedAutoOpen, expected) => {
            fsMock.existsSync.mockReturnValueOnce(true);
            fsPromisesMock.readFile.mockResolvedValueOnce(
                JSON.stringify({ auto_open_code_editor: storedAutoOpen }),
            );
            const prefs = await readPrefsFromDisk(
                '/home/user/.godot/prefs.json',
                await getDefaultPrefs(),
            );
            expect(prefs.auto_open_code_editor).toBe(expected);
        },
    );

    it.each([
        [undefined, 'cards'],
        ['cards', 'cards'],
        ['list', 'list'],
        ['dense', 'dense'],
        ['invalid', 'cards'],
        [null, 'cards'],
    ])(
        'normalises saved project view %s to %s',
        async (storedMode, expected) => {
            fsMock.existsSync.mockReturnValueOnce(true);
            fsPromisesMock.readFile.mockResolvedValueOnce(
                JSON.stringify({
                    projects_view_mode: storedMode,
                    language: 'it',
                }),
            );
            const prefs = await readPrefsFromDisk(
                '/home/user/.godot/prefs.json',
                await getDefaultPrefs(),
            );
            expect(prefs.projects_view_mode).toBe(expected);
            expect(prefs.language).toBe('it');
        },
    );

    it.each([undefined, 'unsupported', null])(
        'normalises saved Linux credential storage %s to Automatic',
        async (storedCredentialStorage) => {
            fsMock.existsSync.mockReturnValueOnce(true);
            fsPromisesMock.readFile.mockResolvedValueOnce(
                JSON.stringify({
                    linux_credential_storage: storedCredentialStorage,
                }),
            );

            const prefs = await readPrefsFromDisk(
                '/home/user/.godot/prefs.json',
                await getDefaultPrefs(),
            );

            expect(prefs.linux_credential_storage).toBe('automatic');
        },
    );

    it.each([
        [undefined, ['pinned', 'new', 'recents']],
        [null, ['pinned', 'new', 'recents']],
        [[], ['pinned', 'new', 'recents']],
        [
            ['new', 'new', 'recents'],
            ['pinned', 'new', 'recents'],
        ],
        [
            ['new', 'unknown', 'recents'],
            ['pinned', 'new', 'recents'],
        ],
        [
            ['recents', 'pinned', 'new'],
            ['recents', 'pinned', 'new'],
        ],
    ])('loads a saved group order %j as %j', async (storedOrder, expected) => {
        fsMock.existsSync.mockReturnValueOnce(true);
        fsPromisesMock.readFile.mockResolvedValueOnce(
            JSON.stringify({
                projects_group_order: storedOrder,
                language: 'it',
            }),
        );
        const prefs = await readPrefsFromDisk(
            '/home/user/.godot/prefs.json',
            await getDefaultPrefs(),
        );
        expect(prefs.projects_group_order).toEqual(expected);
        expect(prefs.language).toBe('it');
    });

    it('normalises saved project tag filters without changing valid IDs', async () => {
        fsMock.existsSync.mockReturnValueOnce(true);
        fsPromisesMock.readFile.mockResolvedValueOnce(
            JSON.stringify({
                projects_tag_filter: [
                    'tag-1',
                    ' ',
                    'tag-1',
                    7,
                    null,
                    ' tag-1 ',
                    'tag-2',
                ],
            }),
        );

        const prefs = await readPrefsFromDisk(
            '/home/user/.godot/prefs.json',
            await getDefaultPrefs(),
        );

        expect(prefs.projects_tag_filter).toEqual([
            'tag-1',
            ' tag-1 ',
            'tag-2',
        ]);
    });

    it.each([undefined, null, 'tag-1', { id: 'tag-1' }])(
        'defaults invalid saved project tag filter %s to empty',
        async (storedTagFilter) => {
            fsMock.existsSync.mockReturnValueOnce(true);
            fsPromisesMock.readFile.mockResolvedValueOnce(
                JSON.stringify({ projects_tag_filter: storedTagFilter }),
            );

            const prefs = await readPrefsFromDisk(
                '/home/user/.godot/prefs.json',
                await getDefaultPrefs(),
            );

            expect(prefs.projects_tag_filter).toEqual([]);
        },
    );

    it('should read prefs from disk', async () => {
        fsMock.existsSync.mockReturnValueOnce(true);
        fsPromisesMock.readFile.mockResolvedValueOnce(JSON.stringify({ a: 1 }));

        const prefsPath = '/home/user/.godot/prefs.json';
        const prefs = await readPrefsFromDisk(prefsPath, { a: 1 });
        expect(prefs).toEqual({
            a: 1,
            auto_create_editor_aliases: false,
            projects_view_mode: 'cards',
            projects_group_order: ['pinned', 'new', 'recents'],
            projects_tag_filter: [],
            linux_credential_storage: 'automatic',
        });
    });

    it('should expose stored prefs separately from default-merged prefs', async () => {
        const storedPrefs = {
            prefs_version: 3,
            vs_code_path: '/legacy/code',
        };
        fsMock.existsSync.mockReturnValueOnce(true);
        fsPromisesMock.readFile.mockResolvedValueOnce(
            JSON.stringify(storedPrefs),
        );
        const defaultPrefs = await getDefaultPrefs();

        const snapshot = await readPrefsSnapshotFromDisk(
            '/home/user/.godot/prefs.json',
            defaultPrefs,
        );

        expect(snapshot.stored).toEqual(storedPrefs);
        expect(snapshot.merged.prefs_version).toBe(3);
        expect(snapshot.merged).not.toHaveProperty('vs_code_path');
    });

    it('should read default prefs when prefs file does not exist', async () => {
        fsMock.existsSync.mockReturnValueOnce(false);

        const prefsPath = '/home/user/.godot/prefs.json';
        const prefs = await readPrefsFromDisk(prefsPath, { a: 1 });

        expect(fsMock.existsSync).toBeCalledWith(path.resolve(prefsPath));
        expect(prefs).toEqual({
            a: 1,
            auto_create_editor_aliases: false,
            projects_view_mode: 'cards',
            projects_group_order: ['pinned', 'new', 'recents'],
            projects_tag_filter: [],
            linux_credential_storage: 'automatic',
        });
    });

    it('should read default prefs from an empty file without a parse error dialog', async () => {
        fsMock.existsSync.mockReturnValueOnce(true);
        fsPromisesMock.readFile.mockResolvedValueOnce('  \n');

        const prefs = await readPrefsFromDisk('/home/user/.godot/prefs.json', {
            a: 1,
        });

        expect(prefs).toEqual({
            a: 1,
            auto_create_editor_aliases: false,
            projects_view_mode: 'cards',
            projects_group_order: ['pinned', 'new', 'recents'],
            projects_tag_filter: [],
            linux_credential_storage: 'automatic',
        });
        expect(dialog.showMessageBox).not.toHaveBeenCalled();
    });

    it('reports malformed preferences and recovers their defaults', async () => {
        fsMock.existsSync.mockReturnValue(true);
        fsPromisesMock.readFile.mockResolvedValueOnce('{invalid');

        const prefs = await readPrefsFromDisk(
            path.resolve('/home/user/.godot/prefs.json'),
            await getDefaultPrefs(),
        );

        expect(prefs.language).toBe('system');
        expect(dialog.showMessageBox).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({ type: 'error' }),
        );
        expect(fsPromisesMock.writeFile).not.toHaveBeenCalled();
    });

    it('keeps preferences cached at the saved value when a write fails', async () => {
        const prefsPath = path.resolve('/home/user/.godot/prefs.json');
        fsMock.existsSync.mockReturnValue(true);
        fsPromisesMock.readFile.mockResolvedValueOnce(
            JSON.stringify({ language: 'it' }),
        );
        const defaults = await getDefaultPrefs();
        await readPrefsFromDisk(prefsPath, defaults);
        fsPromisesMock.writeFile.mockRejectedValueOnce(
            new Error('disk unavailable'),
        );

        await expect(
            writePrefsToDisk(prefsPath, { language: 'de' }),
        ).rejects.toThrow('disk unavailable');
        expect((await readPrefsFromDisk(prefsPath, defaults)).language).toBe(
            'it',
        );
    });

    it('creates initial preferences through the shared writer', async () => {
        fsMock.existsSync.mockReturnValue(false);
        const prefsPath = await getPrefsPath();

        await ensurePreferencesStorage();

        expect(fsPromisesMock.writeFile).toHaveBeenCalledWith(
            path.resolve(prefsPath),
            JSON.stringify(await getDefaultPrefs(), null, 4),
            'utf-8',
        );
    });

    it('recovers defaults when the preferences file cannot be read', async () => {
        fsMock.existsSync.mockReturnValue(true);
        fsPromisesMock.readFile.mockRejectedValueOnce(
            new Error('permission denied'),
        );

        const prefs = await readPrefsFromDisk(
            path.resolve('/home/user/.godot/prefs.json'),
            await getDefaultPrefs(),
        );

        expect(prefs.language).toBe('system');
        expect(dialog.showMessageBox).not.toHaveBeenCalled();
    });

    it('should write prefs to disk', async () => {
        const prefsPath = '/home/user/.godot/prefs.json';
        await writePrefsToDisk(prefsPath, { a: 1 });

        expect(fsPromisesMock.writeFile).toBeCalledWith(
            path.resolve(prefsPath),
            JSON.stringify({ a: 1 }, null, 4),
            'utf-8',
        );
        expect(fsPromisesMock.writeFile).toHaveBeenCalledTimes(1);
    });
    it('replaces legacy editor fields when writing runtime preferences', async () => {
        const prefsPath = '/home/user/.godot/prefs.json';
        fsMock.existsSync.mockReturnValueOnce(true);
        fsPromisesMock.readFile.mockResolvedValueOnce(
            JSON.stringify({
                prefs_version: 4,
                projects_view_mode: 'cards',
                vs_code_path: '/legacy/code',
                installed_tools: {
                    last_scan: 1,
                    tools: [
                        {
                            name: 'VSCode',
                            path: '/legacy/code',
                            version: null,
                            verified: true,
                        },
                    ],
                },
            }),
        );
        const runtimePrefs = await getDefaultPrefs();

        await writePrefsToDisk(prefsPath, {
            ...runtimePrefs,
            installed_tools: {
                last_scan: 2,
                tools: [
                    {
                        name: 'Git',
                        path: '/usr/bin/git',
                        version: null,
                        verified: true,
                    },
                ],
            },
        });

        const writeCall = vi.mocked(fsPromisesMock.writeFile).mock.calls.at(-1);
        expect(writeCall).toBeDefined();
        const persisted = JSON.parse(writeCall?.[1] as string);
        expect(persisted).not.toHaveProperty('vs_code_path');
        expect(persisted.installed_tools.tools).toEqual([
            expect.objectContaining({ name: 'Git' }),
        ]);
    });
});

vi.mock('../json-store/atomic-json-file.adapter.js', () => ({
    AtomicJsonFileAdapter: class {
        async read(filePath: string): Promise<string | undefined> {
            return fs.existsSync(filePath)
                ? fs.promises.readFile(filePath, 'utf-8')
                : undefined;
        }
        async write(filePath: string, contents: string): Promise<void> {
            await fs.promises.writeFile(filePath, contents, 'utf-8');
        }
    },
}));

vi.mock('../mainWindow.js', () => ({ getMainWindow: () => ({}) }));
vi.mock('../i18n/index.js', () => ({ t: (key: string) => key }));
