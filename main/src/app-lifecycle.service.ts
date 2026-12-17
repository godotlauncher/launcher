import type { OnModuleDestroy, OnModuleInit } from '@mariodebono/di';
import { Injectable } from '@mariodebono/di';
// biome-ignore lint/style/useImportType: Required for DI constructor metadata
import { ConfigService } from '@mariodebono/di-config';
// biome-ignore lint/style/useImportType: Required for DI constructor metadata
import {
    AppLaunchContext,
    AppReady,
    AppReadyOrder,
    ElectronAppService,
    LifecycleHookOrder,
    OnAppLaunch,
    OnAppQuit,
    OnMainWindowClose,
    OnMainWindowShow,
    WindowManagerService,
} from '@mariodebono/di-electron';
// biome-ignore lint/style/useImportType: Required for DI constructor metadata
import { I18nService } from '@mariodebono/di-electron-i18n';
import { app, dialog, autoUpdater as electronAutoUpdater } from 'electron';
import logger from 'electron-log/main.js';
import { setupAutoUpdate, stopAutoUpdateChecks } from './autoUpdater.js';
import { getUserPreferences } from './commands/userPreferences.js';
import type { AppConfig } from './config/index.js';
// biome-ignore lint/style/useImportType: Required for DI constructor metadata
import { InstalledEditorService } from './editor-installs/installed-editor.service.js';
import {
    isTemplateExitBlocked,
    withTemplateExitBlocked,
} from './export-templates/template-exit-guard.util.js';
import { recoverTemplateStorageOnStartup } from './export-templates/template-storage.service.js';
import { createEditingMenu, createMenu } from './helpers/menu.helper.js';
import { setupFocusRevalidation } from './helpers/revalidate.helper.js';
import { createTray } from './helpers/tray.helper.js';
import { configureI18n, t } from './i18n/index.js';
import { setMainWindow } from './mainWindow.js';
import { getAppIconPath } from './pathResolver.js';
// biome-ignore lint/style/useImportType: Required for DI constructor metadata
import { ProjectsService } from './projects/projects.service.js';
// biome-ignore lint/style/useImportType: Required for DI constructor metadata
import { TrayAvailabilityService } from './services/tray-availability.service.js';
// biome-ignore lint/style/useImportType: Required for DI constructor metadata
import { ToolIntegrationService } from './tool-integration/tool-integration.service.js';
import { setAutoStart } from './utils/platform.utils.js';
import { ensurePreferencesStorage } from './utils/prefs.utils.js';
import { ipcWebContentsSend } from './utils.js';

@Injectable()
export class AppLifecycleService implements OnModuleInit, OnModuleDestroy {
    private disposeFocusRevalidation: (() => void) | undefined;
    private revealMainWindowOnRendererReady = false;
    private willClose = false;

    /**
     * Creates the application lifecycle coordinator.
     *
     * @param configService - Runtime application configuration.
     * @param electronAppService - Electron application lifecycle facade.
     * @param windowManager - Main-window lifecycle service.
     * @param i18nService - Main-process localization service.
     * @param installedEditorService - Installed editor lifecycle facade.
     * @param toolIntegrationService - Command-line tool lifecycle facade.
     * @param trayAvailabilityService - System tray availability service.
     * @param projectsService - Project workflow facade.
     */
    constructor(
        private readonly configService: ConfigService<AppConfig>,
        private readonly electronAppService: ElectronAppService,
        private readonly windowManager: WindowManagerService,
        private readonly i18nService: I18nService,
        private readonly installedEditorService: InstalledEditorService,
        private readonly toolIntegrationService: ToolIntegrationService,
        private readonly trayAvailabilityService: TrayAvailabilityService,
        private readonly projectsService: ProjectsService,
    ) {}

    onModuleInit(): void {
        configureI18n(this.i18nService);
        this.electronAppService.onActivate(this.handleActivate);
    }

    onModuleDestroy(): void {
        this.electronAppService.offActivate(this.handleActivate);
    }

    /** Recovers interrupted template moves after this process owns the app instance. */
    @AppReady({ order: AppReadyOrder.BeforeWindow, priority: -1000 })
    async recoverTemplateStorage(): Promise<void> {
        const startedAt = Date.now();
        try {
            await withTemplateExitBlocked(recoverTemplateStorageOnStartup);
        } catch (error) {
            const reason =
                error instanceof Error
                    ? 'code' in error && typeof error.code === 'string'
                        ? error.code
                        : error.message.startsWith('exportTemplates:')
                          ? error.message
                          : error.name
                    : 'unknown';
            logger.warn(
                `Export template storage requires recovery after ${Date.now() - startedAt} ms (${reason})`,
            );
        }
    }

    /** Validates the platform and restores preferences before window creation. */
    @AppReady({ order: AppReadyOrder.BeforeWindow })
    async beforeWindowReady(): Promise<void> {
        if (!['darwin', 'win32', 'linux'].includes(process.platform)) {
            await dialog.showMessageBox({
                type: 'error',
                title: 'Unsupported platform',
                message: 'Godot Launcher is not supported on this platform',
                detail: `Godot Launcher is not supported on ${process.platform} platform. If you want to help us support this platform, see our contribution guide.`,
                buttons: ['OK'],
            });
            this.electronAppService.quit();
            return;
        }

        await ensurePreferencesStorage();
        this.refreshToolIntegrations();

        const userPrefs = await getUserPreferences();
        const requestedLocale = userPrefs.language || 'system';
        await this.i18nService.setLocale(
            requestedLocale === 'system'
                ? this.electronAppService.getLocale()
                : requestedLocale,
        );

        logger.debug('App ready, checking projects and releases');
        await this.projectsService.checkAllProjectsValid();
        await this.installedEditorService.revalidateInstalledEditors();
        try {
            await this.installedEditorService.getCommandLineAliases();
        } catch (error) {
            logger.warn('Could not recover named terminal commands', error);
        }
    }

    /** Binds window resources and handles launches requested from the tray. */
    @AppReady({ order: AppReadyOrder.AfterWindow })
    async afterWindowReady(): Promise<void> {
        const mainWindow = this.windowManager.getMainWindow();
        if (!mainWindow) {
            throw new Error('Main window was not created');
        }

        const iconPath = getAppIconPath();
        this.electronAppService.setDockIcon(iconPath);
        mainWindow.setIcon(iconPath);
        setMainWindow(mainWindow);

        await createTray(
            mainWindow,
            async (project) => {
                try {
                    const result =
                        await this.projectsService.launchProject(project);
                    if (result.launched && result.codeEditorWarning) {
                        this.showMainWindow();
                        ipcWebContentsSend(
                            'project-code-editor-open-failed',
                            mainWindow.webContents,
                            result.codeEditorWarning,
                        );
                    }
                    if (
                        !result.launched &&
                        result.reason !== 'project_starting'
                    ) {
                        this.showMainWindow();
                        if (result.reason === 'code_editor_unavailable') {
                            ipcWebContentsSend(
                                'project-launch-code-editor-warning',
                                mainWindow.webContents,
                                { project, result },
                            );
                        } else if (
                            result.reason === 'lsp_port_busy' ||
                            result.reason === 'lsp_project_override' ||
                            result.reason === 'lsp_settings_change' ||
                            result.reason === 'lsp_default_sync_conflict'
                        ) {
                            ipcWebContentsSend(
                                'project-lsp-launch-conflict',
                                mainWindow.webContents,
                                result,
                            );
                        }
                    }
                } catch (error) {
                    logger.error('Failed to launch project from tray', error);
                    try {
                        this.showMainWindow();
                        await dialog.showMessageBox(mainWindow, {
                            type: 'error',
                            title: t('common:error'),
                            message:
                                error instanceof Error && error.message
                                    ? error.message
                                    : t('common:error'),
                            buttons: [t('common:buttons.ok')],
                        });
                    } catch (dialogError) {
                        logger.error(
                            'Failed to show tray launch error',
                            dialogError,
                        );
                    }
                }
            },
            () => this.showMainWindow(),
            () => this.projectsService.getProjectsDetails(),
        );
        if (this.config.isDev && !this.config.disableDevMenu) {
            createMenu(this.electronAppService);
        } else {
            createEditingMenu(this.electronAppService);
        }

        const prefs = await getUserPreferences();
        if (!this.config.e2eFixtures) {
            setAutoStart(prefs.auto_start, prefs.start_in_tray);
            setupAutoUpdate(
                mainWindow,
                prefs.auto_check_updates,
                60 * 60 * 1000,
                false,
                false,
                prefs.receive_beta_updates,
                async () => {
                    const latestPrefs = await getUserPreferences();
                    return {
                        skippedVersion: latestPrefs.skipped_app_update_version,
                    };
                },
            );
            this.disposeFocusRevalidation = setupFocusRevalidation(
                mainWindow,
                () =>
                    this.installedEditorService.refreshInstalledEditorHealth(),
                () => this.projectsService.refreshProjectHealth(),
            );
        }
        electronAutoUpdater.on(
            'before-quit-for-update',
            this.handleBeforeQuitForUpdate,
        );
        app.on('before-quit', this.handleBeforeQuit);
        mainWindow.on('closed', this.disposeWindowResources);

        await this.applyInitialVisibility(prefs.start_in_tray);
    }

    revealInitialWindow(): void {
        if (!this.revealMainWindowOnRendererReady) {
            return;
        }

        this.revealMainWindowOnRendererReady = false;
        this.showMainWindow();
    }

    @OnAppLaunch()
    onAppLaunch(context: AppLaunchContext): void {
        if (context.kind === 'second-instance' && this.showMainWindow()) {
            logger.debug('Second instance, showing window');
        }
    }

    /** Applies the close-to-tray preference before the main window closes. */
    @OnMainWindowClose({ order: LifecycleHookOrder.Before })
    async onMainWindowClose(): Promise<void> {
        if (this.willClose) {
            return;
        }

        const prefs = await getUserPreferences();
        const onboardingIncomplete = prefs.first_run;

        if (onboardingIncomplete) {
            logger.debug('Incomplete onboarding, quitting instead of hiding');
            this.electronAppService.quit();
            return;
        }

        const closeToTray = prefs.close_window_to_tray !== false;
        const trayAvailable = await this.trayAvailabilityService.isAvailable();
        const hideOnClose = closeToTray && trayAvailable;

        this.electronAppService.setHideOnClose(hideOnClose);

        if (hideOnClose) {
            logger.debug('Hiding window');
            this.hideDockIcon();
        } else if (!closeToTray) {
            logger.debug(
                'Close to tray is disabled; quitting when the main window closes',
            );
        } else {
            logger.info(
                'System tray is unavailable; quitting when the main window closes',
            );
        }
    }

    /** Restores the Dock and window icons when the main window appears. */
    @OnMainWindowShow({ order: LifecycleHookOrder.After })
    onMainWindowShow(): void {
        logger.debug('Showing window');
        this.showDockIcon();

        const mainWindow = this.windowManager.getMainWindow();
        if (mainWindow) {
            const iconPath = getAppIconPath();
            this.electronAppService.setDockIcon(iconPath);
            mainWindow.setIcon(iconPath);
            logger.log(`Showing Window, setting dock icon to ${iconPath}`);
        }

        this.willClose = false;
    }

    @OnAppQuit({ order: LifecycleHookOrder.Before })
    onAppQuit(): void {
        this.prepareForQuit('Quitting app');
        electronAutoUpdater.removeListener(
            'before-quit-for-update',
            this.handleBeforeQuitForUpdate,
        );
        app.removeListener('before-quit', this.handleBeforeQuit);
    }

    private readonly handleActivate = (): void => {
        logger.debug('App activated');
        this.showMainWindow();
    };

    /** Leaves services running when the framework is checking or refusing an exit.
     * @param event - Native quit request, including cancellation by an exit guard.
     */
    private readonly handleBeforeQuit = (event: Electron.Event): void => {
        if (event.defaultPrevented || isTemplateExitBlocked()) return;
        this.prepareForQuit('Quitting app');
    };

    /** Starts updater shutdown only when template work permits an exit. */
    private readonly handleBeforeQuitForUpdate = (): void => {
        if (isTemplateExitBlocked()) return;
        if (this.prepareForQuit('Quitting app to install update')) {
            this.electronAppService.quit();
        }
    };

    private readonly disposeWindowResources = (): void => {
        this.disposeFocusRevalidation?.();
        this.disposeFocusRevalidation = undefined;
    };

    private get config(): AppConfig {
        return this.configService.getAll();
    }

    /** Starts stale-aware tool discovery without delaying window creation. */
    private refreshToolIntegrations(): void {
        logger.debug('Refreshing tool integrations in background...');
        void this.toolIntegrationService.refreshAll().catch((error) => {
            logger.error('Failed to refresh tool integrations:', error);
        });
    }

    private async applyInitialVisibility(startInTray: boolean): Promise<void> {
        if (this.config.startHidden) {
            if (await this.trayAvailabilityService.isAvailable()) {
                logger.debug('Hiding window on launch with --hidden');
                this.hideMainWindow();
            } else {
                logger.info(
                    'Ignoring --hidden because the Linux system tray is unavailable',
                );
                this.revealMainWindowOnRendererReady = true;
            }
            return;
        }

        if (
            process.platform === 'darwin' &&
            app.getLoginItemSettings().wasOpenedAtLogin &&
            startInTray
        ) {
            logger.info(
                'App was opened at login with prefs.start_in_tray, hiding window',
            );
            this.hideMainWindow();
            return;
        }

        this.revealMainWindowOnRendererReady = true;
    }

    private prepareForQuit(message: string): boolean {
        if (this.willClose) {
            return false;
        }

        logger.info(message);
        stopAutoUpdateChecks();
        this.disposeWindowResources();
        this.willClose = true;
        return true;
    }

    private hideMainWindow(): void {
        this.windowManager.getMainWindow()?.hide();
        this.hideDockIcon();
    }

    private showMainWindow(): boolean {
        const mainWindow = this.windowManager.revealMainWindow();
        if (!mainWindow) {
            return false;
        }

        this.showDockIcon();
        return true;
    }

    /** Hides the macOS Dock icon while the window is hidden. */
    private hideDockIcon(): void {
        if (process.platform === 'darwin') {
            this.electronAppService.hideDock();
            app.setActivationPolicy('accessory');
        }
    }

    /** Restores the macOS Dock icon when the window is shown. */
    private showDockIcon(): void {
        if (process.platform === 'darwin') {
            app.setActivationPolicy('regular');
            void this.electronAppService.showDock();
        }
    }
}
