import { app } from 'electron';
import logger from 'electron-log/main.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppLifecycleService } from './app-lifecycle.service.js';
import {
    isTemplateExitBlocked,
    withTemplateExitBlocked,
} from './export-templates/template-exit-guard.util.js';

const mocks = vi.hoisted(() => ({
    appReadyHooks: [] as Array<{
        method: string | symbol;
        order: string;
        priority?: number;
    }>,
    ensurePreferencesStorage: vi.fn(),
    recoverTemplateStorageOnStartup: vi.fn(),
    getUserPreferences: vi.fn(),
    ipcWebContentsSend: vi.fn(),
    configureI18n: vi.fn(),
    getLocale: vi.fn(() => 'de-DE'),
    appQuit: vi.fn(),
    appOn: vi.fn(),
    appRemoveListener: vi.fn(),
    autoUpdaterOn: vi.fn(),
    autoUpdaterRemoveListener: vi.fn(),
    createEditingMenu: vi.fn(),
    createMenu: vi.fn(),
    createTray: vi.fn(),
    disposeFocusRevalidation: vi.fn(),
    getAppIconPath: vi.fn(() => '/app/icon.png'),
    setAutoStart: vi.fn(),
    setMainWindow: vi.fn(),
    setupAutoUpdate: vi.fn(),
    setupFocusRevalidation: vi.fn(),
    stopAutoUpdateChecks: vi.fn(),
    showMessageBox: vi.fn(),
}));

vi.mock('@mariodebono/di', () => ({ Injectable: () => () => undefined }));
vi.mock('@mariodebono/di-config', () => ({
    ConfigService: class ConfigService {},
}));
vi.mock('./editor-installs/installed-editor.service.js', () => ({
    InstalledEditorService: class InstalledEditorService {},
}));
vi.mock('./services/tray-availability.service.js', () => ({
    TrayAvailabilityService: class TrayAvailabilityService {},
}));
vi.mock('./tool-integration/tool-integration.service.js', () => ({
    ToolIntegrationService: class ToolIntegrationService {},
}));

vi.mock('@mariodebono/di-electron', () => {
    const hook = () => () => undefined;
    return {
        AppLaunchContext: class AppLaunchContext {},
        AppReady:
            (options: { order: string; priority?: number }) =>
            (_target: unknown, method: string | symbol) => {
                mocks.appReadyHooks.push({ method, ...options });
            },
        AppReadyOrder: {
            BeforeWindow: 'before-window',
            AfterWindow: 'after-window',
        },
        ElectronAppService: class ElectronAppService {},
        LifecycleHookOrder: { Before: 'before', After: 'after' },
        OnAppLaunch: hook,
        OnAppQuit: hook,
        OnMainWindowClose: hook,
        OnMainWindowShow: hook,
        WindowManagerService: class WindowManagerService {},
    };
});

vi.mock('@mariodebono/di-electron-i18n', () => ({
    I18nService: class I18nService {},
}));

vi.mock('electron', () => ({
    app: {
        getLoginItemSettings: vi.fn(() => ({ wasOpenedAtLogin: false })),
        getVersion: vi.fn(() => '1.10.0'),
        quit: mocks.appQuit,
        on: mocks.appOn,
        removeListener: mocks.appRemoveListener,
        setActivationPolicy: vi.fn(),
    },
    autoUpdater: {
        on: mocks.autoUpdaterOn,
        removeListener: mocks.autoUpdaterRemoveListener,
    },
    dialog: { showMessageBox: mocks.showMessageBox },
}));

vi.mock('electron-log/main.js', () => ({
    default: {
        debug: vi.fn(),
        error: vi.fn(),
        info: vi.fn(),
        log: vi.fn(),
        warn: vi.fn(),
    },
}));

vi.mock('./utils/prefs.utils.js', () => ({
    ensurePreferencesStorage: mocks.ensurePreferencesStorage,
}));
vi.mock('./export-templates/template-storage.service.js', () => ({
    recoverTemplateStorageOnStartup: mocks.recoverTemplateStorageOnStartup,
}));
vi.mock('./commands/userPreferences.js', () => ({
    getUserPreferences: mocks.getUserPreferences,
}));
vi.mock('./i18n/index.js', () => {
    const translations: Record<string, string> = {
        'common:error': 'Translated error',
        'common:buttons.ok': 'Translated OK',
    };
    return {
        configureI18n: mocks.configureI18n,
        t: vi.fn((key: string) => translations[key] ?? key),
    };
});
vi.mock('./autoUpdater.js', () => ({
    setupAutoUpdate: mocks.setupAutoUpdate,
    stopAutoUpdateChecks: mocks.stopAutoUpdateChecks,
}));
vi.mock('./helpers/menu.helper.js', () => ({
    createEditingMenu: mocks.createEditingMenu,
    createMenu: mocks.createMenu,
}));
vi.mock('./helpers/revalidate.helper.js', () => ({
    setupFocusRevalidation: mocks.setupFocusRevalidation,
}));
vi.mock('./helpers/tray.helper.js', () => ({
    createTray: mocks.createTray,
}));
vi.mock('./mainWindow.js', () => ({
    setMainWindow: mocks.setMainWindow,
}));
vi.mock('./pathResolver.js', () => ({
    getAppIconPath: mocks.getAppIconPath,
}));
vi.mock('./projects/projects.service.js', () => ({
    ProjectsService: class ProjectsService {},
}));
vi.mock('./utils/platform.utils.js', () => ({
    setAutoStart: mocks.setAutoStart,
}));
vi.mock('./utils.js', () => ({
    ipcWebContentsSend: mocks.ipcWebContentsSend,
}));

describe('AppLifecycleService', () => {
    const defaultPreferences = {
        language: 'system',
        auto_start: false,
        start_in_tray: false,
        auto_check_updates: false,
        receive_beta_updates: false,
        skipped_app_update_version: '',
        first_run: false,
    };

    const onActivate = vi.fn();
    const offActivate = vi.fn();
    const configService = {
        getAll: vi.fn(() => ({
            isDev: false,
            startHidden: false,
            e2eFixtures: false,
        })),
    };
    const electronAppService = {
        getLocale: mocks.getLocale,
        setDockIcon: vi.fn(),
        hideDock: vi.fn(),
        showDock: vi.fn().mockResolvedValue(undefined),
        offActivate,
        onActivate,
        quit: vi.fn(),
        setHideOnClose: vi.fn(),
    };
    const mainWindow = {
        hide: vi.fn(),
        webContents: {},
        on: vi.fn(),
        setIcon: vi.fn(),
    };
    const windowManager = {
        getMainWindow: vi.fn(() => mainWindow),
        revealMainWindow: vi.fn(() => mainWindow),
    };
    const i18nService = {
        getSystemLocale: vi.fn(() => 'en'),
        setLocale: vi.fn(),
    };
    const installedEditorService = {
        revalidateInstalledEditors: vi.fn(),
        getCommandLineAliases: vi.fn(async () => ({ aliases: [] })),
        refreshInstalledEditorHealth: vi.fn(),
    };
    const toolIntegrationService = {
        refreshAll: vi.fn(),
    };
    const trayAvailabilityService = {
        isAvailable: vi.fn(async () => true),
    };
    const projectsService = {
        checkAllProjectsValid: vi.fn(),
        getProjectsDetails: vi.fn(),
        launchProject: vi.fn(),
        refreshProjectHealth: vi.fn(),
    };

    function createService() {
        return new AppLifecycleService(
            configService as never,
            electronAppService as never,
            windowManager as never,
            i18nService as never,
            installedEditorService as never,
            toolIntegrationService as never,
            trayAvailabilityService as never,
            projectsService as never,
        );
    }

    function getRegisteredListener(
        listenerMock: typeof mocks.appOn,
        event: string,
    ): (...args: unknown[]) => void {
        const listener = listenerMock.mock.calls.find(
            ([registeredEvent]) => registeredEvent === event,
        )?.[1];

        expect(listener).toBeTypeOf('function');
        return listener as (...args: unknown[]) => void;
    }

    async function initializeLifecycle(service: AppLifecycleService) {
        await service.afterWindowReady();
        return {
            appBeforeQuit: getRegisteredListener(mocks.appOn, 'before-quit'),
            updaterBeforeQuit: getRegisteredListener(
                mocks.autoUpdaterOn,
                'before-quit-for-update',
            ),
            windowClosed: getRegisteredListener(mainWindow.on, 'closed'),
        };
    }

    beforeEach(() => {
        vi.clearAllMocks();
        mocks.recoverTemplateStorageOnStartup.mockResolvedValue(undefined);
        configService.getAll.mockReturnValue({
            isDev: false,
            startHidden: false,
            e2eFixtures: false,
        });
        mocks.getUserPreferences.mockResolvedValue({ ...defaultPreferences });
        projectsService.checkAllProjectsValid.mockResolvedValue([]);
        projectsService.getProjectsDetails.mockResolvedValue([]);
        projectsService.launchProject.mockResolvedValue({ launched: true });
        mocks.showMessageBox.mockResolvedValue({ response: 0 });
        toolIntegrationService.refreshAll.mockResolvedValue([]);
        installedEditorService.revalidateInstalledEditors.mockResolvedValue([]);
        mocks.setupFocusRevalidation.mockReturnValue(
            mocks.disposeFocusRevalidation,
        );
        trayAvailabilityService.isAvailable.mockResolvedValue(true);
    });

    it('owns the Electron activation subscription', () => {
        const service = createService();

        service.onModuleInit();
        service.onModuleDestroy();

        expect(mocks.configureI18n).toHaveBeenCalledWith(i18nService);
        expect(onActivate).toHaveBeenCalledOnce();
        expect(offActivate).toHaveBeenCalledOnce();
        expect(offActivate).toHaveBeenCalledWith(onActivate.mock.calls[0]?.[0]);
    });

    it('runs template storage recovery before other pre-window hooks', async () => {
        const recoveryHook = mocks.appReadyHooks.find(
            ({ method }) => method === 'recoverTemplateStorage',
        );
        const projectHook = mocks.appReadyHooks.find(
            ({ method }) => method === 'beforeWindowReady',
        );
        expect(recoveryHook?.order).toBe('before-window');
        expect(recoveryHook?.priority).toBeLessThan(projectHook?.priority ?? 0);

        let finishRecovery: (() => void) | undefined;
        mocks.recoverTemplateStorageOnStartup.mockReturnValue(
            new Promise<void>((resolve) => {
                finishRecovery = resolve;
            }),
        );
        const service = createService();
        let settled = false;
        const pending = service.recoverTemplateStorage().then(() => {
            settled = true;
        });
        await Promise.resolve();
        expect(settled).toBe(false);
        expect(isTemplateExitBlocked()).toBe(true);

        finishRecovery?.();
        await pending;
        expect(isTemplateExitBlocked()).toBe(false);
        await service.beforeWindowReady();
        expect(mocks.recoverTemplateStorageOnStartup).toHaveBeenCalledOnce();
        expect(projectsService.checkAllProjectsValid).toHaveBeenCalledOnce();
        expect(
            installedEditorService.getCommandLineAliases,
        ).toHaveBeenCalledOnce();
    });

    it('logs a recovery failure without blocking the project checks or logging paths', async () => {
        mocks.recoverTemplateStorageOnStartup.mockRejectedValue(
            new Error('/private/template-location'),
        );
        const service = createService();

        await service.recoverTemplateStorage();
        await service.beforeWindowReady();

        expect(logger.warn).toHaveBeenCalledWith(
            expect.stringMatching(/Export template storage requires recovery/),
        );
        expect(logger.warn).not.toHaveBeenCalledWith(
            expect.stringContaining('/private/template-location'),
        );
        expect(projectsService.checkAllProjectsValid).toHaveBeenCalledOnce();
        expect(
            installedEditorService.getCommandLineAliases,
        ).toHaveBeenCalledOnce();
    });

    it('applies the Electron system locale before startup checks', async () => {
        const service = createService();

        await service.beforeWindowReady();

        expect(mocks.ensurePreferencesStorage).toHaveBeenCalledOnce();
        expect(i18nService.setLocale).toHaveBeenCalledWith('de-DE');
        expect(projectsService.checkAllProjectsValid).toHaveBeenCalledOnce();
        expect(
            installedEditorService.getCommandLineAliases,
        ).toHaveBeenCalledOnce();
        expect(
            installedEditorService.revalidateInstalledEditors,
        ).toHaveBeenCalledOnce();
    });

    it('starts tool refresh before project checks without blocking startup', async () => {
        let resolveRefresh: (() => void) | undefined;
        toolIntegrationService.refreshAll.mockReturnValue(
            new Promise<void>((resolve) => {
                resolveRefresh = resolve;
            }),
        );
        const service = createService();

        await service.beforeWindowReady();

        expect(toolIntegrationService.refreshAll).toHaveBeenCalledOnce();
        expect(
            toolIntegrationService.refreshAll.mock.invocationCallOrder[0],
        ).toBeLessThan(
            projectsService.checkAllProjectsValid.mock.invocationCallOrder[0],
        );
        resolveRefresh?.();
    });

    it('applies a stored concrete locale', async () => {
        mocks.getUserPreferences.mockResolvedValue({ language: 'pt-BR' });
        const service = createService();

        await service.beforeWindowReady();

        expect(i18nService.setLocale).toHaveBeenCalledWith('pt-BR');
    });

    it('reveals a regular launch only after the renderer is ready', async () => {
        const service = createService();

        await initializeLifecycle(service);

        expect(mocks.setAutoStart).toHaveBeenCalledWith(false, false);
        expect(mocks.setupAutoUpdate).toHaveBeenCalledOnce();
        expect(mocks.setupFocusRevalidation).toHaveBeenCalledWith(
            mainWindow,
            expect.any(Function),
            expect.any(Function),
        );
        expect(windowManager.revealMainWindow).not.toHaveBeenCalled();

        service.revealInitialWindow();
        service.revealInitialWindow();

        expect(windowManager.revealMainWindow).toHaveBeenCalledOnce();
    });

    it('uses quick project and editor health checks on focus', async () => {
        const service = createService();

        await initializeLifecycle(service);
        const refreshEditors = mocks.setupFocusRevalidation.mock.calls[0]?.[1];
        const refreshProjects = mocks.setupFocusRevalidation.mock.calls[0]?.[2];

        await refreshEditors?.();
        await refreshProjects?.();

        expect(
            installedEditorService.refreshInstalledEditorHealth,
        ).toHaveBeenCalledOnce();
        expect(projectsService.refreshProjectHealth).toHaveBeenCalledOnce();
        expect(projectsService.checkAllProjectsValid).not.toHaveBeenCalled();
    });

    it('installs native editing commands in a production window', async () => {
        const service = createService();

        await initializeLifecycle(service);

        expect(mocks.createEditingMenu).toHaveBeenCalledOnce();
        expect(mocks.createMenu).not.toHaveBeenCalled();
    });

    it('does not install focus revalidation for E2E fixtures', async () => {
        configService.getAll.mockReturnValue({
            isDev: false,
            startHidden: false,
            e2eFixtures: true,
        });
        const service = createService();

        await initializeLifecycle(service);

        expect(mocks.setupFocusRevalidation).not.toHaveBeenCalled();
    });

    it('does not change login items or start updates for E2E fixtures', async () => {
        configService.getAll.mockReturnValue({
            isDev: false,
            startHidden: false,
            e2eFixtures: true,
        });
        const service = createService();

        await initializeLifecycle(service);

        expect(mocks.setAutoStart).not.toHaveBeenCalled();
        expect(mocks.setupAutoUpdate).not.toHaveBeenCalled();
    });

    it('keeps a hidden launch hidden after the renderer is ready', async () => {
        configService.getAll.mockReturnValue({
            isDev: false,
            startHidden: true,
            e2eFixtures: false,
        });
        const service = createService();

        await initializeLifecycle(service);
        service.revealInitialWindow();

        expect(mainWindow.hide).toHaveBeenCalledOnce();
        expect(windowManager.revealMainWindow).not.toHaveBeenCalled();
    });

    it('reveals a hidden Linux launch when the tray is unavailable', async () => {
        configService.getAll.mockReturnValue({
            isDev: false,
            startHidden: true,
            e2eFixtures: false,
        });
        trayAvailabilityService.isAvailable.mockResolvedValue(false);
        const service = createService();

        await initializeLifecycle(service);
        service.revealInitialWindow();

        expect(mainWindow.hide).not.toHaveBeenCalled();
        expect(windowManager.revealMainWindow).toHaveBeenCalledOnce();
    });

    it('quits when the window closes during onboarding', async () => {
        mocks.getUserPreferences.mockResolvedValue({
            ...defaultPreferences,
            first_run: true,
        });
        const service = createService();
        await initializeLifecycle(service);
        await service.onMainWindowClose();
        expect(electronAppService.quit).toHaveBeenCalledOnce();
    });

    it('lets the framework quit on close when the tray is unavailable', async () => {
        trayAvailabilityService.isAvailable.mockResolvedValue(false);
        const service = createService();

        await initializeLifecycle(service);
        await service.onMainWindowClose();

        expect(electronAppService.setHideOnClose).toHaveBeenCalledWith(false);
        expect(logger.info).toHaveBeenCalledWith(
            'System tray is unavailable; quitting when the main window closes',
        );
        expect(electronAppService.quit).not.toHaveBeenCalled();
    });

    it.each([undefined, true])(
        'hides to the tray on close when close_window_to_tray is %s',
        async (closeWindowToTray) => {
            mocks.getUserPreferences.mockResolvedValue({
                ...defaultPreferences,
                close_window_to_tray: closeWindowToTray,
            });
            const service = createService();

            await initializeLifecycle(service);
            await service.onMainWindowClose();

            expect(electronAppService.setHideOnClose).toHaveBeenCalledWith(
                true,
            );
            expect(electronAppService.quit).not.toHaveBeenCalled();
        },
    );

    it('lets the framework quit on close when close to tray is disabled', async () => {
        mocks.getUserPreferences.mockResolvedValue({
            ...defaultPreferences,
            close_window_to_tray: false,
        });
        const service = createService();

        await initializeLifecycle(service);
        await service.onMainWindowClose();

        expect(electronAppService.setHideOnClose).toHaveBeenCalledOnce();
        expect(electronAppService.setHideOnClose).toHaveBeenCalledWith(false);
        expect(logger.debug).toHaveBeenCalledWith(
            'Close to tray is disabled; quitting when the main window closes',
        );
        expect(logger.info).not.toHaveBeenCalledWith(
            'System tray is unavailable; quitting when the main window closes',
        );
        expect(electronAppService.quit).not.toHaveBeenCalled();
    });

    it('routes tray launches through the code editor aware project command', async () => {
        const service = createService();
        const project = { path: '/projects/demo' };

        await initializeLifecycle(service);

        expect(mocks.createTray).toHaveBeenCalledWith(
            mainWindow,
            expect.any(Function),
            expect.any(Function),
            expect.any(Function),
        );
        const launchFromTray = mocks.createTray.mock.calls[0]?.[1] as (
            selectedProject: typeof project,
        ) => Promise<void>;

        await launchFromTray(project);

        expect(projectsService.launchProject).toHaveBeenCalledWith(project);
        expect(windowManager.revealMainWindow).not.toHaveBeenCalled();
        expect(mocks.showMessageBox).not.toHaveBeenCalled();
    });

    it.each(['darwin', 'win32', 'linux'] as const)(
        'reveals the launcher and reports a tray launch failure on %s',
        async (platform) => {
            const descriptor = Object.getOwnPropertyDescriptor(
                process,
                'platform',
            );
            Object.defineProperty(process, 'platform', {
                configurable: true,
                value: platform,
            });
            try {
                const service = createService();
                const project = { path: '/projects/demo' };
                projectsService.launchProject.mockRejectedValue(
                    new Error('Translated terminal launch failure'),
                );
                await initializeLifecycle(service);
                electronAppService.showDock.mockClear();
                vi.mocked(app.setActivationPolicy).mockClear();
                const launchFromTray = mocks.createTray.mock.calls[0][1] as (
                    selectedProject: typeof project,
                ) => Promise<void>;

                await expect(launchFromTray(project)).resolves.toBeUndefined();

                expect(
                    projectsService.launchProject,
                ).toHaveBeenCalledExactlyOnceWith(project);
                expect(windowManager.revealMainWindow).toHaveBeenCalledOnce();
                expect(mocks.showMessageBox).toHaveBeenCalledExactlyOnceWith(
                    mainWindow,
                    {
                        type: 'error',
                        title: 'Translated error',
                        message: 'Translated terminal launch failure',
                        buttons: ['Translated OK'],
                    },
                );
                expect(
                    windowManager.revealMainWindow.mock.invocationCallOrder[0],
                ).toBeLessThan(
                    mocks.showMessageBox.mock.invocationCallOrder[0],
                );
                expect(mocks.ipcWebContentsSend).not.toHaveBeenCalled();
                if (platform === 'darwin') {
                    expect(electronAppService.showDock).toHaveBeenCalledOnce();
                    expect(app.setActivationPolicy).toHaveBeenCalledWith(
                        'regular',
                    );
                } else {
                    expect(electronAppService.showDock).not.toHaveBeenCalled();
                    expect(app.setActivationPolicy).not.toHaveBeenCalled();
                }
            } finally {
                if (descriptor)
                    Object.defineProperty(process, 'platform', descriptor);
            }
        },
    );

    it('uses a translated fallback when a tray launch fails without an error message', async () => {
        const service = createService();
        projectsService.launchProject.mockRejectedValue(null);
        await initializeLifecycle(service);
        const launchFromTray = mocks.createTray.mock.calls[0][1] as (
            project: unknown,
        ) => Promise<void>;
        await expect(
            launchFromTray({ path: '/projects/demo' }),
        ).resolves.toBeUndefined();
        expect(mocks.showMessageBox).toHaveBeenCalledWith(
            mainWindow,
            expect.objectContaining({ message: 'Translated error' }),
        );
    });

    it('handles a rejected error dialog without leaving an unhandled tray callback', async () => {
        const service = createService();
        projectsService.launchProject.mockRejectedValue(
            new Error('Launch failed'),
        );
        mocks.showMessageBox.mockRejectedValue(new Error('Window closed'));
        await initializeLifecycle(service);
        const launchFromTray = mocks.createTray.mock.calls[0][1] as (
            project: unknown,
        ) => Promise<void>;
        await expect(
            launchFromTray({ path: '/projects/demo' }),
        ).resolves.toBeUndefined();
        expect(windowManager.revealMainWindow).toHaveBeenCalledOnce();
        expect(logger.error).toHaveBeenCalledWith(
            'Failed to show tray launch error',
            expect.any(Error),
        );
    });

    it('routes tray show requests through the standard window reveal path', async () => {
        const service = createService();

        await initializeLifecycle(service);
        const showFromTray = mocks.createTray.mock.calls[0]?.[2] as () => void;

        showFromTray();

        expect(windowManager.revealMainWindow).toHaveBeenCalledOnce();
    });

    it('routes tray project reads through the project service', async () => {
        const service = createService();

        await initializeLifecycle(service);
        const listProjects = mocks.createTray.mock
            .calls[0]?.[3] as () => Promise<unknown[]>;

        await listProjects();

        expect(projectsService.getProjectsDetails).toHaveBeenCalledOnce();
    });

    it('reveals the window and forwards unavailable tray launches to the renderer', async () => {
        const service = createService();
        const project = { path: '/projects/demo' };
        const result = {
            launched: false,
            reason: 'code_editor_unavailable',
            integration: {
                id: 'vscode',
                displayName: 'Visual Studio Code',
                capabilities: { dotnet: true },
            },
        };
        projectsService.launchProject.mockResolvedValue(result);

        await initializeLifecycle(service);
        const launchFromTray = mocks.createTray.mock.calls[0]?.[1] as (
            selectedProject: typeof project,
        ) => Promise<void>;

        await launchFromTray(project);

        expect(windowManager.revealMainWindow).toHaveBeenCalledOnce();
        expect(mocks.ipcWebContentsSend).toHaveBeenCalledWith(
            'project-launch-code-editor-warning',
            mainWindow.webContents,
            { project, result },
        );
        expect(mocks.showMessageBox).not.toHaveBeenCalled();
    });

    it('requests a framework quit when the updater event precedes app.before-quit', async () => {
        const service = createService();
        const { appBeforeQuit, updaterBeforeQuit, windowClosed } =
            await initializeLifecycle(service);

        electronAppService.quit.mockImplementationOnce(() => {
            expect(mocks.stopAutoUpdateChecks).toHaveBeenCalledOnce();
            expect(mocks.disposeFocusRevalidation).toHaveBeenCalledOnce();
        });

        updaterBeforeQuit();
        updaterBeforeQuit();

        expect(mocks.stopAutoUpdateChecks).toHaveBeenCalledOnce();
        expect(mocks.disposeFocusRevalidation).toHaveBeenCalledOnce();
        expect(electronAppService.quit).toHaveBeenCalledOnce();
        expect(mocks.appQuit).not.toHaveBeenCalled();

        await service.onMainWindowClose();
        expect(mocks.getUserPreferences).toHaveBeenCalledOnce();
        expect(mocks.appQuit).not.toHaveBeenCalled();

        appBeforeQuit({ defaultPrevented: false });
        windowClosed();
        service.onAppQuit();

        expect(mocks.stopAutoUpdateChecks).toHaveBeenCalledOnce();
        expect(mocks.disposeFocusRevalidation).toHaveBeenCalledOnce();
        expect(electronAppService.quit).toHaveBeenCalledOnce();
        expect(mocks.autoUpdaterRemoveListener).toHaveBeenCalledWith(
            'before-quit-for-update',
            updaterBeforeQuit,
        );
        expect(mocks.appRemoveListener).toHaveBeenCalledWith(
            'before-quit',
            appBeforeQuit,
        );
    });

    it('keeps services running during a held quit and an updater exit until a new exit is allowed', async () => {
        const service = createService();
        const { appBeforeQuit, updaterBeforeQuit } =
            await initializeLifecycle(service);

        appBeforeQuit({ defaultPrevented: true });
        await withTemplateExitBlocked(async () => {
            appBeforeQuit({ defaultPrevented: false });
            updaterBeforeQuit();
            expect(mocks.stopAutoUpdateChecks).not.toHaveBeenCalled();
            expect(mocks.disposeFocusRevalidation).not.toHaveBeenCalled();
            expect(electronAppService.quit).not.toHaveBeenCalled();
        });

        appBeforeQuit({ defaultPrevented: false });
        expect(mocks.stopAutoUpdateChecks).toHaveBeenCalledOnce();
        expect(mocks.disposeFocusRevalidation).toHaveBeenCalledOnce();
    });

    it('cleans up once during a regular quit', async () => {
        const service = createService();
        const { appBeforeQuit, updaterBeforeQuit, windowClosed } =
            await initializeLifecycle(service);

        appBeforeQuit({ defaultPrevented: false });
        await service.onMainWindowClose();
        service.onAppQuit();
        windowClosed();

        expect(mocks.stopAutoUpdateChecks).toHaveBeenCalledOnce();
        expect(mocks.disposeFocusRevalidation).toHaveBeenCalledOnce();
        expect(electronAppService.quit).not.toHaveBeenCalled();
        expect(mocks.appQuit).not.toHaveBeenCalled();
        expect(mocks.autoUpdaterRemoveListener).toHaveBeenCalledWith(
            'before-quit-for-update',
            updaterBeforeQuit,
        );
        expect(mocks.appRemoveListener).toHaveBeenCalledWith(
            'before-quit',
            appBeforeQuit,
        );
    });
});
