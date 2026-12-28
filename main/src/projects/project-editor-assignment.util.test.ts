import path from 'node:path';
import type {
    InstalledRelease,
    ProjectDetails,
    ProjectEditorSelectionExpectation,
} from '@shared/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CodeEditorIntegrationService } from '../codeEditorIntegration/codeEditorIntegration.service.js';
import { t } from '../i18n/index.js';
import { assignProjectEditor } from './project-editor-assignment.util.js';
import type { ProjectsStore } from './projects.store.js';

vi.mock('../i18n/index.js', () => ({ t: vi.fn((key: string) => key) }));

const fsMocks = vi.hoisted(() => ({
    existsSync: vi.fn(),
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

const userPreferencesMocks = vi.hoisted(() => ({
    getUserPreferences: vi.fn(),
}));

vi.mock('../commands/userPreferences.js', () => userPreferencesMocks);

const projectUtilsMocks = vi.hoisted(() => ({
    getProjectsSnapshot: vi.fn(),
    getStoredProjectsList: vi.fn(),
    storeProjectsList: vi.fn(),
}));

const godotUtilsMocks = vi.hoisted(() => ({
    DEFAULT_PROJECT_DEFINITION: new Map(),
    getProjectDefinition: vi.fn(),
    SetProjectEditorRelease: vi.fn(),
}));

vi.mock('../utils/godot.utils.js', () => godotUtilsMocks);

const projectLauncherConfigMocks = vi.hoisted(() => ({
    writeProjectLauncherConfig: vi.fn(),
}));

vi.mock('../utils/projectLauncherConfig.utils.js', () => ({
    writeProjectLauncherConfig:
        projectLauncherConfigMocks.writeProjectLauncherConfig,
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

vi.mock('electron-log', () => ({
    default: { debug: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const { existsSync } = fsMocks;
const { getDefaultDirs } = platformMocks;
const { getUserPreferences } = userPreferencesMocks;
const { getProjectsSnapshot, storeProjectsList } = projectUtilsMocks;
const { getProjectDefinition, SetProjectEditorRelease } = godotUtilsMocks;
const codeEditorIntegrationService = {
    getSelectionEligibility: vi.fn(),
    scanIntegration: vi.fn(),
    applyToProject: vi.fn(),
    disableForProject: vi.fn(),
} as unknown as CodeEditorIntegrationService;

const integrationMocks = codeEditorIntegrationService as unknown as {
    getSelectionEligibility: ReturnType<typeof vi.fn>;
    scanIntegration: ReturnType<typeof vi.fn>;
    applyToProject: ReturnType<typeof vi.fn>;
    disableForProject: ReturnType<typeof vi.fn>;
};

const { writeProjectLauncherConfig } = projectLauncherConfigMocks;
const projectsStore = {
    update: vi.fn(async (mutator) => {
        const { projects } = await getProjectsSnapshot();
        const updated = await mutator(projects);
        return storeProjectsList('/config/projects.json', updated);
    }),
} as unknown as ProjectsStore;

/**
 * Calls the shared editor assignment utility with the canonical test store.
 *
 * @param project - Project to update.
 * @param release - Replacement editor release.
 * @param codeEditors - Code editor integration facade.
 * @param expectedEditor - Optional current selection required for repair.
 */
function setProjectEditor(
    project: ProjectDetails,
    release: InstalledRelease,
    codeEditors: CodeEditorIntegrationService,
    expectedEditor?: ProjectEditorSelectionExpectation,
) {
    return assignProjectEditor(
        project,
        release,
        codeEditors,
        projectsStore,
        expectedEditor,
    );
}

describe('setProjectEditor', () => {
    let mockProject: ProjectDetails;
    let mockNewRelease: InstalledRelease;
    let mockOldRelease: InstalledRelease;

    beforeEach(() => {
        vi.clearAllMocks();

        mockOldRelease = {
            version: '4.2-stable',
            version_number: 4.2,
            install_path: '/install/4.2',
            editor_path: '/install/4.2/Godot',
            platform: 'linux',
            arch: 'x86_64',
            mono: false,
            prerelease: false,
            config_version: 5,
            published_at: null,
            valid: true,
        };

        mockNewRelease = {
            version: '4.3-stable',
            version_number: 4.3,
            install_path: '/install/4.3',
            editor_path: '/install/4.3/Godot',
            platform: 'linux',
            arch: 'x86_64',
            mono: true,
            prerelease: false,
            config_version: 5,
            published_at: null,
            valid: true,
        };

        mockProject = {
            name: 'Test Project',
            version: '4.2-stable',
            version_number: 4.2,
            renderer: 'FORWARD_PLUS',
            path: '/fake/project',
            editor_settings_path: '/fake/editor/data',
            editor_settings_file: '/fake/editor/data/editor_settings-4.2.tres',
            last_opened: null,
            release: mockOldRelease,
            launch_path: '/fake/launch/old',
            config_version: 5,
            codeEditorId: 'vscode',
            withGit: false,
            valid: true,
        };

        getDefaultDirs.mockReturnValue({
            configDir: '/config',
            dataDir: '',
            projectDir: '',
            prefsPath: '',
            releaseCachePath: '',
            installedReleasesCachePath: '',
            prereleaseCachePath: '',
        });

        getUserPreferences.mockResolvedValue({
            prefs_version: 1,
            install_location: '/install',
            config_location: '',
            projects_location: '',
            post_launch_action: 'none',
            auto_check_updates: false,
            auto_start: false,
            start_in_tray: false,
            confirm_project_remove: false,
            first_run: false,
        });

        getProjectsSnapshot.mockResolvedValue({
            projects: [mockProject],
            version: 'v1',
        });
        storeProjectsList.mockImplementation(
            async (_path, projects, _options) => projects,
        );

        getProjectDefinition.mockReturnValue({
            editorConfigFilename: () => 'editor_settings-4.3.tres',
            editorConfigFormat: 3,
        });

        SetProjectEditorRelease.mockResolvedValue('/fake/launch/new');

        existsSync.mockReturnValue(true);

        writeProjectLauncherConfig.mockResolvedValue(undefined);
        integrationMocks.scanIntegration.mockResolvedValue({
            integrationId: 'vscode',
            path: '/usr/bin/code',
            version: null,
        });
        integrationMocks.applyToProject.mockImplementation(
            async (_id, context) => ({
                editorSettingsFile: context.editorSettingsFile,
                recoveredConfigFiles: [],
            }),
        );
        integrationMocks.disableForProject.mockResolvedValue(undefined);
    });

    it('should successfully change project editor version', async () => {
        const result = await setProjectEditor(
            mockProject,
            mockNewRelease,
            codeEditorIntegrationService,
        );

        expect(result.success).toBe(true);
        expect(result.projects).toBeDefined();
        expect(result.projects?.[0].version).toBe('4.3-stable');
        expect(result.projects?.[0].release.version).toBe('4.3-stable');
        expect(writeProjectLauncherConfig).toHaveBeenCalledWith(
            '/fake/project',
            expect.objectContaining({
                release: expect.objectContaining({ version: '4.3-stable' }),
                launcherVersion: '1.0.0',
            }),
        );
    });

    it('should not return additionalInfo in the result', async () => {
        const result = await setProjectEditor(
            mockProject,
            mockNewRelease,
            codeEditorIntegrationService,
        );

        expect(result.success).toBe(true);
        expect(result).not.toHaveProperty('additionalInfo');
    });

    it('delegates the target Godot settings file to the selected integration', async () => {
        existsSync.mockReturnValue(false);

        const result = await setProjectEditor(
            mockProject,
            mockNewRelease,
            codeEditorIntegrationService,
        );

        expect(result.success).toBe(true);
        expect(integrationMocks.applyToProject).toHaveBeenCalledWith(
            'vscode',
            expect.objectContaining({
                editorSettingsFile: expect.stringContaining(
                    'editor_settings-4.3.tres',
                ),
            }),
        );
    });

    it('should reuse the existing editor folder when the project name changes', async () => {
        mockProject.name = 'Renamed Project';
        mockProject.exportTemplateMode = 'separate';

        const result = await setProjectEditor(
            mockProject,
            mockNewRelease,
            codeEditorIntegrationService,
        );

        expect(result.success).toBe(true);
        expect(SetProjectEditorRelease).toHaveBeenCalledWith(
            path.dirname('/fake/launch/old'),
            mockNewRelease,
            mockOldRelease,
            'separate',
            undefined,
        );
    });

    it('sanitises the name-derived editor folder fallback', async () => {
        mockProject.name = 'COM1.data';
        mockProject.launch_path = '';
        mockProject.editor_settings_file = '';
        mockProject.editor_settings_path = '';
        mockProject.codeEditorId = null;

        const result = await setProjectEditor(
            mockProject,
            mockNewRelease,
            codeEditorIntegrationService,
        );

        expect(result.success).toBe(true);
        expect(SetProjectEditorRelease).toHaveBeenCalledWith(
            path.resolve('/install/.editor_config/_COM1.data'),
            mockNewRelease,
            mockOldRelease,
            undefined,
            undefined,
        );
    });

    it.each(['vscode', 'vscodium'] as const)(
        'applies the selected %s integration',
        async (integrationId) => {
            existsSync.mockReturnValue(true);
            mockProject.codeEditorId = integrationId;

            const result = await setProjectEditor(
                mockProject,
                mockNewRelease,
                codeEditorIntegrationService,
            );

            expect(result.success).toBe(true);
            expect(integrationMocks.applyToProject).toHaveBeenCalledWith(
                integrationId,
                expect.objectContaining({ projectPath: '/fake/project' }),
            );
        },
    );

    it('passes the changed Godot editor context to the integration', async () => {
        const result = await setProjectEditor(
            mockProject,
            mockNewRelease,
            codeEditorIntegrationService,
        );

        expect(result.success).toBe(true);
        expect(integrationMocks.applyToProject).toHaveBeenCalledWith(
            'vscode',
            expect.objectContaining({
                projectPath: '/fake/project',
                godotLaunchPath: '/fake/launch/new',
                godotVersion: 4.3,
                mono: true,
            }),
        );
    });

    it('applies project-specific integration configuration once', async () => {
        const result = await setProjectEditor(
            mockProject,
            mockNewRelease,
            codeEditorIntegrationService,
        );

        expect(result.success).toBe(true);
        expect(integrationMocks.applyToProject).toHaveBeenCalledOnce();
    });

    it('passes .NET flavor changes to the integration', async () => {
        const result = await setProjectEditor(
            mockProject,
            mockNewRelease,
            codeEditorIntegrationService,
        );

        expect(result.success).toBe(true);
        expect(integrationMocks.applyToProject).toHaveBeenCalledWith(
            'vscode',
            expect.objectContaining({ mono: true }),
        );
    });

    it('passes standard flavor changes to the integration', async () => {
        mockNewRelease.mono = false;

        const result = await setProjectEditor(
            mockProject,
            mockNewRelease,
            codeEditorIntegrationService,
        );

        expect(result.success).toBe(true);
        expect(integrationMocks.applyToProject).toHaveBeenCalledWith(
            'vscode',
            expect.objectContaining({ mono: false }),
        );
    });

    it('disables external editor settings when no integration is selected', async () => {
        mockProject.codeEditorId = null;

        const result = await setProjectEditor(
            mockProject,
            mockNewRelease,
            codeEditorIntegrationService,
        );

        expect(result.success).toBe(true);
        expect(integrationMocks.applyToProject).not.toHaveBeenCalled();
        expect(integrationMocks.disableForProject).toHaveBeenCalledWith(
            expect.stringContaining('editor_settings-4.3.tres'),
            'dotnet',
        );
    });

    it('preserves selection when the integration executable is unavailable', async () => {
        integrationMocks.scanIntegration.mockResolvedValue(null);

        const result = await setProjectEditor(
            mockProject,
            mockNewRelease,
            codeEditorIntegrationService,
        );

        expect(result.success).toBe(true);
        expect(integrationMocks.applyToProject).not.toHaveBeenCalled();
        expect(result.projects?.[0].codeEditorId).toBe('vscode');
    });

    it('reapplies an already selected integration when globally disabled but installed', async () => {
        integrationMocks.getSelectionEligibility.mockResolvedValue('disabled');

        const result = await setProjectEditor(
            mockProject,
            mockNewRelease,
            codeEditorIntegrationService,
        );

        expect(result.success).toBe(true);
        expect(integrationMocks.getSelectionEligibility).not.toHaveBeenCalled();
        expect(integrationMocks.scanIntegration).toHaveBeenCalledWith('vscode');
        expect(integrationMocks.applyToProject).toHaveBeenCalledWith(
            'vscode',
            expect.objectContaining({ projectPath: '/fake/project' }),
        );
    });

    it('should return error when trying to use same release', async () => {
        const result = await setProjectEditor(
            mockProject,
            mockOldRelease,
            codeEditorIntegrationService,
        );

        expect(result.success).toBe(true);
        expect(result.projects).toEqual([mockProject]);
        expect(SetProjectEditorRelease).not.toHaveBeenCalled();
        expect(integrationMocks.scanIntegration).not.toHaveBeenCalled();
        expect(writeProjectLauncherConfig).not.toHaveBeenCalled();
    });

    it('keeps the caller project unchanged when persistence fails', async () => {
        const originalProject = structuredClone(mockProject);
        storeProjectsList.mockRejectedValueOnce(new Error('write failed'));

        await expect(
            setProjectEditor(
                mockProject,
                mockNewRelease,
                codeEditorIntegrationService,
            ),
        ).rejects.toThrow('write failed');

        expect(mockProject).toEqual(originalProject);
    });

    it('should return error when project is not found', async () => {
        getProjectsSnapshot.mockResolvedValue({ projects: [], version: 'v1' });

        const result = await setProjectEditor(
            mockProject,
            mockNewRelease,
            codeEditorIntegrationService,
        );

        expect(result.success).toBe(false);
        expect(result.error).toBeDefined();
    });

    it.each(['version', 'custom'] as const)(
        'skips a repair after a %s selection change',
        async (change) => {
            const replacementProject = {
                ...mockProject,
                release: {
                    ...mockProject.release,
                    ...(change === 'version'
                        ? { version: '4.4-stable' }
                        : { source: 'custom' as const }),
                },
            };
            getProjectsSnapshot.mockResolvedValue({
                projects: [replacementProject],
                version: 'v1',
            });

            const result = await setProjectEditor(
                mockProject,
                mockNewRelease,
                codeEditorIntegrationService,
                { version: mockOldRelease.version, mono: mockOldRelease.mono },
            );

            expect(result).toEqual({
                success: true,
                projects: [replacementProject],
            });
            expect(SetProjectEditorRelease).not.toHaveBeenCalled();
            expect(writeProjectLauncherConfig).not.toHaveBeenCalled();
        },
    );

    it('skips a repair when the project was removed', async () => {
        getProjectsSnapshot.mockResolvedValue({ projects: [], version: 'v1' });

        const result = await setProjectEditor(
            mockProject,
            mockNewRelease,
            codeEditorIntegrationService,
            { version: mockOldRelease.version, mono: mockOldRelease.mono },
        );

        expect(result).toEqual({ success: true, projects: [] });
        expect(SetProjectEditorRelease).not.toHaveBeenCalled();
        expect(writeProjectLauncherConfig).not.toHaveBeenCalled();
    });

    it('includes the migration guide when rejecting a different major version', async () => {
        mockNewRelease.version = '5.0-stable';
        mockNewRelease.version_number = 5.0;

        const result = await setProjectEditor(
            mockProject,
            mockNewRelease,
            codeEditorIntegrationService,
        );

        expect(result.success).toBe(false);
        expect(result.error).toBe(
            'projects:changeEditor.errors.differentMajorVersion',
        );
        expect(t).toHaveBeenCalledWith(result.error, {
            migrationGuideUrl:
                'https://docs.godotengine.org/en/stable/tutorials/migrating/index.html',
        });
    });

    it('passes mono true when switching from standard to .NET', async () => {
        mockProject.release.mono = false;
        mockNewRelease.mono = true;
        existsSync.mockReturnValue(true);

        const result = await setProjectEditor(
            mockProject,
            mockNewRelease,
            codeEditorIntegrationService,
        );

        expect(result.success).toBe(true);
        expect(integrationMocks.applyToProject).toHaveBeenCalledWith(
            'vscode',
            expect.objectContaining({ mono: true }),
        );
    });

    it('passes mono false when switching from .NET to standard', async () => {
        mockProject.release.mono = true;
        mockNewRelease.mono = false;
        existsSync.mockReturnValue(true);

        const result = await setProjectEditor(
            mockProject,
            mockNewRelease,
            codeEditorIntegrationService,
        );

        expect(result.success).toBe(true);
        expect(integrationMocks.applyToProject).toHaveBeenCalledWith(
            'vscode',
            expect.objectContaining({ mono: false }),
        );
    });
});
