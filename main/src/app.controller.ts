// biome-ignore lint/style/useImportType: Required for DI constructor metadata
import {
    BridgeController,
    createIpcHandleTyped,
    ElectronAppService,
} from '@mariodebono/di-electron';
// biome-ignore lint/style/useImportType: Required for DI constructor metadata
import { I18nService } from '@mariodebono/di-electron-i18n';
import type {
    AppBridge,
    AppFileFilter,
    AppOpenDialogProperty,
    CheckForUpdatesOptions,
    CustomEngineManifest,
    EditorLaunchVariable,
    LinuxCredentialStorageStatus,
    ProjectLaunchArgument,
    ShellFolderTarget,
    UserPreferences,
} from '@shared/contracts';
import { app, safeStorage } from 'electron';
import semver from 'semver';
// biome-ignore lint/style/useImportType: Required for DI constructor metadata
import { AppLifecycleService } from './app-lifecycle.service.js';
import {
    changeBetaChannel,
    checkForUpdates,
    downloadAppUpdate,
    installUpdateAndRestart,
} from './autoUpdater.js';
import {
    ensureDirectory,
    fileExists,
    pathExists,
} from './commands/fileSystem.js';
import {
    getAvailablePrereleases,
    getAvailableReleases,
} from './commands/releases.js';
import {
    openDirectoryDialog,
    openFileDialog,
    openShellFolder,
} from './commands/shellFolders.js';
import {
    getUserPreferences,
    setEditorLaunchArguments,
    setEditorLaunchEnvironment,
    setUserPreferences,
} from './commands/userPreferences.js';
import { getCurrentAppConfig } from './config/index.js';
// biome-ignore lint/style/useImportType: Required for DI constructor metadata
import { EditorCatalogService } from './editor-catalog/editor-catalog.service.js';
import { createMenu } from './helpers/menu.helper.js';
import { getLinuxCredentialStorageStatus } from './linux-credential-storage.utils.js';
// biome-ignore lint/style/useImportType: Required for DI constructor metadata
import { TrayAvailabilityService } from './services/tray-availability.service.js';
import { closeSplashscreen } from './splashscreen/splashscreen.js';
import { createCustomEngineManifest } from './utils/customEngineManifest.utils.js';
import { setAutoStart } from './utils/platform.utils.js';
import { setAutoCheckUpdates } from './utils/prefs.utils.js';
import { isDev } from './utils.js';

const AppHandler = createIpcHandleTyped<AppBridge>();

@BridgeController({ namespace: 'app' })
export class AppController implements AppBridge {
    private clearReleaseCachePromise: Promise<void> | null = null;

    /**
     * Creates the application bridge controller.
     *
     * @param i18nService - Main-process localization service.
     * @param appLifecycleService - Application lifecycle coordinator.
     * @param trayAvailabilityService - System tray availability service.
     * @param editorCatalog - Active editor catalogue and safe rebuild operations.
     * @param electronAppService - Native application operations.
     */
    constructor(
        private readonly i18nService: I18nService,
        private readonly appLifecycleService: AppLifecycleService,
        private readonly trayAvailabilityService: TrayAvailabilityService,
        private readonly editorCatalog: EditorCatalogService,
        private readonly electronAppService: ElectronAppService,
    ) {}
    @AppHandler('getUserPreferences')
    getUserPreferences() {
        return getUserPreferences();
    }

    /**
     * Returns the active Linux credential-storage status after Electron readiness.
     *
     * @returns The Linux status, or null on other platforms.
     */
    @AppHandler('getCredentialStorageStatus')
    async getCredentialStorageStatus(): Promise<LinuxCredentialStorageStatus | null> {
        if (!app.isReady()) {
            throw new Error(
                'Credential storage status is unavailable before Electron is ready',
            );
        }
        return getLinuxCredentialStorageStatus(safeStorage);
    }

    @AppHandler('getOnboardingRecommendedLocations')
    async getOnboardingRecommendedLocations() {
        const { dataDir, projectDir } = getCurrentAppConfig().paths;
        return {
            projectsLocation: projectDir,
            editorLocation: dataDir,
        };
    }

    @AppHandler('setUserPreferences')
    setUserPreferences(prefs: UserPreferences) {
        return setUserPreferences(prefs);
    }

    /** Saves the default Godot editor arguments.
     * @param rows - Ordered argument rows.
     */
    @AppHandler('setEditorLaunchArguments')
    setEditorLaunchArguments(rows: ProjectLaunchArgument[]) {
        return setEditorLaunchArguments(rows);
    }

    /** Saves the default Godot editor environment.
     * @param rows - Default environment variables.
     */
    @AppHandler('setEditorLaunchEnvironment')
    setEditorLaunchEnvironment(rows: EditorLaunchVariable[]) {
        return setEditorLaunchEnvironment(rows);
    }

    @AppHandler('setAutoStart')
    setAutoStart(autoStart: boolean, hidden: boolean) {
        return setAutoStart(autoStart, hidden);
    }

    @AppHandler('setAutoCheckUpdates')
    setAutoCheckUpdates(enabled: boolean) {
        return setAutoCheckUpdates(enabled);
    }

    /**
     * Saves the beta preference only when the selected update is not busy.
     *
     * @param enabled - Whether prerelease updates should be offered.
     * @returns The preference that remains active after the attempted change.
     */
    @AppHandler('setReceiveBetaUpdates')
    async setReceiveBetaUpdates(enabled: boolean): Promise<boolean> {
        const prefs = await getUserPreferences();
        const applied = await changeBetaChannel(enabled, () =>
            setUserPreferences({ ...prefs, receive_beta_updates: enabled }),
        );
        return applied ? enabled : (prefs.receive_beta_updates ?? false);
    }

    /** Opens the native file picker.
     * @param defaultPath - Starting path.
     * @param title - Dialog title.
     * @param filters - File types to display.
     * @param properties - Selection options.
     */
    @AppHandler('openFileDialog')
    openFileDialog(
        defaultPath: string,
        title: string,
        filters?: AppFileFilter[],
        properties?: AppOpenDialogProperty[],
    ) {
        return openFileDialog(
            this.electronAppService,
            defaultPath,
            title,
            filters,
            properties,
        );
    }

    /** Opens the native directory picker.
     * @param defaultPath - Preferred starting directory.
     * @param title - Dialog title.
     * @param filters - File types to display.
     * @param properties - Selection options.
     */
    @AppHandler('openDirectoryDialog')
    openDirectoryDialog(
        defaultPath: string,
        title: string,
        filters?: AppFileFilter[],
        properties?: AppOpenDialogProperty[],
    ) {
        return openDirectoryDialog(
            this.electronAppService,
            defaultPath,
            title,
            filters,
            properties,
        );
    }

    /** Opens a path or a launcher folder using the active application paths.
     * @param target - File system path or named launcher folder.
     */
    @AppHandler('openShellFolder')
    openShellFolder(target: ShellFolderTarget) {
        return openShellFolder(this.electronAppService, target);
    }

    /** Opens a URL in the default browser.
     * @param url - URL to open.
     */
    @AppHandler('openExternal')
    async openExternal(url: string): Promise<void> {
        await this.electronAppService.openExternal(url);
    }

    @AppHandler('pathExists')
    pathExists(pathToCheck: string) {
        return pathExists(pathToCheck);
    }

    @AppHandler('fileExists')
    fileExists(pathToCheck: string) {
        return fileExists(pathToCheck);
    }

    @AppHandler('ensureDirectory')
    ensureDirectory(pathToCheck: string) {
        return ensureDirectory(pathToCheck);
    }

    @AppHandler('getAvailableReleases')
    getAvailableReleases() {
        return getAvailableReleases();
    }

    @AppHandler('getAvailablePrereleases')
    getAvailablePrereleases() {
        return getAvailablePrereleases();
    }

    @AppHandler('createCustomEngineManifest')
    createCustomEngineManifest(
        outputDirectory: string,
        manifest: CustomEngineManifest,
    ) {
        return createCustomEngineManifest(outputDirectory, manifest);
    }

    /** Rebuilds the active catalogue while sharing repeated Settings requests. */
    @AppHandler('clearReleaseCache')
    clearReleaseCache(): Promise<void> {
        if (!this.clearReleaseCachePromise) {
            this.clearReleaseCachePromise = this.editorCatalog
                .rebuildCatalog()
                .finally(() => {
                    this.clearReleaseCachePromise = null;
                });
        }
        return this.clearReleaseCachePromise;
    }

    @AppHandler('getPlatform')
    async getPlatform(): Promise<string> {
        return getCurrentAppConfig().e2eFixtures ? 'win32' : process.platform;
    }

    @AppHandler('getTrayAvailability')
    getTrayAvailability() {
        return this.trayAvailabilityService.isAvailable();
    }

    @AppHandler('getAppVersion')
    async getAppVersion(): Promise<string> {
        return app.getVersion();
    }

    /** Relaunches the application and exits the current process. */
    @AppHandler('relaunchApp')
    async relaunchApp(): Promise<void> {
        app.relaunch();
        this.electronAppService.exit();
    }

    @AppHandler('installUpdateAndRestart')
    async installUpdateAndRestart(): Promise<void> {
        installUpdateAndRestart();
    }

    @AppHandler('downloadAppUpdate')
    downloadAppUpdate() {
        return downloadAppUpdate();
    }

    @AppHandler('skipAppUpdate')
    async skipAppUpdate(version: string): Promise<string> {
        const prefs = await getUserPreferences();
        await setUserPreferences({
            ...prefs,
            skipped_app_update_version: version,
        });
        return version;
    }

    @AppHandler('unskipAppUpdate')
    async unskipAppUpdate(): Promise<void> {
        const prefs = await getUserPreferences();
        if (typeof prefs.skipped_app_update_version === 'undefined') {
            return;
        }
        const updatedPrefs: UserPreferences = { ...prefs };
        delete updatedPrefs.skipped_app_update_version;
        await setUserPreferences(updatedPrefs);
    }

    @AppHandler('checkForUpdates')
    async checkForUpdates(options?: CheckForUpdatesOptions) {
        const prefs = await getUserPreferences();
        const skippedVersion = prefs.skipped_app_update_version;
        const result = await checkForUpdates({
            ignoreSkippedVersion: options?.ignoreSkippedVersion ?? false,
            skippedVersion,
        });

        if (
            skippedVersion &&
            result.version &&
            result.version !== skippedVersion &&
            isNewerVersion(result.version, skippedVersion)
        ) {
            const updatedPrefs: UserPreferences = { ...prefs };
            delete updatedPrefs.skipped_app_update_version;
            await setUserPreferences(updatedPrefs);
        }

        return result;
    }

    /** Applies and saves the selected language.
     * @param lang - Language preference or system default.
     */
    @AppHandler('changeLanguage')
    async changeLanguage(lang: string): Promise<string> {
        const preference = normalizeLocalePreference(lang);
        const runtimeLocale =
            preference === 'system'
                ? this.electronAppService.getLocale()
                : preference;
        await this.i18nService.setLocale(runtimeLocale);

        if (isDev()) {
            createMenu(this.electronAppService);
        }

        const prefs = await getUserPreferences();
        await setUserPreferences({ ...prefs, language: preference });
        return this.i18nService.getLocale();
    }

    @AppHandler('rendererReady')
    async rendererReady(): Promise<void> {
        this.appLifecycleService.revealInitialWindow();
        closeSplashscreen();
    }
}

function normalizeLocalePreference(locale: string): string {
    return locale === 'system' ? locale : locale.trim().replace(/_/g, '-');
}

function isNewerVersion(
    candidateVersion: string,
    currentVersion: string,
): boolean {
    const normalizedCandidateVersion = normalizeVersion(candidateVersion);
    const normalizedCurrentVersion = normalizeVersion(currentVersion);
    return Boolean(
        normalizedCandidateVersion &&
            normalizedCurrentVersion &&
            semver.gt(normalizedCandidateVersion, normalizedCurrentVersion),
    );
}

function normalizeVersion(version: string): string | null {
    return semver.valid(version) ?? semver.coerce(version)?.version ?? null;
}
