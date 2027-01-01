import path from 'node:path';
import { expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    isDev: false,
    e2eFixtures: false,
    file: {} as { resolvePathFn?: () => string },
    createElectronApplication: vi.fn(async () => ({ status: 'redirected' })),
    showSplashscreen: vi.fn(),
    closeSplashscreen: vi.fn(),
    quit: vi.fn(),
}));

vi.mock('@mariodebono/di-electron', () => ({
    createElectronApplication: mocks.createElectronApplication,
}));
vi.mock('electron', () => ({
    app: {
        isPackaged: false,
        getAppPath: () => '/fixture/app',
        getVersion: () => '1.12.0',
        commandLine: {},
        quit: mocks.quit,
    },
    Menu: { setApplicationMenu: vi.fn() },
}));
vi.mock('electron-log/main.js', () => ({
    default: {
        transports: { file: mocks.file, console: {} },
        initialize: vi.fn(),
        debug: vi.fn(),
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
    },
}));
vi.mock('./app.module.js', () => ({ AppModule: class AppModule {} }));
vi.mock('./config/index.js', () => ({
    configuration: () => ({
        appName: 'Godot Launcher',
        isDev: mocks.isDev,
        e2eFixtures: mocks.e2eFixtures,
        startHidden: true,
        debugMode: false,
        disableSandbox: false,
        paths: {
            configDir: '/fixture/profile',
            prefsPath: '/fixture/profile/prefs.json',
        },
    }),
    setCurrentAppConfig: vi.fn(),
}));
vi.mock('./linux-credential-storage.utils.js', () => ({
    configureLinuxCredentialStorage: () => undefined,
}));
vi.mock('./pathResolver.js', () => ({
    getAppIconPath: () => '/fixture/icon.png',
    getUIPath: () => '/fixture/ui.html',
}));
vi.mock('./splashscreen/splashscreen.js', () => ({
    showSplashscreen: mocks.showSplashscreen,
    closeSplashscreen: mocks.closeSplashscreen,
}));

it('closes the splashscreen after redirecting a secondary launch', async () => {
    await import('./main.js');
    await vi.waitFor(() => {
        expect(mocks.createElectronApplication).toHaveBeenCalledWith(
            expect.any(Function),
            expect.objectContaining({ instanceMode: 'single' }),
        );
        expect(mocks.closeSplashscreen).toHaveBeenCalledOnce();
    });

    expect(mocks.quit).not.toHaveBeenCalled();
});

it.each([
    [true, '/fixture/profile'],
    [false, '/fixture/app'],
] as const)(
    'selects the development log directory with fixtures enabled = %s',
    async (fixtures, root) => {
        vi.resetModules();
        mocks.isDev = true;
        mocks.e2eFixtures = fixtures;
        try {
            await import('./main.js');
            expect(mocks.file.resolvePathFn?.()).toBe(
                path.join(root, '.debug', 'logs', 'main.log'),
            );
        } finally {
            mocks.isDev = false;
            mocks.e2eFixtures = false;
            delete mocks.file.resolvePathFn;
            vi.clearAllMocks();
            vi.resetModules();
        }
    },
);
