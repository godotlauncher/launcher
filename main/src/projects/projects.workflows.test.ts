import { EventEmitter } from 'node:events';
import path from 'node:path';
import type {
    CodeEditorId,
    GitIdentity,
    LaunchProjectOptions,
    ProjectDetails,
    RenameProjectOptions,
} from '@shared/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CodeEditorIntegrationService } from '../codeEditorIntegration/codeEditorIntegration.service.js';
import { JsonStoreConflictError } from '../json-store/json-store.types.js';
import type { TrayAvailabilityService } from '../services/tray-availability.service.js';
import type { GitService } from '../tool-integration/integrations/git/git.service.js';
import type { ProjectCreationService } from './project-creation.service.js';
import { ProjectEditorService } from './project-editor.service.js';
import { ProjectGitService } from './project-git.service.js';
import type { ProjectImportService } from './project-import.service.js';
import { ProjectLaunchService } from './project-launch.service.js';
import { ProjectsService } from './projects.service.js';
import type { ProjectsStore } from './projects.store.js';

const childProcessMocks = vi.hoisted(() => ({
    spawn: vi.fn(() => ({
        on: vi.fn(),
        unref: vi.fn(),
        stderr: null,
    })),
}));

const macTerminalMocks = vi.hoisted(() => ({
    createMacOSTerminalLaunchScript: vi.fn(),
    openMacOSTerminalLaunchScript: vi.fn(),
}));

vi.mock('./project-terminal-launch.macos.util.js', () => macTerminalMocks);

const posixTerminalMocks = vi.hoisted(() => ({
    createPosixTerminalLaunchScript: vi.fn(),
    removePosixTerminalLaunchScript: vi.fn(),
}));
const terminals = vi.hoisted(() => ({ launchEditorScript: vi.fn() }));
vi.mock('./project-terminal-launch.posix.util.js', () => posixTerminalMocks);
vi.mock(
    '../tool-integration/integrations/terminal/terminal.service.js',
    () => ({ TerminalService: class {} }),
);

const windowsTerminalMocks = vi.hoisted(() => ({
    launchWindowsTerminal: vi.fn(),
}));
vi.mock(
    './project-terminal-launch.windows.util.js',
    () => windowsTerminalMocks,
);

const checksMocks = vi.hoisted(() => ({
    checkProjectHealth: vi.fn(async (project: ProjectDetails) => project),
    hasProjectHealthChanged: vi.fn(() => false),
}));

const templateMocks = vi.hoisted(() => ({
    areTemplatesMutating: vi.fn(() => false),
    connectProjectTemplates: vi.fn(async () => undefined),
}));

vi.mock('../export-templates/template-files.util.js', () => ({
    areTemplatesMutating: templateMocks.areTemplatesMutating,
}));
vi.mock('../export-templates/template-runtime.util.js', () => ({
    connectProjectTemplates: templateMocks.connectProjectTemplates,
}));

vi.mock('../checks.js', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../checks.js')>()),
    checkProjectHealth: checksMocks.checkProjectHealth,
    hasProjectHealthChanged: checksMocks.hasProjectHealthChanged,
}));

vi.mock('node:child_process', () => ({
    spawn: childProcessMocks.spawn,
}));

const fsMocks = vi.hoisted(() => ({
    existsSync: vi.fn(),
    stat: vi.fn(),
}));

vi.mock('node:fs/promises', async (importOriginal) => ({
    ...(await importOriginal<typeof import('node:fs/promises')>()),
    stat: fsMocks.stat,
}));

vi.mock('node:fs', () => ({
    existsSync: fsMocks.existsSync,
    default: {
        existsSync: fsMocks.existsSync,
    },
}));

const platformMocks = vi.hoisted(() => ({
    getDefaultDirs: vi.fn(),
}));

vi.mock('../utils/platform.utils.js', () => platformMocks);

const projectUtilsMocks = vi.hoisted(() => ({
    getProjectsSnapshot: vi.fn(),
    getStoredProjectsList: vi.fn(),
    removeProjectFromList: vi.fn(),
    storeProjectsList: vi.fn(),
}));

const godotUtilsMocks = vi.hoisted(() => ({
    removeProjectEditor: vi.fn(),
    getProjectDefinition: vi.fn(),
    DEFAULT_PROJECT_DEFINITION: new Map(),
}));

vi.mock('../utils/godot.utils.js', () => godotUtilsMocks);

const godotProjectMocks = vi.hoisted(() => ({
    readGodotProjectName: vi.fn(),
    updateGodotProjectName: vi.fn(),
}));

vi.mock('../utils/godotProject.utils.js', () => godotProjectMocks);

vi.mock(
    '../utils/godotProject/editorSettings.utils.js',
    async (importOriginal) => ({
        ...(await importOriginal<
            typeof import('../utils/godotProject/editorSettings.utils.js')
        >()),
        readEffectiveEditorPorts: async () => ({
            lsp: 6005,
            debugAdapter: 6006,
        }),
    }),
);

vi.mock('./project-lsp-workspace.util.js', () => ({
    syncProjectLspWorkspace: async () => ({ owned: false, changed: false }),
    syncProjectDebugProfile: async () => ({ owned: false, changed: false }),
    validateProjectPortCleanup: async () => {},
}));

vi.mock('./project-lsp-port.util.js', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./project-lsp-port.util.js')>()),
    usesLinkedGodotOnLinux: async () => false,
}));

const userPreferencesMocks = vi.hoisted(() => ({
    getUserPreferences: vi.fn(),
}));

vi.mock('../commands/userPreferences.js', () => userPreferencesMocks);

const pathResolverMocks = vi.hoisted(() => ({
    getAssetPath: vi.fn(),
}));

vi.mock('../pathResolver.js', () => pathResolverMocks);

const utilsMocks = vi.hoisted(() => ({
    ipcWebContentsSend: vi.fn(),
}));

vi.mock('../utils.js', () => utilsMocks);

const projectLauncherConfigMocks = vi.hoisted(() => ({
    writeProjectLauncherConfig: vi.fn(),
}));

vi.mock('../utils/projectLauncherConfig.utils.js', () => ({
    writeProjectLauncherConfig:
        projectLauncherConfigMocks.writeProjectLauncherConfig,
}));

const mainMocks = vi.hoisted(() => ({
    getMainWindow: vi.fn(),
    revealMainWindow: vi.fn(),
}));

vi.mock('../mainWindow.js', () => mainMocks);

const trayHelperMocks = vi.hoisted(() => ({
    updateLinuxTray: vi.fn(),
}));

vi.mock('../helpers/tray.helper.js', () => trayHelperMocks);

vi.mock('../i18n/index.js', () => ({
    t: (key: string) => key,
}));

vi.mock('electron', () => ({
    Menu: {
        setApplicationMenu: vi.fn(),
        buildFromTemplate: vi.fn(),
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
        setActivationPolicy: vi.fn(),
        dock: {
            show: vi.fn(),
            hide: vi.fn(),
        },
    },
    BrowserWindow: vi.fn(),
    shell: {
        showItemInFolder: vi.fn(),
        openExternal: vi.fn(),
        openPath: vi.fn(),
    },
    dialog: {
        showOpenDialog: vi.fn(),
        showMessageBox: vi.fn(),
        showErrorBox: vi.fn(),
    },
}));

vi.mock('electron-log', () => ({
    default: { debug: vi.fn(), warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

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

const { existsSync } = fsMocks;
const { getDefaultDirs } = platformMocks;
const { getProjectsSnapshot, removeProjectFromList, storeProjectsList } =
    projectUtilsMocks;
const { getProjectDefinition, removeProjectEditor } = godotUtilsMocks;
const { readGodotProjectName, updateGodotProjectName } = godotProjectMocks;
const { getUserPreferences } = userPreferencesMocks;
const { getAssetPath } = pathResolverMocks;
const { ipcWebContentsSend } = utilsMocks;
const { writeProjectLauncherConfig } = projectLauncherConfigMocks;
const { getMainWindow } = mainMocks;

const codeEditorIntegrationService = {
    assertIntegrationSelectable: vi.fn(),
    applyToProject: vi.fn(),
    disableForProject: vi.fn(),
    rescanIntegration: vi.fn(),
    openProjectFolder: vi.fn(),
} as unknown as CodeEditorIntegrationService;

const integrationMocks = codeEditorIntegrationService as unknown as {
    assertIntegrationSelectable: ReturnType<typeof vi.fn>;
    applyToProject: ReturnType<typeof vi.fn>;
    disableForProject: ReturnType<typeof vi.fn>;
    rescanIntegration: ReturnType<typeof vi.fn>;
    openProjectFolder: ReturnType<typeof vi.fn>;
};

const gitService = {
    getIdentity: vi.fn(),
    getLocalIdentity: vi.fn(),
    init: vi.fn(),
    inspectRepository: vi.fn(),
    setIdentity: vi.fn(),
} as unknown as GitService;

const gitServiceMocks = gitService as unknown as {
    getIdentity: ReturnType<typeof vi.fn>;
    getLocalIdentity: ReturnType<typeof vi.fn>;
    init: ReturnType<typeof vi.fn>;
    inspectRepository: ReturnType<typeof vi.fn>;
    setIdentity: ReturnType<typeof vi.fn>;
};

const trayAvailabilityService = {
    isAvailable: vi.fn(async () => true),
};

const projectsStore = {
    list: vi.fn(async () => (await getProjectsSnapshot()).projects),
    update: vi.fn(
        async (
            mutator: (
                projects: ProjectDetails[],
            ) => ProjectDetails[] | Promise<ProjectDetails[]>,
        ) => {
            for (let attempt = 0; attempt < 2; attempt++) {
                const { projects, version } = await getProjectsSnapshot();
                const updated = await mutator(projects);
                if (updated === projects) {
                    return projects;
                }
                try {
                    return await storeProjectsList(
                        path.resolve(
                            getDefaultDirs().configDir,
                            'projects.json',
                        ),
                        updated,
                        { expectedVersion: version },
                    );
                } catch (error) {
                    if (
                        error instanceof JsonStoreConflictError &&
                        attempt === 0
                    ) {
                        continue;
                    }
                    throw error;
                }
            }
            throw new Error('Failed to update project store');
        },
    ),
    remove: vi.fn(async (projectPath: string) =>
        removeProjectFromList(
            path.resolve(getDefaultDirs().configDir, 'projects.json'),
            projectPath,
        ),
    ),
} as unknown as ProjectsStore;

/**
 * Creates the public project service with test-owned collaborators.
 * @param codeEditors - Mock code editor integration.
 * @param git - Mock Git commands.
 * @param tray - Mock tray availability.
 */
function createProjectsService(
    codeEditors: CodeEditorIntegrationService = codeEditorIntegrationService,
    git: GitService = gitService,
    tray: TrayAvailabilityService = trayAvailabilityService as unknown as TrayAvailabilityService,
): ProjectsService {
    return new ProjectsService(
        codeEditors,
        {} as ProjectImportService,
        git,
        {} as ProjectCreationService,
        new ProjectLaunchService(
            createProjectEditors(codeEditors),
            tray,
            terminals as never,
        ),
        createProjectEditors(codeEditors),
        projectsStore,
        {
            inspectPublicGitSource: vi.fn(),
            listConnectedRepositories: vi.fn(),
        } as unknown as import('./project-remote-source.service.js').ProjectRemoteSourceService,
        {
            importRemoteProject: vi.fn(),
            cancelRemoteProjectImport: vi.fn(),
        } as unknown as import('./project-remote-import.service.js').ProjectRemoteImportService,
        {} as import('./project-publication.service.js').ProjectPublicationService,
        {} as import('./project-repository-origin-index.service.js').ProjectRepositoryOriginIndexService,
        { removeProjectAssignments: vi.fn() } as never,
        new ProjectGitService(git, projectsStore),
    );
}

/**
 * Creates the editor configuration boundary with isolated persistence.
 * @param codeEditors - Mock external code editor integration.
 */
function createProjectEditors(
    codeEditors: CodeEditorIntegrationService = codeEditorIntegrationService,
) {
    return new ProjectEditorService(codeEditors, {} as never, projectsStore);
}

function launchProject(
    project: ProjectDetails,
    codeEditors: CodeEditorIntegrationService,
    tray: TrayAvailabilityService,
    options?: LaunchProjectOptions,
) {
    return createProjectsService(codeEditors, gitService, tray).launchProject(
        project,
        options,
    );
}

function getProjectGodotName(project: ProjectDetails) {
    return createProjectsService().getProjectGodotName(project);
}

/**
 * Initialises Git using the extracted project workflow.
 * @param project - Project being configured.
 * @param git - Mock Git commands.
 */
function initializeProjectGit(project: ProjectDetails, git: GitService) {
    return new ProjectGitService(git, projectsStore).initializeProjectGit(
        project,
    );
}

/**
 * Reads identity using the extracted project workflow.
 * @param project - Project being inspected.
 * @param git - Mock Git commands.
 */
function getProjectGitIdentity(project: ProjectDetails, git: GitService) {
    return new ProjectGitService(git, projectsStore).getProjectGitIdentity(
        project,
    );
}

/**
 * Updates identity using the extracted project workflow.
 * @param project - Project being configured.
 * @param identity - Requested repository identity.
 * @param git - Mock Git commands.
 */
function setProjectGitIdentity(
    project: ProjectDetails,
    identity: GitIdentity,
    git: GitService,
) {
    return new ProjectGitService(git, projectsStore).setProjectGitIdentity(
        project,
        identity,
    );
}

function removeProject(project: ProjectDetails) {
    return createProjectsService().removeProject(project);
}

function renameProject(project: ProjectDetails, options: RenameProjectOptions) {
    return createProjectsService().renameProject(project, options);
}

function setProjectPinned(project: ProjectDetails, pinned: boolean) {
    return createProjectsService().setProjectPinned(project, pinned);
}

function reorderPinnedProjects(orderedProjectPaths: string[]) {
    return createProjectsService().reorderPinnedProjects(orderedProjectPaths);
}

/**
 * Changes code editor using the extracted configuration workflow.
 * @param project - Project being configured.
 * @param codeEditorId - Requested editor selection.
 * @param codeEditors - Mock editor integration.
 */
function setProjectCodeEditor(
    project: ProjectDetails,
    codeEditorId: CodeEditorId | null,
    codeEditors: CodeEditorIntegrationService,
) {
    return createProjectEditors(codeEditors).setProjectCodeEditor(
        project,
        codeEditorId,
    );
}

/**
 * Resets code editor configuration using the extracted workflow.
 * @param project - Project being configured.
 * @param codeEditors - Mock editor integration.
 */
function resetProjectCodeEditorConfig(
    project: ProjectDetails,
    codeEditors: CodeEditorIntegrationService,
) {
    return createProjectEditors(codeEditors).resetProjectCodeEditorConfig(
        project,
    );
}

let windowMock: {
    webContents: unknown;
    hide: ReturnType<typeof vi.fn>;
    minimize: ReturnType<typeof vi.fn>;
};

function createProjectDetails(
    overrides: Partial<ProjectDetails> = {},
): ProjectDetails {
    return {
        name: 'Demo',
        path: '/projects/demo',
        version: '4.3-stable',
        version_number: 4.3,
        renderer: 'FORWARD_PLUS',
        editor_settings_path: '',
        editor_settings_file: '',
        last_opened: null,
        open_windowed: false,
        release: {
            version: '4.3-stable',
            version_number: 4.3,
            install_path: '/godot',
            editor_path: '/godot/godot',
            platform: 'darwin',
            arch: 'arm64',
            mono: false,
            prerelease: false,
            config_version: 5,
            published_at: null,
            valid: true,
        },
        launch_path: '/project/editor/Godot.app',
        config_version: 5,
        codeEditorId: 'vscode',
        withGit: false,
        valid: true,
        ...overrides,
    };
}

describe('launchProject', () => {
    const originalPlatform = Object.getOwnPropertyDescriptor(
        process,
        'platform',
    );

    beforeEach(() => {
        Object.defineProperty(process, 'platform', {
            configurable: true,
            value: 'darwin',
        });
        vi.clearAllMocks();
        templateMocks.areTemplatesMutating.mockReturnValue(false);
        templateMocks.connectProjectTemplates.mockResolvedValue(undefined);
        getDefaultDirs.mockReturnValue({ configDir: '/config' });
        windowMock = {
            webContents: {},
            minimize: vi.fn(),
            hide: vi.fn(),
        };
        getMainWindow.mockReturnValue(windowMock);
        getUserPreferences.mockResolvedValue({ post_launch_action: 'none' });
        fsMocks.stat.mockResolvedValue({ isDirectory: () => true });
        integrationMocks.openProjectFolder.mockResolvedValue({ success: true });
        macTerminalMocks.createMacOSTerminalLaunchScript.mockResolvedValue(
            '/tmp/godot-launch-test/launch.command',
        );
        macTerminalMocks.openMacOSTerminalLaunchScript.mockResolvedValue(
            undefined,
        );
        posixTerminalMocks.createPosixTerminalLaunchScript.mockResolvedValue(
            '/tmp/godot-launch-test/launch.sh',
        );
        posixTerminalMocks.removePosixTerminalLaunchScript.mockResolvedValue(
            undefined,
        );
        terminals.launchEditorScript.mockResolvedValue({ success: true });
        windowsTerminalMocks.launchWindowsTerminal.mockResolvedValue(undefined);
        trayAvailabilityService.isAvailable.mockResolvedValue(true);
        storeProjectsList.mockImplementation(
            async (_path, projects, _options) => projects,
        );
        writeProjectLauncherConfig.mockResolvedValue(undefined);
        integrationMocks.rescanIntegration.mockResolvedValue({
            integration: {
                id: 'vscode',
                displayName: 'Visual Studio Code',
                capabilities: { dotnet: true },
            },
            enabled: true,
            isDefault: false,
            customPath: null,
            defaultExecFlags: '',
            execFlagsOverride: null,
            resolvedExecFlags: '',
            installation: {
                integrationId: 'vscode',
                path: '/tools/code',
                version: null,
            },
            resolvedGodotExecPath: '/tools/code',
        });
    });

    afterEach(() => {
        if (originalPlatform) {
            Object.defineProperty(process, 'platform', originalPlatform);
        }
    });

    it.each([undefined, false])(
        'does not automatically open an editor when preference is %s',
        async (auto_open_code_editor) => {
            const project = createProjectDetails();
            getProjectsSnapshot.mockResolvedValue({
                projects: [project],
                version: 'v1',
            });
            getUserPreferences.mockResolvedValue({
                post_launch_action: 'none',
                auto_open_code_editor,
            });
            await launchProject(
                project,
                codeEditorIntegrationService,
                trayAvailabilityService as never,
            );
            expect(integrationMocks.openProjectFolder).not.toHaveBeenCalled();
        },
    );

    it('waits for successful Godot dispatch before opening the associated editor', async () => {
        Object.defineProperty(process, 'platform', {
            configurable: true,
            value: 'linux',
        });
        const project = createProjectDetails();
        getProjectsSnapshot.mockResolvedValue({
            projects: [project],
            version: 'v1',
        });
        getUserPreferences.mockResolvedValue({
            post_launch_action: 'none',
            auto_open_code_editor: true,
        });
        const child = Object.assign(new EventEmitter(), {
            unref: vi.fn(),
            stderr: null,
        });
        childProcessMocks.spawn.mockReturnValueOnce(child as never);
        const launching = launchProject(
            project,
            codeEditorIntegrationService,
            trayAvailabilityService as never,
        );
        await vi.waitFor(() => expect(child.listenerCount('spawn')).toBe(1));
        expect(integrationMocks.openProjectFolder).not.toHaveBeenCalled();
        child.emit('spawn');
        await expect(launching).resolves.toEqual({ launched: true });
        expect(integrationMocks.openProjectFolder).toHaveBeenCalledWith(
            'vscode',
            project.path,
        );
    });

    it.each([0, 1])(
        'waits for macOS open dispatch to exit with code %s',
        async (code) => {
            const project = createProjectDetails();
            getProjectsSnapshot.mockResolvedValue({
                projects: [project],
                version: 'v1',
            });
            getUserPreferences.mockResolvedValue({
                auto_open_code_editor: true,
            });
            const child = Object.assign(new EventEmitter(), {
                unref: vi.fn(),
                stderr: null,
            });
            childProcessMocks.spawn.mockReturnValueOnce(child as never);
            const launching = launchProject(
                project,
                codeEditorIntegrationService,
                trayAvailabilityService as never,
            );
            const expected =
                code === 0
                    ? expect(launching).resolves.toEqual({ launched: true })
                    : expect(launching).rejects.toThrow(
                          'projects:terminal.errors.launch-failed',
                      );
            await vi.waitFor(() => expect(child.listenerCount('exit')).toBe(1));
            child.emit('spawn');
            expect(integrationMocks.openProjectFolder).not.toHaveBeenCalled();
            child.emit('exit', code);
            await expected;
            expect(integrationMocks.openProjectFolder).toHaveBeenCalledTimes(
                code === 0 ? 1 : 0,
            );
        },
    );

    it('does not open an editor after failed Godot dispatch', async () => {
        Object.defineProperty(process, 'platform', {
            configurable: true,
            value: 'linux',
        });
        const project = createProjectDetails();
        getProjectsSnapshot.mockResolvedValue({
            projects: [project],
            version: 'v1',
        });
        getUserPreferences.mockResolvedValue({ auto_open_code_editor: true });
        const child = Object.assign(new EventEmitter(), {
            unref: vi.fn(),
            stderr: null,
        });
        childProcessMocks.spawn.mockReturnValueOnce(child as never);
        const result = expect(
            launchProject(
                project,
                codeEditorIntegrationService,
                trayAvailabilityService as never,
            ),
        ).rejects.toThrow('Godot missing');
        await vi.waitFor(() => expect(child.listenerCount('error')).toBe(1));
        child.emit('error', new Error('Godot missing'));
        await result;
        expect(integrationMocks.openProjectFolder).not.toHaveBeenCalled();
    });

    it.each([
        ['darwin', true],
        ['darwin', false],
        ['win32', true],
        ['win32', false],
        ['linux', true],
        ['linux', false],
    ] as const)(
        'opens the code editor only after %s terminal hand-off succeeds: %s',
        async (platform, succeeds) => {
            Object.defineProperty(process, 'platform', {
                configurable: true,
                value: platform,
            });
            const project = createProjectDetails({ launch_with_console: true });
            getProjectsSnapshot.mockResolvedValue({
                projects: [project],
                version: 'v1',
            });
            getUserPreferences.mockResolvedValue({
                auto_open_code_editor: true,
                post_launch_action: 'none',
            });
            let accept!: (value: { success: true }) => void;
            let reject!: (error: Error) => void;
            const handOff = new Promise<{ success: true }>((resolve, fail) => {
                accept = resolve;
                reject = fail;
            });
            const dispatch =
                platform === 'darwin'
                    ? macTerminalMocks.openMacOSTerminalLaunchScript
                    : platform === 'win32'
                      ? windowsTerminalMocks.launchWindowsTerminal
                      : terminals.launchEditorScript;
            dispatch.mockReturnValueOnce(handOff);
            const launching = launchProject(
                project,
                codeEditorIntegrationService,
                trayAvailabilityService as never,
            );
            const expected = succeeds
                ? expect(launching).resolves.toEqual({ launched: true })
                : expect(launching).rejects.toThrow();
            await vi.waitFor(() => expect(dispatch).toHaveBeenCalledOnce());
            expect(integrationMocks.openProjectFolder).not.toHaveBeenCalled();
            if (succeeds) accept({ success: true });
            else reject(new Error('Terminal rejected the hand-off'));
            await expected;
            expect(integrationMocks.openProjectFolder).toHaveBeenCalledTimes(
                succeeds ? 1 : 0,
            );
        },
    );

    it('reveals the launcher and preserves Godot success if the code editor fails', async () => {
        const project = createProjectDetails({ launch_with_console: true });
        getProjectsSnapshot.mockResolvedValue({
            projects: [project],
            version: 'v1',
        });
        getUserPreferences.mockResolvedValue({
            auto_open_code_editor: true,
            post_launch_action: 'close_to_tray',
        });
        const failure = {
            success: false,
            reason: 'launch-failed',
            editor: 'Visual Studio Code',
        };
        integrationMocks.openProjectFolder.mockResolvedValue(failure);
        await expect(
            launchProject(
                project,
                codeEditorIntegrationService,
                trayAvailabilityService as never,
            ),
        ).resolves.toEqual({ launched: true, codeEditorWarning: failure });
        expect(mainMocks.revealMainWindow).toHaveBeenCalledOnce();
        expect(windowMock.hide).not.toHaveBeenCalled();
    });

    it('skips automatic opening when launching anyway without the missing editor', async () => {
        const project = createProjectDetails({ launch_with_console: true });
        getProjectsSnapshot.mockResolvedValue({
            projects: [project],
            version: 'v1',
        });
        getUserPreferences.mockResolvedValue({ auto_open_code_editor: true });
        await launchProject(
            project,
            codeEditorIntegrationService,
            trayAvailabilityService as never,
            { allowMissingCodeEditor: true },
        );
        expect(integrationMocks.openProjectFolder).not.toHaveBeenCalled();
    });

    it('opens the stored association manually without Godot side effects', async () => {
        const project = createProjectDetails({
            valid: false,
            codeEditorId: 'vscodium',
        });
        getProjectsSnapshot.mockResolvedValue({
            projects: [project],
            version: 'v1',
        });
        await expect(
            createProjectsService().openProjectCodeEditor(project.path),
        ).resolves.toEqual({ success: true });
        expect(integrationMocks.openProjectFolder).toHaveBeenCalledWith(
            'vscodium',
            project.path,
        );
        expect(childProcessMocks.spawn).not.toHaveBeenCalled();
        expect(storeProjectsList).not.toHaveBeenCalled();
        expect(templateMocks.connectProjectTemplates).not.toHaveBeenCalled();
        expect(windowMock.hide).not.toHaveBeenCalled();
    });

    it('rejects unregistered or missing folders and absent associations', async () => {
        const project = createProjectDetails({ codeEditorId: null });
        getProjectsSnapshot.mockResolvedValue({
            projects: [project],
            version: 'v1',
        });
        const service = createProjectsService();
        await expect(
            service.openProjectCodeEditor('/unregistered'),
        ).resolves.toMatchObject({
            success: false,
            reason: 'project-unavailable',
        });
        await expect(
            service.openProjectCodeEditor(project.path),
        ).resolves.toMatchObject({
            success: false,
            reason: 'editor-not-configured',
        });
        fsMocks.stat.mockRejectedValueOnce(new Error('ENOENT'));
        await expect(
            service.openProjectCodeEditor(project.path),
        ).resolves.toMatchObject({
            success: false,
            reason: 'project-unavailable',
        });
        expect(integrationMocks.openProjectFolder).not.toHaveBeenCalled();
    });

    it('writes project launcher config when launching a stored project', async () => {
        const project: ProjectDetails = {
            name: 'Demo',
            path: '/projects/demo',
            version: '4.3-stable',
            version_number: 4.3,
            renderer: 'FORWARD_PLUS',
            editor_settings_path: '',
            editor_settings_file: '',
            last_opened: null,
            open_windowed: false,
            release: {
                version: '4.3-stable',
                version_number: 4.3,
                install_path: '/godot',
                editor_path: '/godot/godot',
                platform: 'darwin',
                arch: 'arm64',
                mono: false,
                prerelease: false,
                config_version: 5,
                published_at: null,
                valid: true,
            },
            launch_path: '/project/editor/Godot.app',
            config_version: 5,
            codeEditorId: 'vscode',
            withGit: false,
            valid: true,
        };

        getProjectsSnapshot.mockResolvedValue({
            projects: [project],
            version: 'v1',
        });

        await launchProject(
            project,
            codeEditorIntegrationService,
            trayAvailabilityService as never,
        );

        expect(trayAvailabilityService.isAvailable).not.toHaveBeenCalled();
        expect(writeProjectLauncherConfig).toHaveBeenCalledWith(
            '/projects/demo',
            expect.objectContaining({
                release: expect.objectContaining({ version: '4.3-stable' }),
                launcherVersion: '1.0.0',
            }),
        );
        expect(storeProjectsList).toHaveBeenCalledWith(
            path.resolve('/config', 'projects.json'),
            expect.arrayContaining([
                expect.objectContaining({
                    path: '/projects/demo',
                    last_opened: expect.any(Date),
                }),
            ]),
            expect.objectContaining({ expectedVersion: 'v1' }),
        );
    });

    it('opens a terminal script for a macOS project with console enabled', async () => {
        const project = createProjectDetails({
            launch_with_console: true,
            open_windowed: true,
            launch: {
                environment: {
                    variables: [{ name: 'DEMO', value: 'literal = &' }],
                    skippedDefaults: [],
                },
                arguments: [
                    { option: '--verbose', value: '', enabled: true },
                    { option: '--quiet', value: '', enabled: false },
                    {
                        option: '--custom',
                        value: 'custom value',
                        enabled: true,
                    },
                ],
            },
        });
        getProjectsSnapshot.mockResolvedValue({
            projects: [project],
            version: 'v1',
        });

        await expect(
            launchProject(
                project,
                codeEditorIntegrationService,
                trayAvailabilityService as never,
            ),
        ).resolves.toEqual({ launched: true });

        expect(
            macTerminalMocks.createMacOSTerminalLaunchScript,
        ).toHaveBeenCalledWith(
            project.launch_path,
            project.path,
            true,
            ['--verbose', '--custom', 'custom value'],
            [{ name: 'DEMO', value: 'literal = &' }],
        );
        expect(
            macTerminalMocks.openMacOSTerminalLaunchScript,
        ).toHaveBeenCalledWith('/tmp/godot-launch-test/launch.command');
        expect(childProcessMocks.spawn).not.toHaveBeenCalled();
    });

    it('keeps an argument save visible when an earlier launch finishes', async () => {
        const project = createProjectDetails({ launch_with_console: true });
        let stored = [project];
        getProjectsSnapshot.mockImplementation(async () => ({
            projects: stored,
            version: 'v1',
        }));
        storeProjectsList.mockImplementation(async (_path, projects) => {
            stored = projects;
            return stored;
        });
        let acceptDispatch!: () => void;
        macTerminalMocks.openMacOSTerminalLaunchScript.mockReturnValue(
            new Promise<void>((resolve) => {
                acceptDispatch = resolve;
            }),
        );

        const launching = launchProject(project);
        await vi.waitFor(() => {
            expect(
                macTerminalMocks.openMacOSTerminalLaunchScript,
            ).toHaveBeenCalledOnce();
        });
        const arguments_ = [{ option: '--verbose', value: '', enabled: true }];
        await createProjectsService().setProjectLaunchArguments(
            project.path,
            arguments_,
        );
        acceptDispatch();
        await launching;

        expect(ipcWebContentsSend).toHaveBeenLastCalledWith(
            'projects-updated',
            windowMock.webContents,
            [expect.objectContaining({ launch: { arguments: arguments_ } })],
        );
    });

    it.each(['minimize', 'close_to_tray'])(
        'waits for macOS Terminal dispatch before applying %s',
        async (action) => {
            const project = createProjectDetails({ launch_with_console: true });
            getProjectsSnapshot.mockResolvedValue({
                projects: [project],
                version: 'v1',
            });
            getUserPreferences.mockResolvedValue({
                post_launch_action: action,
            });
            let acceptDispatch!: () => void;
            macTerminalMocks.openMacOSTerminalLaunchScript.mockReturnValue(
                new Promise<void>((resolve) => {
                    acceptDispatch = resolve;
                }),
            );

            let settled = false;
            const launch = launchProject(project).then((result) => {
                settled = true;
                return result;
            });
            await vi.waitFor(() => {
                expect(
                    macTerminalMocks.openMacOSTerminalLaunchScript,
                ).toHaveBeenCalledOnce();
            });
            expect(settled).toBe(false);
            expect(windowMock.minimize).not.toHaveBeenCalled();
            expect(windowMock.hide).not.toHaveBeenCalled();

            acceptDispatch();
            await expect(launch).resolves.toEqual({ launched: true });
            expect(
                action === 'minimize' ? windowMock.minimize : windowMock.hide,
            ).toHaveBeenCalledOnce();
            expect(
                posixTerminalMocks.removePosixTerminalLaunchScript,
            ).not.toHaveBeenCalled();
        },
    );

    it.each(['minimize', 'close_to_tray'])(
        'reports macOS dispatch failure and cleans the script without applying %s',
        async (action) => {
            const project = createProjectDetails({ launch_with_console: true });
            getProjectsSnapshot.mockResolvedValue({
                projects: [project],
                version: 'v1',
            });
            getUserPreferences.mockResolvedValue({
                post_launch_action: action,
            });
            macTerminalMocks.openMacOSTerminalLaunchScript.mockRejectedValue(
                new Error('open exited with code 1'),
            );

            await expect(launchProject(project)).rejects.toThrow(
                'projects:terminal.errors.launch-failed',
            );
            expect(
                posixTerminalMocks.removePosixTerminalLaunchScript,
            ).toHaveBeenCalledWith('/tmp/godot-launch-test/launch.command');
            expect(windowMock.minimize).not.toHaveBeenCalled();
            expect(windowMock.hide).not.toHaveBeenCalled();
        },
    );

    it('preserves the macOS dispatch error when script cleanup fails', async () => {
        const project = createProjectDetails({ launch_with_console: true });
        getProjectsSnapshot.mockResolvedValue({
            projects: [project],
            version: 'v1',
        });
        macTerminalMocks.openMacOSTerminalLaunchScript.mockRejectedValue(
            new Error('Cannot open Terminal'),
        );
        posixTerminalMocks.removePosixTerminalLaunchScript.mockRejectedValue(
            new Error('Cannot remove script'),
        );

        await expect(launchProject(project)).rejects.toThrow(
            'projects:terminal.errors.launch-failed',
        );
    });

    it('launches the Windows console helper using the project editor and registered wrapper', async () => {
        Object.defineProperty(process, 'platform', {
            configurable: true,
            value: 'win32',
        });
        const project = createProjectDetails({
            launch_with_console: true,
            open_windowed: true,
            launch: {
                environment: {
                    variables: [{ name: 'DEMO', value: 'literal = &' }],
                    skippedDefaults: [],
                },
                arguments: [
                    { option: '--verbose', value: '', enabled: true },
                    { option: '--quiet', value: '', enabled: false },
                    {
                        option: '--custom',
                        value: 'custom value',
                        enabled: true,
                    },
                ],
            },
        });
        project.release.console_path = 'C:\\installed\\Godot_console.exe';
        getProjectsSnapshot.mockResolvedValue({
            projects: [project],
            version: 'v1',
        });
        await expect(launchProject(project)).resolves.toEqual({
            launched: true,
        });
        expect(windowsTerminalMocks.launchWindowsTerminal).toHaveBeenCalledWith(
            project.launch_path,
            project.path,
            true,
            project.release.console_path,
            ['--verbose', '--custom', 'custom value'],
            [{ name: 'DEMO', value: 'literal = &' }],
        );
        expect(childProcessMocks.spawn).not.toHaveBeenCalled();
    });
    it('passes unsuppressed global and project arguments to a direct editor launch', async () => {
        Object.defineProperty(process, 'platform', {
            configurable: true,
            value: 'win32',
        });
        const project = createProjectDetails({
            launch_with_console: false,
            launch: {
                skippedDefaultArguments: ['--quiet'],
                arguments: [
                    { option: '--verbose', value: '', enabled: true },
                    { option: '--quiet', value: '', enabled: false },
                    {
                        option: '--custom',
                        value: 'custom value',
                        enabled: true,
                    },
                ],
            },
        });
        getProjectsSnapshot.mockResolvedValue({
            projects: [project],
            version: 'v1',
        });
        getUserPreferences.mockResolvedValue({
            post_launch_action: 'none',
            editor_launch_arguments: [
                { option: '--disable-vsync', value: '', enabled: true },
                { option: '-v', value: '', enabled: true },
                { option: '--quiet', value: '', enabled: true },
            ],
        });
        await launchProject(project);
        expect(
            windowsTerminalMocks.launchWindowsTerminal,
        ).not.toHaveBeenCalled();
        expect(childProcessMocks.spawn).toHaveBeenCalledWith(
            project.launch_path,
            [
                '--path',
                project.path,
                '-e',
                '--disable-vsync',
                '--verbose',
                '--custom',
                'custom value',
            ],
            expect.any(Object),
        );
    });
    it('leaves project history alone when stored arguments would redirect the launch', async () => {
        const project = createProjectDetails({
            launch: {
                arguments: [
                    { option: '--path', value: 'elsewhere', enabled: true },
                ],
            },
        });
        getProjectsSnapshot.mockResolvedValue({
            projects: [project],
            version: 'v1',
        });

        await expect(launchProject(project)).rejects.toThrow(
            'projects:editProject.launch.arguments.invalid',
        );
        expect(storeProjectsList).not.toHaveBeenCalled();
        expect(writeProjectLauncherConfig).not.toHaveBeenCalled();
        expect(childProcessMocks.spawn).not.toHaveBeenCalled();
    });

    it('reports a Windows console dispatch failure without applying the post-launch action', async () => {
        Object.defineProperty(process, 'platform', {
            configurable: true,
            value: 'win32',
        });
        const project = createProjectDetails({ launch_with_console: true });
        getProjectsSnapshot.mockResolvedValue({
            projects: [project],
            version: 'v1',
        });
        getUserPreferences.mockResolvedValue({
            post_launch_action: 'minimize',
        });
        windowsTerminalMocks.launchWindowsTerminal.mockRejectedValue(
            new Error('Missing CMD'),
        );
        await expect(launchProject(project)).rejects.toThrow(
            'projects:terminal.errors.launch-failed',
        );
        expect(windowMock.minimize).not.toHaveBeenCalled();
        expect(childProcessMocks.spawn).not.toHaveBeenCalled();
    });

    it('launches a Linux editor script with the project windowed preference', async () => {
        Object.defineProperty(process, 'platform', {
            configurable: true,
            value: 'linux',
        });
        const project = createProjectDetails({
            launch_with_console: true,
            open_windowed: true,
            launch: {
                environment: {
                    variables: [{ name: 'DEMO', value: 'literal = &' }],
                    skippedDefaults: [],
                },
                arguments: [
                    { option: '--verbose', value: '', enabled: true },
                    { option: '--quiet', value: '', enabled: false },
                    {
                        option: '--custom',
                        value: 'custom value',
                        enabled: true,
                    },
                ],
            },
        });
        getProjectsSnapshot.mockResolvedValue({
            projects: [project],
            version: 'v1',
        });
        await expect(launchProject(project)).resolves.toEqual({
            launched: true,
        });
        expect(
            posixTerminalMocks.createPosixTerminalLaunchScript,
        ).toHaveBeenCalledWith(
            project.launch_path,
            project.path,
            true,
            'sh',
            ['--verbose', '--custom', 'custom value'],
            [{ name: 'DEMO', value: 'literal = &' }],
        );
        expect(terminals.launchEditorScript).toHaveBeenCalledWith(
            project.path,
            '/tmp/godot-launch-test/launch.sh',
        );
        expect(childProcessMocks.spawn).not.toHaveBeenCalled();
    });

    it('preserves direct Linux launching when console is off', async () => {
        Object.defineProperty(process, 'platform', {
            configurable: true,
            value: 'linux',
        });
        const project = createProjectDetails({
            launch_with_console: false,
            open_windowed: true,
        });
        getProjectsSnapshot.mockResolvedValue({
            projects: [project],
            version: 'v1',
        });
        await launchProject(project);
        expect(terminals.launchEditorScript).not.toHaveBeenCalled();
        expect(childProcessMocks.spawn).toHaveBeenCalledWith(
            project.launch_path,
            ['--path', project.path, '-e', '-w'],
            expect.any(Object),
        );
    });

    it('keeps the launcher visible until the Linux script starts', async () => {
        Object.defineProperty(process, 'platform', {
            configurable: true,
            value: 'linux',
        });
        const project = createProjectDetails({ launch_with_console: true });
        getProjectsSnapshot.mockResolvedValue({
            projects: [project],
            version: 'v1',
        });
        getUserPreferences.mockResolvedValue({
            post_launch_action: 'close_to_tray',
        });
        let confirmStart!: () => void;
        terminals.launchEditorScript.mockReturnValue(
            new Promise((resolve) => {
                confirmStart = () => resolve({ success: true });
            }),
        );
        const launch = launchProject(project);
        await vi.waitFor(() =>
            expect(terminals.launchEditorScript).toHaveBeenCalledOnce(),
        );
        expect(windowMock.hide).not.toHaveBeenCalled();
        expect(windowMock.minimize).not.toHaveBeenCalled();
        confirmStart();
        await expect(launch).resolves.toEqual({ launched: true });
        expect(windowMock.hide).toHaveBeenCalledOnce();
    });

    it.each(['result', 'exception'])(
        'cleans the Linux script and rejects a terminal launch failure (%s)',
        async (failure) => {
            Object.defineProperty(process, 'platform', {
                configurable: true,
                value: 'linux',
            });
            const project = createProjectDetails({ launch_with_console: true });
            getProjectsSnapshot.mockResolvedValue({
                projects: [project],
                version: 'v1',
            });
            getUserPreferences.mockResolvedValue({
                post_launch_action: 'minimize',
            });
            if (failure === 'result')
                terminals.launchEditorScript.mockResolvedValue({
                    success: false,
                    reason: 'launch-failed',
                });
            else
                terminals.launchEditorScript.mockRejectedValue(
                    new Error('Terminal failed'),
                );
            await expect(launchProject(project)).rejects.toThrow();
            expect(
                posixTerminalMocks.removePosixTerminalLaunchScript,
            ).toHaveBeenCalledWith('/tmp/godot-launch-test/launch.sh');
            expect(childProcessMocks.spawn).not.toHaveBeenCalled();
            expect(windowMock.minimize).not.toHaveBeenCalled();
            expect(windowMock.hide).not.toHaveBeenCalled();
        },
    );

    it('uses the existing macOS launch when console is off', async () => {
        const project = createProjectDetails({ launch_with_console: false });
        getProjectsSnapshot.mockResolvedValue({
            projects: [project],
            version: 'v1',
        });

        await launchProject(
            project,
            codeEditorIntegrationService,
            trayAvailabilityService as never,
        );

        expect(
            macTerminalMocks.createMacOSTerminalLaunchScript,
        ).not.toHaveBeenCalled();
        expect(childProcessMocks.spawn).toHaveBeenCalledWith(
            'open',
            [project.launch_path, '--args', '--path', project.path, '-e'],
            expect.any(Object),
        );
    });

    it('does not open Godot if the macOS terminal script cannot be prepared', async () => {
        const project = createProjectDetails({ launch_with_console: true });
        getProjectsSnapshot.mockResolvedValue({
            projects: [project],
            version: 'v1',
        });
        macTerminalMocks.createMacOSTerminalLaunchScript.mockRejectedValue(
            new Error('Invalid app bundle'),
        );

        await expect(
            launchProject(
                project,
                codeEditorIntegrationService,
                trayAvailabilityService as never,
            ),
        ).rejects.toThrow('Invalid app bundle');
        expect(childProcessMocks.spawn).not.toHaveBeenCalled();
    });

    it('still launches when the best-effort sidecar write fails', async () => {
        const project = createProjectDetails();
        getProjectsSnapshot.mockResolvedValue({
            projects: [project],
            version: 'v1',
        });
        writeProjectLauncherConfig.mockRejectedValue(
            new Error('Sidecar is read-only'),
        );

        await expect(
            launchProject(
                project,
                codeEditorIntegrationService,
                trayAvailabilityService as never,
            ),
        ).resolves.toEqual({ launched: true });

        expect(childProcessMocks.spawn).toHaveBeenCalled();
    });

    it('connects the stored template choice before spawning the editor', async () => {
        const incoming = createProjectDetails();
        const selectedBuilds = {
            '4.3.stable': '8a15e517-8e8f-43c2-8ddf-7ac83e8fe209',
        };
        const stored = createProjectDetails({
            exportTemplateMode: 'shared',
            exportTemplateBuilds: selectedBuilds,
        });
        getProjectsSnapshot.mockResolvedValue({
            projects: [stored],
            version: 'v1',
        });

        await launchProject(
            incoming,
            codeEditorIntegrationService,
            trayAvailabilityService as never,
        );

        expect(templateMocks.connectProjectTemplates).toHaveBeenCalledWith(
            path.dirname(stored.launch_path),
            stored.release,
            'shared',
            selectedBuilds,
            '4.3.stable',
        );
        expect(childProcessMocks.spawn).toHaveBeenCalledOnce();
        expect(
            templateMocks.connectProjectTemplates.mock.invocationCallOrder[0],
        ).toBeLessThan(childProcessMocks.spawn.mock.invocationCallOrder[0]);
    });

    it('does not connect or spawn while templates are mutating', async () => {
        const project = createProjectDetails();
        getProjectsSnapshot.mockResolvedValue({
            projects: [project],
            version: 'v1',
        });
        templateMocks.areTemplatesMutating.mockReturnValue(true);

        await expect(
            launchProject(
                project,
                codeEditorIntegrationService,
                trayAvailabilityService as never,
            ),
        ).rejects.toThrow('exportTemplates:errors.busy');

        expect(templateMocks.connectProjectTemplates).not.toHaveBeenCalled();
        expect(childProcessMocks.spawn).not.toHaveBeenCalled();
    });

    it('does not spawn when a mutation starts during connection', async () => {
        const project = createProjectDetails();
        getProjectsSnapshot.mockResolvedValue({
            projects: [project],
            version: 'v1',
        });
        templateMocks.areTemplatesMutating
            .mockReturnValueOnce(false)
            .mockReturnValueOnce(true);

        await expect(
            launchProject(
                project,
                codeEditorIntegrationService,
                trayAvailabilityService as never,
            ),
        ).rejects.toThrow('exportTemplates:errors.busy');

        expect(templateMocks.connectProjectTemplates).toHaveBeenCalledOnce();
        expect(childProcessMocks.spawn).not.toHaveBeenCalled();
    });

    it('does not spawn if the template connection fails', async () => {
        const project = createProjectDetails();
        getProjectsSnapshot.mockResolvedValue({
            projects: [project],
            version: 'v1',
        });
        templateMocks.connectProjectTemplates.mockRejectedValue(
            new Error('Template drive unavailable'),
        );

        await expect(
            launchProject(
                project,
                codeEditorIntegrationService,
                trayAvailabilityService as never,
            ),
        ).rejects.toThrow('Template drive unavailable');

        expect(childProcessMocks.spawn).not.toHaveBeenCalled();
    });

    it('blocks launch without side effects when the selected code editor is unavailable', async () => {
        const project = createProjectDetails();
        integrationMocks.rescanIntegration.mockResolvedValue({
            integration: {
                id: 'vscode',
                displayName: 'Visual Studio Code',
                capabilities: { dotnet: true },
            },
            enabled: false,
            isDefault: false,
            customPath: null,
            defaultExecFlags: '',
            execFlagsOverride: null,
            resolvedExecFlags: '',
            installation: null,
            resolvedGodotExecPath: null,
        });

        await expect(
            launchProject(
                project,
                codeEditorIntegrationService,
                trayAvailabilityService as never,
            ),
        ).resolves.toEqual({
            launched: false,
            reason: 'code_editor_unavailable',
            integration: {
                id: 'vscode',
                displayName: 'Visual Studio Code',
                capabilities: { dotnet: true },
            },
        });

        expect(trayAvailabilityService.isAvailable).not.toHaveBeenCalled();
        expect(getProjectsSnapshot).toHaveBeenCalledOnce();
        expect(checksMocks.checkProjectHealth).toHaveBeenCalledWith(project);
        expect(storeProjectsList).not.toHaveBeenCalled();
        expect(writeProjectLauncherConfig).not.toHaveBeenCalled();
        expect(childProcessMocks.spawn).not.toHaveBeenCalled();
    });

    it('quickly blocks only the selected invalid project', async () => {
        const project = createProjectDetails();
        const invalidProject = {
            ...project,
            release: { ...project.release, valid: false },
            valid: false,
            invalid_reason: 'missing_editor' as const,
        };
        getProjectsSnapshot.mockResolvedValue({
            projects: [project],
            version: 'v1',
        });
        checksMocks.checkProjectHealth.mockResolvedValueOnce(invalidProject);
        checksMocks.hasProjectHealthChanged.mockReturnValueOnce(true);

        await expect(
            launchProject(
                project,
                codeEditorIntegrationService,
                trayAvailabilityService as never,
            ),
        ).resolves.toEqual({
            launched: false,
            reason: 'project_unavailable',
            project: invalidProject,
        });

        expect(checksMocks.checkProjectHealth).toHaveBeenCalledOnce();
        expect(integrationMocks.rescanIntegration).not.toHaveBeenCalled();
        expect(childProcessMocks.spawn).not.toHaveBeenCalled();
    });

    it('launches without a code editor scan when its warning is explicitly bypassed', async () => {
        const project = createProjectDetails();
        getProjectsSnapshot.mockResolvedValue({
            projects: [project],
            version: 'v1',
        });

        await expect(
            launchProject(
                project,
                codeEditorIntegrationService,
                trayAvailabilityService as never,
                {
                    allowMissingCodeEditor: true,
                },
            ),
        ).resolves.toEqual({ launched: true });

        expect(integrationMocks.rescanIntegration).not.toHaveBeenCalled();
        expect(childProcessMocks.spawn).toHaveBeenCalled();
    });

    it.each([
        {
            available: true,
            shouldHide: true,
        },
        {
            available: false,
            shouldHide: false,
        },
    ])(
        'applies close-to-tray only when availability is $available',
        async ({ available, shouldHide }) => {
            const project = createProjectDetails();
            getProjectsSnapshot.mockResolvedValue({
                projects: [project],
                version: 'v1',
            });
            getUserPreferences.mockResolvedValue({
                post_launch_action: 'close_to_tray',
            });
            trayAvailabilityService.isAvailable.mockResolvedValue(available);

            await launchProject(
                project,
                codeEditorIntegrationService,
                trayAvailabilityService as never,
            );

            expect(trayAvailabilityService.isAvailable).toHaveBeenCalledOnce();
            if (shouldHide) {
                expect(windowMock.hide).toHaveBeenCalledOnce();
            } else {
                expect(windowMock.hide).not.toHaveBeenCalled();
            }
        },
    );
});

describe('setProjectPinned', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        getDefaultDirs.mockReturnValue({ configDir: '/config' });
        getMainWindow.mockReturnValue({ webContents: {} });
    });

    it('persists pin state and broadcasts the updated list', async () => {
        const project = createProjectDetails();
        getProjectsSnapshot.mockResolvedValue({
            projects: [project],
            version: 'v1',
        });
        storeProjectsList.mockImplementation(
            async (_path, projects) => projects,
        );

        await expect(setProjectPinned(project, true)).resolves.toEqual([
            expect.objectContaining({
                path: project.path,
                pinned: true,
                pinned_order: 0,
            }),
        ]);

        expect(storeProjectsList).toHaveBeenCalledWith(
            path.resolve('/config', 'projects.json'),
            [
                expect.objectContaining({
                    path: project.path,
                    pinned: true,
                    pinned_order: 0,
                }),
            ],
            { expectedVersion: 'v1' },
        );
        expect(ipcWebContentsSend).toHaveBeenCalledWith(
            'projects-updated',
            expect.anything(),
            [expect.objectContaining({ pinned: true })],
        );
    });

    it('retries after a concurrent project-list update', async () => {
        const project = createProjectDetails();
        getProjectsSnapshot
            .mockResolvedValueOnce({ projects: [project], version: 'v1' })
            .mockResolvedValueOnce({ projects: [project], version: 'v2' });
        storeProjectsList
            .mockRejectedValueOnce(
                new JsonStoreConflictError('/config/projects.json'),
            )
            .mockImplementationOnce(async (_path, projects) => projects);

        await setProjectPinned(project, true);

        expect(storeProjectsList).toHaveBeenCalledTimes(2);
        expect(storeProjectsList).toHaveBeenLastCalledWith(
            path.resolve('/config', 'projects.json'),
            [expect.objectContaining({ pinned: true })],
            { expectedVersion: 'v2' },
        );
    });

    it('puts a newly pinned project first and compacts existing order', async () => {
        const existing = createProjectDetails({
            name: 'Existing',
            path: '/projects/existing',
            pinned: true,
            pinned_order: 4,
        });
        const project = createProjectDetails({
            name: 'New Pin',
            path: '/projects/new-pin',
        });
        getProjectsSnapshot.mockResolvedValue({
            projects: [existing, project],
            version: 'v1',
        });
        storeProjectsList.mockImplementation(
            async (_path, projects) => projects,
        );

        const result = await setProjectPinned(project, true);

        expect(result).toEqual([
            expect.objectContaining({
                path: existing.path,
                pinned_order: 1,
            }),
            expect.objectContaining({
                path: project.path,
                pinned_order: 0,
            }),
        ]);
    });

    it('clears an unpinned project order and compacts remaining projects', async () => {
        const project = createProjectDetails({
            pinned: true,
            pinned_order: 0,
        });
        const remaining = createProjectDetails({
            name: 'Remaining',
            path: '/projects/remaining',
            pinned: true,
            pinned_order: 3,
        });
        getProjectsSnapshot.mockResolvedValue({
            projects: [project, remaining],
            version: 'v1',
        });
        storeProjectsList.mockImplementation(
            async (_path, projects) => projects,
        );

        const result = await setProjectPinned(project, false);

        expect(result).toEqual([
            expect.objectContaining({
                path: project.path,
                pinned: false,
                pinned_order: undefined,
            }),
            expect.objectContaining({
                path: remaining.path,
                pinned_order: 0,
            }),
        ]);
    });
});

describe('reorderPinnedProjects', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        getDefaultDirs.mockReturnValue({ configDir: '/config' });
        getMainWindow.mockReturnValue({ webContents: {} });
    });

    it('persists and broadcasts the complete pinned order', async () => {
        const first = createProjectDetails({
            name: 'First',
            path: '/projects/first',
            pinned: true,
            pinned_order: 0,
        });
        const second = createProjectDetails({
            name: 'Second',
            path: '/projects/second',
            pinned: true,
            pinned_order: 1,
        });
        getProjectsSnapshot.mockResolvedValue({
            projects: [first, second],
            version: 'v1',
        });
        storeProjectsList.mockImplementation(
            async (_path, projects) => projects,
        );

        const result = await reorderPinnedProjects([second.path, first.path]);

        expect(result).toEqual([
            expect.objectContaining({ path: first.path, pinned_order: 1 }),
            expect.objectContaining({ path: second.path, pinned_order: 0 }),
        ]);
        expect(storeProjectsList).toHaveBeenCalledWith(
            path.resolve('/config', 'projects.json'),
            expect.any(Array),
            { expectedVersion: 'v1' },
        );
        expect(ipcWebContentsSend).toHaveBeenCalledWith(
            'projects-updated',
            expect.anything(),
            result,
        );
    });

    it.each([
        ['/projects/first'],
        ['/projects/first', '/projects/first'],
        ['/projects/first', '/projects/unknown'],
    ])('rejects a stale or invalid pinned path set', async (...paths) => {
        const first = createProjectDetails({
            path: '/projects/first',
            pinned: true,
            pinned_order: 0,
        });
        const second = createProjectDetails({
            path: '/projects/second',
            pinned: true,
            pinned_order: 1,
        });
        getProjectsSnapshot.mockResolvedValue({
            projects: [first, second],
            version: 'v1',
        });

        await expect(reorderPinnedProjects(paths)).rejects.toThrow(
            'projects:pinning.errors.orderChanged',
        );
        expect(storeProjectsList).not.toHaveBeenCalled();
    });

    it('retries a write conflict against the latest matching pinned set', async () => {
        const first = createProjectDetails({
            path: '/projects/first',
            pinned: true,
            pinned_order: 0,
        });
        const second = createProjectDetails({
            path: '/projects/second',
            pinned: true,
            pinned_order: 1,
        });
        getProjectsSnapshot
            .mockResolvedValueOnce({
                projects: [first, second],
                version: 'v1',
            })
            .mockResolvedValueOnce({
                projects: [first, second],
                version: 'v2',
            });
        storeProjectsList
            .mockRejectedValueOnce(
                new JsonStoreConflictError('/config/projects.json'),
            )
            .mockImplementationOnce(async (_path, projects) => projects);

        await reorderPinnedProjects([second.path, first.path]);

        expect(storeProjectsList).toHaveBeenCalledTimes(2);
        expect(storeProjectsList).toHaveBeenLastCalledWith(
            path.resolve('/config', 'projects.json'),
            expect.any(Array),
            { expectedVersion: 'v2' },
        );
    });
});

describe('removeProject', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        getDefaultDirs.mockReturnValue({ configDir: '/config' });
        removeProjectEditor.mockResolvedValue(undefined);
        removeProjectFromList.mockResolvedValue([]);
        writeProjectLauncherConfig.mockResolvedValue(undefined);
    });

    it('preserves project launcher metadata when removing a project', async () => {
        const project: ProjectDetails = {
            name: 'Demo',
            path: '/projects/demo',
            version: '4.3-stable',
            version_number: 4.3,
            renderer: 'FORWARD_PLUS',
            editor_settings_path: '',
            editor_settings_file: '',
            last_opened: new Date('2024-05-06T07:08:09.000Z'),
            open_windowed: false,
            release: {
                version: '4.3-stable',
                version_number: 4.3,
                install_path: '/godot',
                editor_path: '/godot/godot',
                platform: 'darwin',
                arch: 'arm64',
                mono: false,
                prerelease: false,
                config_version: 5,
                published_at: null,
                valid: true,
            },
            launch_path: '/project/editor/Godot.app',
            config_version: 5,
            codeEditorId: 'vscode',
            withGit: false,
            valid: true,
        };

        await removeProject(project);

        expect(writeProjectLauncherConfig).not.toHaveBeenCalled();
        expect(removeProjectFromList).toHaveBeenCalledWith(
            path.resolve('/config', 'projects.json'),
            '/projects/demo',
        );
    });

    it('removes local state without attempting a sidecar write', async () => {
        const project = createProjectDetails();
        writeProjectLauncherConfig.mockRejectedValue(
            new Error('Sidecar is read-only'),
        );

        await expect(removeProject(project)).resolves.toEqual([]);

        expect(removeProjectEditor).toHaveBeenCalledWith(project);
        expect(removeProjectFromList).toHaveBeenCalledWith(
            path.resolve('/config', 'projects.json'),
            '/projects/demo',
        );
    });
});

describe('renameProject', () => {
    const createProject = (overrides: Partial<ProjectDetails> = {}) =>
        ({
            name: 'Demo',
            path: '/projects/demo',
            version: '4.2',
            version_number: 4.2,
            renderer: 'FORWARD_PLUS',
            editor_settings_path: '/launcher/editors/Demo/editor_data',
            editor_settings_file:
                '/launcher/editors/Demo/editor_data/editor_settings-4.2.tres',
            last_opened: null,
            open_windowed: false,
            release: {
                version: '4.2',
                version_number: 4.2,
                install_path: '/godot',
                editor_path: '/godot/godot.exe',
                platform: 'win32',
                arch: 'x86_64',
                mono: false,
                prerelease: false,
                config_version: 5,
                published_at: null,
                valid: true,
            },
            launch_path: '/launcher/editors/Demo/godot.exe',
            config_version: 5,
            codeEditorId: null,
            withGit: false,
            valid: true,
            ...overrides,
        }) satisfies ProjectDetails;

    beforeEach(() => {
        vi.clearAllMocks();
        writeProjectLauncherConfig.mockResolvedValue(undefined);
        getDefaultDirs.mockReturnValue({ configDir: '/config' });
        windowMock = { webContents: {} };
        getMainWindow.mockReturnValue(windowMock);
        updateGodotProjectName.mockResolvedValue(undefined);
        storeProjectsList.mockImplementation(
            async (_path, projects, _options) => projects,
        );
    });

    it('renames the launcher project name by path', async () => {
        const project = createProject();
        getProjectsSnapshot.mockResolvedValue({
            projects: [project],
            version: 'v1',
        });

        const result = await renameProject(project, {
            name: ' Renamed Demo ',
            renameGodotProject: false,
        });

        expect(result.success).toBe(true);
        expect(result.project).toEqual(
            expect.objectContaining({
                name: 'Renamed Demo',
                path: '/projects/demo',
                launch_path: '/launcher/editors/Demo/godot.exe',
                editor_settings_path: '/launcher/editors/Demo/editor_data',
                editor_settings_file:
                    '/launcher/editors/Demo/editor_data/editor_settings-4.2.tres',
            }),
        );
        expect(updateGodotProjectName).not.toHaveBeenCalled();
        expect(writeProjectLauncherConfig).toHaveBeenCalledWith(
            project.path,
            expect.objectContaining({ projectName: 'Renamed Demo' }),
        );
        expect(storeProjectsList).toHaveBeenCalledWith(
            path.resolve('/config', 'projects.json'),
            expect.arrayContaining([
                expect.objectContaining({
                    name: 'Renamed Demo',
                    path: '/projects/demo',
                }),
            ]),
            expect.objectContaining({ expectedVersion: 'v1' }),
        );
        expect(ipcWebContentsSend).toHaveBeenCalledWith(
            'projects-updated',
            windowMock.webContents,
            expect.any(Array),
        );
    });

    it('renames the launcher and Godot project names together', async () => {
        const project = createProject();
        getProjectsSnapshot.mockResolvedValue({
            projects: [project],
            version: 'v1',
        });

        const result = await renameProject(project, {
            name: 'Renamed Demo',
            renameGodotProject: true,
        });

        expect(result.success).toBe(true);
        expect(updateGodotProjectName).toHaveBeenCalledWith(
            '/projects/demo',
            'Renamed Demo',
        );
        expect(result.project?.name).toBe('Renamed Demo');
    });

    it('rejects duplicate launcher names from other project paths', async () => {
        const project = createProject();
        getProjectsSnapshot.mockResolvedValue({
            projects: [
                project,
                createProject({
                    name: 'Existing Name',
                    path: '/projects/existing',
                }),
            ],
            version: 'v1',
        });

        const result = await renameProject(project, {
            name: 'Existing Name',
            renameGodotProject: true,
        });

        expect(result).toEqual(
            expect.objectContaining({
                success: false,
                errorField: 'name',
            }),
        );
        expect(updateGodotProjectName).not.toHaveBeenCalled();
        expect(storeProjectsList).not.toHaveBeenCalled();
    });

    it('reports Godot project rename failures on the Godot field', async () => {
        const project = createProject();
        getProjectsSnapshot.mockResolvedValue({
            projects: [project],
            version: 'v1',
        });
        updateGodotProjectName.mockRejectedValue(
            new Error('Cannot write file'),
        );

        const result = await renameProject(project, {
            name: 'Renamed Demo',
            renameGodotProject: true,
        });

        expect(result).toEqual({
            success: false,
            error: 'Cannot write file',
            errorField: 'godot',
        });
        expect(storeProjectsList).not.toHaveBeenCalled();
    });

    it('retries when the project list changes while renaming', async () => {
        const project = createProject();
        getProjectsSnapshot
            .mockResolvedValueOnce({ projects: [project], version: 'v1' })
            .mockResolvedValueOnce({ projects: [project], version: 'v2' });
        storeProjectsList
            .mockRejectedValueOnce(
                new JsonStoreConflictError('/config/projects.json'),
            )
            .mockImplementationOnce(
                async (_path, projects, _options) => projects,
            );

        const result = await renameProject(project, {
            name: 'Renamed Demo',
            renameGodotProject: false,
        });

        expect(result.success).toBe(true);
        expect(storeProjectsList).toHaveBeenCalledTimes(2);
    });

    it('reads the current Godot project name', async () => {
        const project = createProject();
        readGodotProjectName.mockResolvedValue('Demo');

        await expect(getProjectGodotName(project)).resolves.toBe('Demo');
        expect(readGodotProjectName).toHaveBeenCalledWith('/projects/demo');
    });
});

describe('setProjectCodeEditor', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        getDefaultDirs.mockReturnValue({ configDir: '/config' });
        getAssetPath.mockReturnValue('/assets');
        windowMock = { webContents: {} };
        getMainWindow.mockReturnValue(windowMock);
        // By default, have storeProjectsList return the updated array it was
        // called with. Tests that need special behavior can override this.
        storeProjectsList.mockImplementation(
            async (_p: string, updated: ProjectDetails[]) =>
                updated as ProjectDetails[],
        );

        integrationMocks.assertIntegrationSelectable.mockResolvedValue(
            undefined,
        );
        integrationMocks.applyToProject.mockImplementation(
            async (_id, context) => ({
                editorSettingsFile: context.editorSettingsFile,
                recoveredConfigFiles: [],
            }),
        );
        integrationMocks.disableForProject.mockResolvedValue(undefined);
        writeProjectLauncherConfig.mockResolvedValue(undefined);
    });
    it('enables VS Code integration using existing editor settings', async () => {
        const project: ProjectDetails = {
            name: 'Demo',
            path: '/projects/demo',
            version: '4.2',
            version_number: 4.2,
            renderer: 'FORWARD_PLUS',
            editor_settings_path: '/projects/demo/editor_data',
            editor_settings_file:
                '/projects/demo/editor_data/editor_settings-4.2.tres',
            last_opened: null,
            open_windowed: false,
            release: {
                version: '4.2',
                version_number: 4.2,
                install_path: '/godot',
                editor_path: '/godot/godot.exe',
                platform: 'win32',
                arch: 'x86_64',
                mono: true,
                prerelease: false,
                config_version: 5,
                published_at: null,
                valid: true,
            },
            launch_path: '/godot/godot.exe',
            config_version: 5,
            codeEditorId: null,
            withGit: false,
            valid: true,
        };

        const storedProjects = [
            JSON.parse(JSON.stringify(project)) as ProjectDetails,
        ];

        getProjectsSnapshot.mockResolvedValue({
            projects: storedProjects,
            version: 'v1',
        });
        storeProjectsList.mockImplementation(
            async (_p: string, updated: ProjectDetails[]) =>
                updated as ProjectDetails[],
        );
        getProjectDefinition.mockReturnValue({
            editorConfigFilename: () => 'editor_settings-4.2.tres',
            editorConfigFormat: 3,
            resources: [],
            projectFilename: 'project.godot',
            configVersion: 5,
            defaultRenderer: 'FORWARD_PLUS',
        });
        existsSync.mockImplementation(
            (target: unknown) =>
                target ===
                '/projects/demo/editor_data/editor_settings-4.2.tres',
        );

        const result = await setProjectCodeEditor(
            project,
            'vscode',
            codeEditorIntegrationService,
        );

        expect(integrationMocks.applyToProject).toHaveBeenCalledWith(
            'vscode',
            expect.objectContaining({
                projectPath: '/projects/demo',
                godotLaunchPath: '/godot/godot.exe',
                godotVersion: 4.2,
                mono: true,
            }),
        );
        expect(writeProjectLauncherConfig).not.toHaveBeenCalled();
        expect(storeProjectsList).toHaveBeenCalledWith(
            path.resolve('/config', 'projects.json'),
            expect.any(Array),
            expect.objectContaining({ expectedVersion: 'v1' }),
        );
        expect(ipcWebContentsSend).toHaveBeenCalledWith(
            'projects-updated',
            windowMock.webContents,
            expect.any(Array),
        );
        expect(result.codeEditorId).toBe('vscode');
    });

    it('passes the previous editor when switching integrations', async () => {
        const project = createProjectDetails({ codeEditorId: 'vscode' });
        getProjectsSnapshot.mockResolvedValue({
            projects: [project],
            version: 'v1',
        });
        getProjectDefinition.mockReturnValue({
            editorConfigFilename: () => 'editor_settings-4.3.tres',
            editorConfigFormat: 3,
            resources: [],
            projectFilename: 'project.godot',
            configVersion: 5,
            defaultRenderer: 'FORWARD_PLUS',
        });

        await setProjectCodeEditor(
            project,
            'vscodium',
            codeEditorIntegrationService,
        );

        expect(integrationMocks.applyToProject).toHaveBeenCalledWith(
            'vscodium',
            expect.objectContaining({ previousCodeEditorId: 'vscode' }),
        );
    });

    it('persists the local selection without writing the sidecar', async () => {
        const project: ProjectDetails = {
            name: 'Demo',
            path: '/projects/demo',
            version: '4.2',
            version_number: 4.2,
            renderer: 'FORWARD_PLUS',
            editor_settings_path: '/projects/demo/editor_data',
            editor_settings_file:
                '/projects/demo/editor_data/editor_settings-4.2.tres',
            last_opened: null,
            open_windowed: false,
            release: {
                version: '4.2',
                version_number: 4.2,
                install_path: '/godot',
                editor_path: '/godot/godot.exe',
                platform: 'win32',
                arch: 'x86_64',
                mono: false,
                prerelease: false,
                config_version: 5,
                published_at: null,
                valid: true,
            },
            launch_path: '/godot/godot.exe',
            config_version: 5,
            codeEditorId: null,
            withGit: false,
            valid: true,
        };

        getProjectsSnapshot.mockResolvedValue({
            projects: [JSON.parse(JSON.stringify(project)) as ProjectDetails],
            version: 'v1',
        });
        getProjectDefinition.mockReturnValue({
            editorConfigFilename: () => 'editor_settings-4.2.tres',
            editorConfigFormat: 3,
            resources: [],
            projectFilename: 'project.godot',
            configVersion: 5,
            defaultRenderer: 'FORWARD_PLUS',
        });
        writeProjectLauncherConfig.mockRejectedValueOnce(
            new Error('Cannot write .godotlauncher'),
        );

        await expect(
            setProjectCodeEditor(
                project,
                'vscode',
                codeEditorIntegrationService,
            ),
        ).resolves.toMatchObject({ codeEditorId: 'vscode' });

        expect(integrationMocks.applyToProject).toHaveBeenCalledOnce();
        expect(writeProjectLauncherConfig).not.toHaveBeenCalled();
        expect(storeProjectsList).toHaveBeenCalledOnce();
        expect(project.codeEditorId).toBe('vscode');
    });
    it('returns recovered VS Code config files when enabling integration', async () => {
        const project: ProjectDetails = {
            name: 'Demo',
            path: '/projects/demo',
            version: '4.2',
            version_number: 4.2,
            renderer: 'FORWARD_PLUS',
            editor_settings_path: '/projects/demo/editor_data',
            editor_settings_file:
                '/projects/demo/editor_data/editor_settings-4.2.tres',
            last_opened: null,
            open_windowed: false,
            release: {
                version: '4.2',
                version_number: 4.2,
                install_path: '/godot',
                editor_path: '/godot/godot.exe',
                platform: 'win32',
                arch: 'x86_64',
                mono: true,
                prerelease: false,
                config_version: 5,
                published_at: null,
                valid: true,
            },
            launch_path: '/godot/godot.exe',
            config_version: 5,
            codeEditorId: null,
            withGit: false,
            valid: true,
        };

        getProjectsSnapshot.mockResolvedValue({
            projects: [JSON.parse(JSON.stringify(project)) as ProjectDetails],
            version: 'v1',
        });
        getProjectDefinition.mockReturnValue({
            editorConfigFilename: () => 'editor_settings-4.2.tres',
            editorConfigFormat: 3,
            resources: [],
            projectFilename: 'project.godot',
            configVersion: 5,
            defaultRenderer: 'FORWARD_PLUS',
        });
        existsSync.mockImplementation(
            (target: unknown) =>
                target ===
                '/projects/demo/editor_data/editor_settings-4.2.tres',
        );

        integrationMocks.applyToProject.mockResolvedValue({
            editorSettingsFile:
                '/projects/demo/editor_data/editor_settings-4.2.tres',
            recoveredConfigFiles: [
                '.vscode/settings.json.1712345678901.bad',
                '.vscode/launch.json.1712345678902.bad',
                '.vscode/extensions.json.1712345678903.bad',
            ],
        });
        const result = await setProjectCodeEditor(
            project,
            'vscode',
            codeEditorIntegrationService,
        );

        expect(result.recoveredCodeEditorConfigFiles).toEqual([
            '.vscode/settings.json.1712345678901.bad',
            '.vscode/launch.json.1712345678902.bad',
            '.vscode/extensions.json.1712345678903.bad',
        ]);
    });

    it('creates editor settings when enabling VS Code with no existing file', async () => {
        const project: ProjectDetails = {
            name: 'Demo',
            path: '/projects/demo',
            version: '4.2',
            version_number: 4.2,
            renderer: 'FORWARD_PLUS',
            editor_settings_path: '',
            editor_settings_file: '',
            last_opened: null,
            open_windowed: false,
            release: {
                version: '4.2',
                version_number: 4.2,
                install_path: '/godot',
                editor_path: '/godot/godot.exe',
                platform: 'win32',
                arch: 'x86_64',
                mono: false,
                prerelease: false,
                config_version: 5,
                published_at: null,
                valid: true,
            },
            launch_path: '/godot/godot.exe',
            config_version: 5,
            codeEditorId: null,
            withGit: false,
            valid: true,
        };

        const storedProjects = [
            JSON.parse(JSON.stringify(project)) as ProjectDetails,
        ];

        getProjectsSnapshot.mockResolvedValue({
            projects: storedProjects,
            version: 'v1',
        });
        storeProjectsList.mockImplementation(
            async (_p: string, updated: ProjectDetails[]) =>
                updated as ProjectDetails[],
        );
        getProjectDefinition.mockReturnValue({
            editorConfigFilename: () => 'editor_settings-4.2.tres',
            editorConfigFormat: 3,
            resources: [],
            projectFilename: 'project.godot',
            configVersion: 5,
            defaultRenderer: 'FORWARD_PLUS',
        });
        existsSync.mockReturnValue(false);

        integrationMocks.applyToProject.mockResolvedValue({
            editorSettingsFile:
                '/projects/demo/editor_data/editor_settings-4.2.tres',
            recoveredConfigFiles: [],
        });
        const result = await setProjectCodeEditor(
            project,
            'vscode',
            codeEditorIntegrationService,
        );

        expect(integrationMocks.applyToProject).toHaveBeenCalledOnce();
        expect(result.editor_settings_file).toBe(
            '/projects/demo/editor_data/editor_settings-4.2.tres',
        );
        expect(result.editor_settings_path).toBe('/projects/demo/editor_data');
    });

    it('retries when VS Code toggle races with concurrent updates', async () => {
        const project: ProjectDetails = {
            name: 'Demo',
            path: '/projects/demo',
            version: '4.2',
            version_number: 4.2,
            renderer: 'FORWARD_PLUS',
            editor_settings_path: '/projects/demo/editor_data',
            editor_settings_file:
                '/projects/demo/editor_data/editor_settings-4.2.tres',
            last_opened: null,
            open_windowed: false,
            release: {
                version: '4.2',
                version_number: 4.2,
                install_path: '/godot',
                editor_path: '/godot/godot.exe',
                platform: 'win32',
                arch: 'x86_64',
                mono: true,
                prerelease: false,
                config_version: 5,
                published_at: null,
                valid: true,
            },
            launch_path: '/godot/godot.exe',
            config_version: 5,
            codeEditorId: null,
            withGit: false,
            valid: true,
        };

        const storedProjects = [
            JSON.parse(JSON.stringify(project)) as ProjectDetails,
        ];

        getProjectsSnapshot
            .mockResolvedValueOnce({ projects: storedProjects, version: 'v1' })
            .mockResolvedValueOnce({ projects: storedProjects, version: 'v2' });
        storeProjectsList
            .mockRejectedValueOnce(
                new JsonStoreConflictError('/config/projects.json'),
            )
            .mockImplementationOnce(
                async (_p: string, updated: ProjectDetails[]) =>
                    updated as ProjectDetails[],
            );
        getProjectDefinition.mockReturnValue({
            editorConfigFilename: () => 'editor_settings-4.2.tres',
            editorConfigFormat: 3,
            resources: [],
            projectFilename: 'project.godot',
            configVersion: 5,
            defaultRenderer: 'FORWARD_PLUS',
        });
        existsSync.mockReturnValue(true);

        await setProjectCodeEditor(
            project,
            'vscode',
            codeEditorIntegrationService,
        );

        expect(storeProjectsList).toHaveBeenCalledTimes(2);
    });

    it('disables VS Code integration by toggling the external editor flag', async () => {
        const project: ProjectDetails = {
            name: 'Demo',
            path: '/projects/demo',
            version: '4.2',
            version_number: 4.2,
            renderer: 'FORWARD_PLUS',
            editor_settings_path: '/projects/demo/editor_data',
            editor_settings_file:
                '/projects/demo/editor_data/editor_settings-4.2.tres',
            last_opened: null,
            open_windowed: false,
            release: {
                version: '4.2',
                version_number: 4.2,
                install_path: '/godot',
                editor_path: '/godot/godot.exe',
                platform: 'win32',
                arch: 'x86_64',
                mono: false,
                prerelease: false,
                config_version: 5,
                published_at: null,
                valid: true,
            },
            launch_path: '/godot/godot.exe',
            config_version: 5,
            codeEditorId: null,
            withGit: false,
            valid: true,
        };

        const storedProjects = [
            JSON.parse(JSON.stringify(project)) as ProjectDetails,
        ];

        getProjectsSnapshot.mockResolvedValue({
            projects: storedProjects,
            version: 'v1',
        });
        storeProjectsList.mockImplementation(
            async (_p: string, updated: ProjectDetails[]) =>
                updated as ProjectDetails[],
        );
        existsSync.mockImplementation(
            (target: unknown) =>
                target ===
                '/projects/demo/editor_data/editor_settings-4.2.tres',
        );

        const result = await setProjectCodeEditor(
            project,
            null,
            codeEditorIntegrationService,
        );

        expect(integrationMocks.disableForProject).toHaveBeenCalledWith(
            '/projects/demo/editor_data/editor_settings-4.2.tres',
            'standard',
        );
        expect(writeProjectLauncherConfig).not.toHaveBeenCalled();
        expect(result.codeEditorId).toBeNull();
    });

    it.each(['disabled', 'unavailable'])(
        'rejects a directly requested %s integration before project mutation',
        async (state) => {
            const project = createProjectDetails({
                codeEditorId: null,
                launch_path: '/godot/godot.exe',
            });
            getProjectsSnapshot.mockResolvedValue({
                projects: [project],
                version: 'v1',
            });
            integrationMocks.assertIntegrationSelectable.mockRejectedValue(
                new Error(`Visual Studio Code is ${state}.`),
            );

            await expect(
                setProjectCodeEditor(
                    project,
                    'vscode',
                    codeEditorIntegrationService,
                ),
            ).rejects.toThrow(`Visual Studio Code is ${state}.`);

            expect(integrationMocks.applyToProject).not.toHaveBeenCalled();
            expect(writeProjectLauncherConfig).not.toHaveBeenCalled();
            expect(storeProjectsList).not.toHaveBeenCalled();
        },
    );

    it('keeps an already selected disabled integration as a no-op', async () => {
        const project = createProjectDetails();
        getProjectsSnapshot.mockResolvedValue({
            projects: [project],
            version: 'v1',
        });
        integrationMocks.assertIntegrationSelectable.mockRejectedValue(
            new Error('Visual Studio Code is disabled.'),
        );

        const result = await setProjectCodeEditor(
            project,
            'vscode',
            codeEditorIntegrationService,
        );

        expect(result.codeEditorId).toBe('vscode');
        expect(
            integrationMocks.assertIntegrationSelectable,
        ).not.toHaveBeenCalled();
        expect(writeProjectLauncherConfig).not.toHaveBeenCalled();
    });

    it.each([
        {
            selection: 'known integration',
            project: {
                codeEditorId: null,
            },
            requestedId: 'vscode' as const,
        },
        {
            selection: 'None',
            project: {
                codeEditorId: 'vscode' as const,
            },
            requestedId: null,
        },
    ])(
        'persists explicit $selection locally without writing the sidecar',
        async ({ project: projectOverrides, requestedId }) => {
            const project = createProjectDetails(projectOverrides);
            getProjectsSnapshot.mockResolvedValue({
                projects: [project],
                version: 'v1',
            });
            getProjectDefinition.mockReturnValue({
                editorConfigFilename: () => 'editor_settings-4.3.tres',
                editorConfigFormat: 3,
                resources: [],
                projectFilename: 'project.godot',
                configVersion: 5,
                defaultRenderer: 'FORWARD_PLUS',
            });

            await setProjectCodeEditor(
                project,
                requestedId,
                codeEditorIntegrationService,
            );

            expect(project.codeEditorId).toBe(requestedId);
            expect(writeProjectLauncherConfig).not.toHaveBeenCalled();
        },
    );

    it('throws when VS Code is not installed', async () => {
        const project: ProjectDetails = {
            name: 'Demo',
            path: '/projects/demo',
            version: '4.2',
            version_number: 4.2,
            renderer: 'FORWARD_PLUS',
            editor_settings_path: '',
            editor_settings_file: '',
            last_opened: null,
            open_windowed: false,
            release: {
                version: '4.2',
                version_number: 4.2,
                install_path: '/godot',
                editor_path: '/godot/godot.exe',
                platform: 'win32',
                arch: 'x86_64',
                mono: false,
                prerelease: false,
                config_version: 5,
                published_at: null,
                valid: true,
            },
            launch_path: '/godot/godot.exe',
            config_version: 5,
            codeEditorId: null,
            withGit: false,
            valid: true,
        };

        const storedProjects = [
            JSON.parse(JSON.stringify(project)) as ProjectDetails,
        ];

        getProjectsSnapshot.mockResolvedValue({
            projects: storedProjects,
            version: 'v1',
        });
        storeProjectsList.mockResolvedValue(storedProjects);
        getProjectDefinition.mockReturnValue({
            editorConfigFilename: () => 'editor_settings-4.2.tres',
            editorConfigFormat: 3,
            resources: [],
            projectFilename: 'project.godot',
            configVersion: 5,
            defaultRenderer: 'FORWARD_PLUS',
        });

        integrationMocks.applyToProject.mockRejectedValue(
            new Error('Visual Studio Code installation was not found.'),
        );
        await expect(
            setProjectCodeEditor(
                project,
                'vscode',
                codeEditorIntegrationService,
            ),
        ).rejects.toThrow('Visual Studio Code installation was not found.');
        expect(storeProjectsList).not.toHaveBeenCalled();
    });
});

describe('resetProjectCodeEditorConfig', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        getDefaultDirs.mockReturnValue({ configDir: '/config' });
        windowMock = { webContents: {} };
        getMainWindow.mockReturnValue(windowMock);
        storeProjectsList.mockImplementation(
            async (_path: string, projects: ProjectDetails[]) => projects,
        );
        integrationMocks.assertIntegrationSelectable.mockResolvedValue(
            undefined,
        );
        getProjectDefinition.mockReturnValue({
            editorConfigFilename: () => 'editor_settings-4.3.tres',
            editorConfigFormat: 3,
            resources: [],
            projectFilename: 'project.godot',
            configVersion: 5,
            defaultRenderer: 'FORWARD_PLUS',
        });
    });

    it('reapplies the persisted editor without running switch cleanup', async () => {
        const project = createProjectDetails({
            codeEditorId: 'vscodium',
            editor_settings_file:
                '/project/editor/editor_data/editor_settings-4.3.tres',
            editor_settings_path: '/project/editor/editor_data',
        });
        getProjectsSnapshot.mockResolvedValue({
            projects: [structuredClone(project)],
            version: 'v1',
        });
        integrationMocks.applyToProject.mockResolvedValue({
            editorSettingsFile: project.editor_settings_file,
            recoveredConfigFiles: ['.vscode/launch.json.1.bad'],
        });

        const result = await resetProjectCodeEditorConfig(
            project,
            codeEditorIntegrationService,
        );

        expect(
            integrationMocks.assertIntegrationSelectable,
        ).toHaveBeenCalledWith('vscodium');
        expect(integrationMocks.applyToProject).toHaveBeenCalledWith(
            'vscodium',
            expect.objectContaining({
                projectPath: project.path,
                previousCodeEditorId: null,
            }),
        );
        expect(result).toMatchObject({
            codeEditorId: 'vscodium',
            recoveredCodeEditorConfigFiles: ['.vscode/launch.json.1.bad'],
        });
        expect(storeProjectsList).toHaveBeenCalledWith(
            expect.stringContaining('projects.json'),
            expect.any(Array),
            { expectedVersion: 'v1' },
        );
    });

    it('rejects reset when the project has no selected editor', async () => {
        const project = createProjectDetails({ codeEditorId: null });
        getProjectsSnapshot.mockResolvedValue({
            projects: [project],
            version: 'v1',
        });

        await expect(
            resetProjectCodeEditorConfig(project, codeEditorIntegrationService),
        ).rejects.toThrow('projects:setCodeEditor.errors.noEditorSelected');

        expect(integrationMocks.applyToProject).not.toHaveBeenCalled();
        expect(storeProjectsList).not.toHaveBeenCalled();
    });
});

describe('initializeProjectGit', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        getDefaultDirs.mockReturnValue({ configDir: '/config' });
        windowMock = { webContents: {} };
        getMainWindow.mockReturnValue(windowMock);
    });

    it('initializes git repository and updates project metadata', async () => {
        const storedProject: ProjectDetails = {
            name: 'Demo',
            path: '/projects/demo',
            version: '4.2',
            version_number: 4.2,
            renderer: 'FORWARD_PLUS',
            editor_settings_path: '',
            editor_settings_file: '',
            last_opened: null,
            open_windowed: false,
            release: {
                version: '4.2',
                version_number: 4.2,
                install_path: '/godot',
                editor_path: '/godot/godot.exe',
                platform: 'win32',
                arch: 'x86_64',
                mono: false,
                prerelease: false,
                config_version: 5,
                published_at: null,
                valid: true,
            },
            launch_path: '/godot/godot.exe',
            config_version: 5,
            codeEditorId: null,
            withGit: false,
            valid: true,
        };

        const storedProjects = [storedProject];
        getProjectsSnapshot.mockResolvedValue({
            projects: storedProjects,
            version: 'v1',
        });
        storeProjectsList.mockImplementation(
            async (_path, projects, _options) => projects,
        );

        gitServiceMocks.init.mockResolvedValue(true);
        gitServiceMocks.inspectRepository
            .mockResolvedValueOnce({ status: 'not-a-repository' })
            .mockResolvedValueOnce({
                status: 'inside-work-tree',
                root: storedProject.path,
                isProjectRoot: true,
                kind: 'standard',
            });

        const result = await initializeProjectGit(
            { ...storedProject },
            gitService,
        );

        expect(gitServiceMocks.init).toHaveBeenCalledWith(storedProject.path);
        expect(storeProjectsList).toHaveBeenCalledWith(
            expect.stringContaining('projects.json'),
            expect.any(Array),
            expect.objectContaining({ expectedVersion: 'v1' }),
        );
        const persisted = storeProjectsList.mock
            .calls[0][1] as ProjectDetails[];
        expect(persisted[0].withGit).toBe(true);
        expect(ipcWebContentsSend).toHaveBeenCalledWith(
            'projects-updated',
            windowMock.webContents,
            expect.arrayContaining([
                expect.objectContaining({
                    path: storedProject.path,
                    withGit: true,
                }),
            ]),
        );
        expect(result.project.withGit).toBe(true);
        expect(result.gitSetup.status).toBe('initialized');
    });

    it('throws when git initialization fails', async () => {
        const storedProject: ProjectDetails = {
            name: 'Demo',
            path: '/projects/demo',
            version: '4.2',
            version_number: 4.2,
            renderer: 'FORWARD_PLUS',
            editor_settings_path: '',
            editor_settings_file: '',
            last_opened: null,
            open_windowed: false,
            release: {
                version: '4.2',
                version_number: 4.2,
                install_path: '/godot',
                editor_path: '/godot/godot.exe',
                platform: 'win32',
                arch: 'x86_64',
                mono: false,
                prerelease: false,
                config_version: 5,
                published_at: null,
                valid: true,
            },
            launch_path: '/godot/godot.exe',
            config_version: 5,
            codeEditorId: null,
            withGit: false,
            valid: true,
        };

        getProjectsSnapshot.mockResolvedValue({
            projects: [storedProject],
            version: 'v1',
        });
        gitServiceMocks.init.mockResolvedValue(false);
        gitServiceMocks.inspectRepository.mockResolvedValue({
            status: 'not-a-repository',
        });

        await expect(
            initializeProjectGit({ ...storedProject }, gitService),
        ).rejects.toThrow('projects:initGit.errors.initFailed');

        expect(storeProjectsList).not.toHaveBeenCalled();
        expect(ipcWebContentsSend).not.toHaveBeenCalled();
    });

    it('accepts an enclosing repository without initializing Git', async () => {
        const storedProject = createProjectDetails({
            path: '/projects/parent/demo',
            withGit: false,
        });
        getProjectsSnapshot.mockResolvedValue({
            projects: [storedProject],
            version: 'v1',
        });
        storeProjectsList.mockImplementation(
            async (_path, projects, _options) => projects,
        );
        gitServiceMocks.inspectRepository.mockResolvedValue({
            status: 'inside-work-tree',
            root: '/projects/parent',
            isProjectRoot: false,
            kind: 'standard',
        });

        const result = await initializeProjectGit(storedProject, gitService);

        expect(result.project.withGit).toBe(true);
        expect(result.gitSetup).toEqual({
            status: 'existing-repository',
            root: '/projects/parent',
            isProjectRoot: false,
            kind: 'standard',
        });
        expect(gitServiceMocks.init).not.toHaveBeenCalled();
    });
});

describe('project Git identity', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        getDefaultDirs.mockReturnValue({ configDir: '/config' });
    });

    it('reports repository and inherited identity sources', async () => {
        const project = createProjectDetails({
            path: '/projects/demo',
            withGit: true,
        });
        getProjectsSnapshot.mockResolvedValue({
            projects: [project],
            version: 'v1',
        });
        gitServiceMocks.inspectRepository.mockResolvedValue({
            status: 'inside-work-tree',
            root: project.path,
            isProjectRoot: true,
            kind: 'standard',
        });
        gitServiceMocks.getIdentity.mockResolvedValue({
            name: 'Local Name',
            email: 'inherited@example.com',
        });
        gitServiceMocks.getLocalIdentity.mockResolvedValue({
            name: 'Local Name',
            email: '',
        });

        await expect(
            getProjectGitIdentity(project, gitService),
        ).resolves.toEqual(
            expect.objectContaining({
                status: 'available',
                canUpdate: true,
                name: { value: 'Local Name', source: 'repository' },
                email: {
                    value: 'inherited@example.com',
                    source: 'inherited',
                },
            }),
        );
    });

    it.each([
        {
            root: '/projects',
            isProjectRoot: false,
            kind: 'standard' as const,
        },
        {
            root: '/projects/demo',
            isProjectRoot: true,
            kind: 'linked-worktree' as const,
        },
    ])('refuses local updates for $kind repositories', async (inspection) => {
        const project = createProjectDetails({
            path: '/projects/demo',
            withGit: true,
        });
        getProjectsSnapshot.mockResolvedValue({
            projects: [project],
            version: 'v1',
        });
        gitServiceMocks.inspectRepository.mockResolvedValue({
            status: 'inside-work-tree',
            ...inspection,
        });

        await expect(
            setProjectGitIdentity(
                project,
                { name: 'Mario', email: 'mario@example.com' },
                gitService,
            ),
        ).rejects.toThrow(
            'projects:editProject.sourceControl.updateNotAllowed',
        );
        expect(gitServiceMocks.setIdentity).not.toHaveBeenCalled();
    });

    it('updates an exact repository root and returns refreshed identity', async () => {
        const project = createProjectDetails({
            path: '/projects/demo',
            withGit: true,
        });
        getProjectsSnapshot.mockResolvedValue({
            projects: [project],
            version: 'v1',
        });
        gitServiceMocks.inspectRepository.mockResolvedValue({
            status: 'inside-work-tree',
            root: project.path,
            isProjectRoot: true,
            kind: 'submodule',
        });
        gitServiceMocks.setIdentity.mockResolvedValue(true);
        gitServiceMocks.getIdentity.mockResolvedValue({
            name: 'Mario',
            email: 'mario@example.com',
        });
        gitServiceMocks.getLocalIdentity.mockResolvedValue({
            name: 'Mario',
            email: 'mario@example.com',
        });

        const result = await setProjectGitIdentity(
            project,
            { name: ' Mario ', email: ' mario@example.com ' },
            gitService,
        );

        expect(gitServiceMocks.setIdentity).toHaveBeenCalledWith(
            ' Mario ',
            ' mario@example.com ',
            'repository',
            project.path,
        );
        expect(result).toMatchObject({ status: 'available', canUpdate: true });
    });
});
