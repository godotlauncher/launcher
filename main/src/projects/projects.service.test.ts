vi.mock(
    '../tool-integration/integrations/terminal/terminal.service.js',
    () => ({ TerminalService: class {} }),
);

import * as path from 'node:path';
import type { InstalledRelease, ProjectDetails } from '@shared/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    addProject: vi.fn(),
    checkAllProjectsValid: vi.fn(),
    checkAndUpdateProjectHealth: vi.fn(),
    checkProjectHealth: vi.fn(),
    checkProjectValid: vi.fn(),
    createProject: vi.fn(),
    exportProjectEditorSettings: vi.fn(),
    getProjectGitIdentity: vi.fn(),
    getProjectGodotName: vi.fn(),
    getProjectsDetails: vi.fn(),
    inspectCreateProjectDestination: vi.fn(),
    inspectCreateProjectRepository: vi.fn(),
    importProjectEditorSettings: vi.fn(),
    initializeProjectGit: vi.fn(),
    launchProject: vi.fn(),
    removeProject: vi.fn(),
    renameProject: vi.fn(),
    reorderPinnedProjects: vi.fn(),
    resetProjectCodeEditorConfig: vi.fn(),
    setProjectCodeEditor: vi.fn(),
    setProjectEditor: vi.fn(),
    setProjectGitIdentity: vi.fn(),
    setProjectPinned: vi.fn(),
    setProjectWindowed: vi.fn(),
    ipcWebContentsSend: vi.fn(),
    ipcSendToMainWindowSync: vi.fn(),
    removeProjectEditor: vi.fn(),
    updateGodotProjectName: vi.fn(),
    updateLinuxTray: vi.fn(),
    getMainWindow: vi.fn(),
    writeProjectLauncherConfig: vi.fn(),
    hasProjectHealthChanged: vi.fn(),
    getInstalledEditors: vi.fn(),
    getProjectDefinition: vi.fn(),
    getUserPreferences: vi.fn(),
    setProjectEditorRelease: vi.fn(),
    probeProjectLspPort: vi.fn(),
    usesLinkedGodotOnLinux: vi.fn(),
    readEditorPortHosts: vi.fn(),
    selectProjectLspPort: vi.fn(),
    syncProjectLspWorkspace: vi.fn(),
    syncProjectDebugProfile: vi.fn(),
    hasConflictingProjectPortOverride: vi.fn(),
    readEffectiveEditorPorts: vi.fn(),
    readStoredEditorPorts: vi.fn(),
    updateGodotEditorPorts: vi.fn(),
}));

const fsMocks = vi.hoisted(() => ({
    existsSync: vi.fn(),
}));

vi.mock('node:fs', () => ({
    existsSync: fsMocks.existsSync,
}));

vi.mock('electron', () => ({
    app: { getVersion: () => '1.0.0' },
}));
vi.mock('electron-log', () => ({
    default: { warn: vi.fn() },
}));

vi.mock('../checks.js', () => ({
    checkAndUpdateProjectHealth: mocks.checkAndUpdateProjectHealth,
    checkAndUpdateProjects: mocks.checkAllProjectsValid,
    checkProjectHealth: mocks.checkProjectHealth,
    checkProjectValid: mocks.checkProjectValid,
    hasProjectHealthChanged: mocks.hasProjectHealthChanged,
}));
vi.mock('../commands/projectEditorSettings.js', () => ({
    exportProjectEditorSettings: mocks.exportProjectEditorSettings,
    importProjectEditorSettings: mocks.importProjectEditorSettings,
}));
vi.mock('../commands/userPreferences.js', () => ({
    getUserPreferences: mocks.getUserPreferences,
}));
vi.mock('../codeEditorIntegration/codeEditorIntegration.service.js', () => ({
    CodeEditorIntegrationService: class CodeEditorIntegrationService {},
}));
vi.mock('../helpers/tray.helper.js', () => ({
    updateLinuxTray: mocks.updateLinuxTray,
}));
vi.mock('../i18n/index.js', () => ({
    t: (key: string, values?: { name?: string }) =>
        values?.name ? `${key}:${values.name}` : key,
}));
vi.mock('../mainWindow.js', () => ({
    getMainWindow: mocks.getMainWindow,
}));
vi.mock('../services/tray-availability.service.js', () => ({
    TrayAvailabilityService: class TrayAvailabilityService {},
}));
vi.mock('../tool-integration/integrations/git/git.service.js', () => ({
    GitService: class GitService {},
}));
vi.mock('../utils/godot.utils.js', () => ({
    DEFAULT_PROJECT_DEFINITION: new Map(),
    getProjectDefinition: mocks.getProjectDefinition,
    removeProjectEditor: mocks.removeProjectEditor,
    SetProjectEditorRelease: mocks.setProjectEditorRelease,
}));
vi.mock('../utils/godotProject.utils.js', () => ({
    readGodotProjectName: mocks.getProjectGodotName,
    updateGodotProjectName: mocks.updateGodotProjectName,
}));
vi.mock('../utils/projectLauncherConfig.utils.js', () => ({
    writeProjectLauncherConfig: mocks.writeProjectLauncherConfig,
}));
vi.mock('../utils.js', () => ({
    ipcWebContentsSend: mocks.ipcWebContentsSend,
    ipcSendToMainWindowSync: mocks.ipcSendToMainWindowSync,
}));
vi.mock('./projects.store.js', () => ({
    ProjectsStore: class ProjectsStore {},
}));
vi.mock('./project-creation.service.js', () => ({
    ProjectCreationService: class ProjectCreationService {},
}));
vi.mock('./project-import.service.js', () => ({
    ProjectImportService: class ProjectImportService {},
}));
vi.mock('./project-lsp-port.util.js', () => ({
    linkedGodotSettingsDirectory: vi.fn(),
    probeProjectLspPort: mocks.probeProjectLspPort,
    selectProjectLspPort: mocks.selectProjectLspPort,
    usesLinkedGodotOnLinux: mocks.usesLinkedGodotOnLinux,
}));
vi.mock('./project-lsp-workspace.util.js', () => ({
    syncProjectLspWorkspace: mocks.syncProjectLspWorkspace,
    syncProjectDebugProfile: mocks.syncProjectDebugProfile,
    validateProjectPortCleanup: async () => {},
}));
vi.mock('../utils/godotProject/editorSettings.utils.js', () => ({
    hasConflictingProjectPortOverride: mocks.hasConflictingProjectPortOverride,
    readEditorPortHosts: mocks.readEditorPortHosts,
    readEffectiveEditorPorts: mocks.readEffectiveEditorPorts,
    readStoredEditorPorts: mocks.readStoredEditorPorts,
    updateGodotEditorPorts: mocks.updateGodotEditorPorts,
}));

import { ProjectEditorService } from './project-editor.service.js';
import { ProjectGitService } from './project-git.service.js';
import { ProjectsService } from './projects.service.js';

describe('ProjectsService', () => {
    const codeEditors = {
        id: 'code-editors',
        scanIntegration: vi.fn(),
        rescanIntegration: vi.fn(),
        applyToProject: vi.fn(),
        disableForProject: vi.fn(),
    };
    const projectImport = { addProject: mocks.addProject };
    const git = {
        getIdentity: vi.fn(),
        getLocalIdentity: vi.fn(),
        init: vi.fn(),
        inspectRepository: vi.fn(),
        setIdentity: vi.fn(),
    };
    const projectCreation = {
        createProject: mocks.createProject,
        inspectCreateProjectDestination: mocks.inspectCreateProjectDestination,
        inspectCreateProjectRepository: mocks.inspectCreateProjectRepository,
    };
    const projectLaunch = { launchProject: vi.fn() };
    const installedEditors = {
        getInstalledEditors: mocks.getInstalledEditors,
    };
    const store = {
        list: vi.fn(),
        put: vi.fn(),
        remove: vi.fn(),
        replace: vi.fn(),
        snapshot: vi.fn(),
        update: vi.fn(),
    };
    const projectTags = {
        removeProjectAssignments: vi.fn().mockResolvedValue(undefined),
    };
    const remoteSources = {
        inspectPublicGitSource: vi.fn(),
        listConnectedRepositories: vi.fn(),
    };
    const remoteImport = {
        importRemoteProject: vi.fn(),
        cancelRemoteProjectImport: vi.fn(),
        resolveRemoteProjectClone: vi.fn(),
        setRemoteProjectGitIdentity: vi.fn(),
        initialiseRemoteProjectSubmodules: vi.fn(),
    };
    const projectPublication = {
        publish: vi.fn(),
        retry: vi.fn(),
    };
    const projectOrigins = {
        refreshGitHubLinks: vi.fn(),
    };
    let service: ProjectsService;

    beforeEach(() => {
        vi.clearAllMocks();
        mocks.usesLinkedGodotOnLinux.mockResolvedValue(false);
        mocks.readEditorPortHosts.mockResolvedValue({
            lsp: '127.0.0.1',
            remoteDebugger: '127.0.0.1',
        });
        mocks.readStoredEditorPorts.mockReset();
        mocks.selectProjectLspPort.mockReset();
        mocks.syncProjectLspWorkspace
            .mockReset()
            .mockResolvedValue({ owned: false, changed: false });
        mocks.syncProjectDebugProfile
            .mockReset()
            .mockResolvedValue({ owned: false, changed: false });
        mocks.probeProjectLspPort
            .mockReset()
            .mockImplementation(async (port) => port);
        mocks.updateGodotEditorPorts
            .mockReset()
            .mockResolvedValue({ previous: {} });
        mocks.getMainWindow.mockReturnValue({
            webContents: { id: 'web-contents' },
        });
        mocks.addProject.mockResolvedValue({ success: false });
        mocks.createProject.mockResolvedValue({ success: true });
        mocks.getInstalledEditors.mockResolvedValue([]);
        mocks.getUserPreferences.mockResolvedValue({
            install_location: '/install',
        });
        codeEditors.scanIntegration.mockResolvedValue(null);
        fsMocks.existsSync.mockReturnValue(true);
        store.list.mockResolvedValue([]);
        store.remove.mockResolvedValue([]);
        mocks.checkProjectHealth.mockImplementation(async (project) => project);
        mocks.hasProjectHealthChanged.mockReturnValue(false);
        mocks.checkAndUpdateProjectHealth.mockResolvedValue({
            projects: [],
            changed: false,
        });
        service = new ProjectsService(
            codeEditors as never,
            projectImport as never,
            git as never,
            projectCreation as never,
            projectLaunch as never,
            new ProjectEditorService(
                codeEditors as never,
                installedEditors as never,
                store as never,
            ),
            store as never,
            remoteSources as never,
            remoteImport as never,
            projectPublication as never,
            projectOrigins as never,
            projectTags as never,
            new ProjectGitService(git as never, store as never),
        );
    });

    it('refreshes safe project GitHub links through the origin index', async () => {
        projectOrigins.refreshGitHubLinks.mockResolvedValueOnce([
            {
                projectPath: '/projects/game',
                url: 'https://github.com/team/game',
            },
        ]);

        await expect(service.refreshProjectGitHubLinks()).resolves.toEqual([
            {
                projectPath: '/projects/game',
                url: 'https://github.com/team/game',
            },
        ]);
    });

    it('publishes the updated project list after adding a project', async () => {
        const projects = [{ path: '/projects/game' }] as ProjectDetails[];
        mocks.addProject.mockResolvedValueOnce({
            success: true,
            projects,
            newProject: projects[0],
        });

        await expect(
            service.addProject('/projects/game/project.godot'),
        ).resolves.toMatchObject({ success: true, projects });

        expect(mocks.ipcWebContentsSend).toHaveBeenCalledWith(
            'projects-updated',
            { id: 'web-contents' },
            projects,
        );
    });

    it('does not publish a project-list update after an add failure', async () => {
        mocks.addProject.mockResolvedValueOnce({
            success: false,
            error: 'invalid project',
        });

        await expect(
            service.addProject('/projects/game/project.godot'),
        ).resolves.toEqual({
            success: false,
            error: 'invalid project',
        });

        expect(mocks.ipcWebContentsSend).not.toHaveBeenCalled();
    });

    it('delegates Create Project repository inspection', async () => {
        const inspection = {
            status: 'inside-work-tree' as const,
            root: '/projects/parent',
            isProjectRoot: false,
            kind: 'standard' as const,
        };
        mocks.inspectCreateProjectRepository.mockResolvedValueOnce(inspection);

        await expect(
            service.inspectCreateProjectRepository(
                'Game',
                '/projects/parent/game',
            ),
        ).resolves.toEqual(inspection);
        expect(mocks.inspectCreateProjectRepository).toHaveBeenCalledWith(
            'Game',
            '/projects/parent/game',
        );
    });

    it('delegates Create Project destination inspection', async () => {
        const inspection = { status: 'available' as const };
        mocks.inspectCreateProjectDestination.mockResolvedValueOnce(inspection);

        await expect(
            service.inspectCreateProjectDestination(
                'Game',
                '/projects/parent/game',
            ),
        ).resolves.toEqual(inspection);
        expect(mocks.inspectCreateProjectDestination).toHaveBeenCalledWith(
            'Game',
            '/projects/parent/game',
        );
    });

    it('delegates create and import transactions to internal services', async () => {
        const release = { version: '4.5-stable' } as InstalledRelease;

        await service.createProject(
            'Game',
            release,
            'FORWARD_PLUS',
            'vscode',
            true,
            '/projects/game',
            { initialCommit: 'skip' },
            undefined,
        );
        await service.addProject('/projects/game');
        await service.importRemoteProject({
            source: 'public-git-url',
            url: 'https://example.com/game.git',
            parentDirectory: '/projects',
            directoryName: 'game',
        });
        await service.cancelRemoteProjectImport('job-id');
        await service.resolveRemoteProjectClone('job-id', 'keep');
        await service.setRemoteProjectGitIdentity('job-id', {
            name: 'Import User',
            email: 'import@example.com',
        });
        await service.initialiseRemoteProjectSubmodules('job-id');

        expect(mocks.createProject).toHaveBeenCalledWith(
            'Game',
            release,
            'FORWARD_PLUS',
            'vscode',
            true,
            '/projects/game',
            { initialCommit: 'skip' },
            undefined,
        );
        expect(mocks.addProject).toHaveBeenCalledWith(
            '/projects/game',
            undefined,
        );
        expect(remoteImport.importRemoteProject).toHaveBeenCalledOnce();
        expect(remoteImport.cancelRemoteProjectImport).toHaveBeenCalledWith(
            'job-id',
        );
        expect(remoteImport.resolveRemoteProjectClone).toHaveBeenCalledWith(
            'job-id',
            'keep',
        );
        expect(remoteImport.setRemoteProjectGitIdentity).toHaveBeenCalledWith(
            'job-id',
            { name: 'Import User', email: 'import@example.com' },
        );
        expect(
            remoteImport.initialiseRemoteProjectSubmodules,
        ).toHaveBeenCalledWith('job-id');
    });

    it.each([
        ['configured Git LFS', { status: 'configured' }, true],
        ['no configured Git LFS', { status: 'not-requested' }, false],
    ] as const)(
        'derives the publication LFS requirement from %s',
        async (_name, gitLfsSetup, requiresGitLfsUpload) => {
            const release = { version: '4.5-stable' } as InstalledRelease;
            const project = { path: '/projects/game' } as ProjectDetails;
            const publication = {
                providerId: 'github',
                connectionId: 'connection-id',
                accessTargetId: 'access-target-id',
                repositoryName: 'game',
            };
            mocks.createProject.mockResolvedValueOnce({
                success: true,
                projectDetails: project,
                gitSetup: {
                    status: 'initialized',
                    root: project.path,
                    isProjectRoot: true,
                    kind: 'standard',
                },
                gitLfsSetup,
            });
            projectPublication.publish.mockResolvedValueOnce({
                status: 'published',
                repository: {
                    owner: 'godotlauncher',
                    name: 'game',
                    webUrl: 'https://github.com/godotlauncher/game',
                },
            });

            await service.createProject(
                'Game',
                release,
                'FORWARD_PLUS',
                null,
                true,
                undefined,
                { initialCommit: 'create' },
                publication,
            );

            expect(projectPublication.publish).toHaveBeenCalledWith(
                project,
                publication,
                requiresGitLfsUpload,
                true,
            );
        },
    );

    it('reports publication only after successful local duplication without resetting its count', async () => {
        const project = { path: '/projects/copy' } as ProjectDetails;
        mocks.createProject.mockResolvedValueOnce({
            success: true,
            projectDetails: project,
            gitSetup: { status: 'initialized' },
        });
        projectPublication.publish.mockImplementationOnce(async () => {
            expect(
                mocks.ipcSendToMainWindowSync,
            ).toHaveBeenCalledExactlyOnceWith('project-copy-progress', {
                jobId: 'copy-job',
                stage: 'publishing',
                canCancel: false,
            });
            return {
                status: 'published',
                repository: {
                    owner: 'owner',
                    name: 'copy',
                    webUrl: 'https://github.com/owner/copy',
                },
            };
        });
        const result = await service.createProject(
            'Copy',
            { version: '4.5-stable' } as InstalledRelease,
            'FORWARD_PLUS',
            null,
            true,
            undefined,
            { initialCommit: 'create' },
            {
                providerId: 'github',
                connectionId: 'connection',
                accessTargetId: 'target',
                repositoryName: 'copy',
            },
            undefined,
            {
                projectPath: '/projects/source',
                jobId: 'copy-job',
                copyEditorSettings: true,
                copySaveData: false,
            },
        );
        expect(result.success).toBe(true);
    });

    it('never publishes a project created inside an enclosing repository', async () => {
        const release = { version: '4.5-stable' } as InstalledRelease;
        const project = { path: '/projects/parent/game' } as ProjectDetails;
        const publication = {
            providerId: 'github',
            connectionId: 'connection-id',
            accessTargetId: 'access-target-id',
            repositoryName: 'game',
        };
        mocks.createProject.mockResolvedValueOnce({
            success: true,
            projectDetails: project,
            gitSetup: {
                status: 'existing-repository',
                root: '/projects/parent',
                isProjectRoot: false,
                kind: 'standard',
            },
        });
        const result = await service.createProject(
            'Game',
            release,
            'FORWARD_PLUS',
            null,
            true,
            undefined,
            { initialCommit: 'create' },
            publication,
            { root: '/projects/parent' },
        );

        expect(mocks.createProject).toHaveBeenCalledWith(
            'Game',
            release,
            'FORWARD_PLUS',
            null,
            true,
            undefined,
            { initialCommit: 'create' },
            { root: '/projects/parent' },
        );
        expect(projectPublication.publish).not.toHaveBeenCalled();
        expect(result).toEqual({
            success: true,
            projectDetails: project,
            gitSetup: {
                status: 'existing-repository',
                root: '/projects/parent',
                isProjectRoot: false,
                kind: 'standard',
            },
            publication: { status: 'not-requested' },
        });
    });

    it('forwards the exact publication recovery action', async () => {
        const project = { path: '/projects/game' } as ProjectDetails;
        projectPublication.retry.mockResolvedValueOnce({
            projectDetails: project,
            publication: {
                status: 'failed',
                attemptId: 'attempt-id',
                stage: 'remote-create',
                reason: 'remote-creation-uncertain',
                recoveryAction: 'confirm-recovered-repository',
                canRetry: true,
                canEdit: false,
            },
        });

        await service.retryCreateProjectPublication(
            'attempt-id',
            undefined,
            'confirm-recovered-repository',
        );

        expect(projectPublication.retry).toHaveBeenCalledWith(
            'attempt-id',
            undefined,
            'confirm-recovered-repository',
        );
    });

    it('preserves stateless workflow arguments', async () => {
        const project = { path: '/projects/game' } as ProjectDetails;

        await service.getProjectGodotName(project);
        await service.exportProjectEditorSettings(project);
        await service.importProjectEditorSettings(project);
        await service.checkProjectValid(project);
        await service.checkAllProjectsValid();

        expect(mocks.getProjectGodotName).toHaveBeenCalledWith(project.path);
        expect(mocks.exportProjectEditorSettings).toHaveBeenCalledWith(project);
        expect(mocks.importProjectEditorSettings).toHaveBeenCalledWith(project);
        expect(mocks.checkProjectValid).toHaveBeenCalledWith(project, {}, git);
        expect(mocks.checkAllProjectsValid).toHaveBeenCalledWith(
            {},
            git,
            store,
        );
    });

    it('lists projects through the canonical store', async () => {
        const projects = [{ path: '/projects/game' }] as ProjectDetails[];
        store.list.mockResolvedValue(projects);

        await expect(service.getProjectsDetails()).resolves.toBe(projects);
    });

    it('publishes project health only when it changes', async () => {
        const projects = [{ path: '/projects/game' }] as ProjectDetails[];
        mocks.checkAndUpdateProjectHealth.mockResolvedValueOnce({
            projects,
            changed: true,
        });

        await service.refreshProjectHealth();

        expect(mocks.ipcWebContentsSend).toHaveBeenCalledWith(
            'projects-updated',
            { id: 'web-contents' },
            projects,
        );

        mocks.ipcWebContentsSend.mockClear();
        mocks.checkAndUpdateProjectHealth.mockResolvedValueOnce({
            projects,
            changed: false,
        });
        await service.refreshProjectHealth();

        expect(mocks.ipcWebContentsSend).not.toHaveBeenCalled();
    });

    it('persists and publishes a windowed-mode update once', async () => {
        const project = {
            path: '/projects/game',
            open_windowed: false,
        } as ProjectDetails;
        store.update.mockImplementation(async (mutator) => mutator([project]));

        const updated = await service.setProjectWindowed(project, true);

        expect(updated.open_windowed).toBe(true);
        expect(mocks.ipcWebContentsSend).toHaveBeenCalledOnce();
        expect(mocks.ipcWebContentsSend).toHaveBeenCalledWith(
            'projects-updated',
            { id: 'web-contents' },
            [expect.objectContaining({ open_windowed: true })],
        );
    });

    it('persists console mode without changing windowed mode', async () => {
        const project = {
            path: '/projects/game',
            open_windowed: true,
        } as ProjectDetails;
        store.update.mockImplementation(async (mutator) => mutator([project]));

        const updated = await service.setProjectLaunchWithConsole(
            project,
            true,
        );

        expect(updated).toMatchObject({
            launch_with_console: true,
            open_windowed: true,
        });
        expect(project.launch_with_console).toBeUndefined();
        expect(mocks.ipcWebContentsSend).toHaveBeenCalledOnce();
        expect(mocks.ipcWebContentsSend).toHaveBeenCalledWith(
            'projects-updated',
            { id: 'web-contents' },
            [
                expect.objectContaining({
                    launch_with_console: true,
                    open_windowed: true,
                }),
            ],
        );
    });

    it('does not mutate the project or publish when console persistence fails', async () => {
        const project = { path: '/projects/game' } as ProjectDetails;
        store.update.mockRejectedValue(new Error('write failed'));

        await expect(
            service.setProjectLaunchWithConsole(project, true),
        ).rejects.toThrow('write failed');
        expect(project.launch_with_console).toBeUndefined();
        expect(mocks.ipcWebContentsSend).not.toHaveBeenCalled();
    });

    it('does not publish when persistence fails', async () => {
        const project = { path: '/projects/game' } as ProjectDetails;
        store.update.mockRejectedValue(new Error('write failed'));

        await expect(service.setProjectPinned(project, true)).rejects.toThrow(
            'write failed',
        );
        expect(mocks.ipcWebContentsSend).not.toHaveBeenCalled();
    });

    describe('New status ownership', () => {
        let current: ProjectDetails[];
        let created: ProjectDetails;
        beforeEach(() => {
            created = {
                path: '/projects/game',
                name: 'Game',
                added_at: new Date('2026-10-19T10:00:00Z'),
                last_opened: null,
                is_new: true,
                pinned: false,
            } as ProjectDetails;
            current = [created];
            store.update.mockImplementation(async (mutator) => {
                current = await mutator(current);
                return current;
            });
        });

        it('clears and restores only New while preserving later pin and settings changes', async () => {
            const result = await service.clearProjectNewStatus(created);
            expect(result.project).toMatchObject({
                is_new: false,
                last_opened: null,
            });
            current = [
                {
                    ...current[0],
                    name: 'Renamed',
                    pinned: true,
                    pinned_order: 2,
                    open_windowed: true,
                },
            ];
            const restored = await service.undoClearProjectNewStatus(
                result.undoToken,
            );
            expect(restored).toMatchObject({
                is_new: true,
                last_opened: null,
                name: 'Renamed',
                pinned: true,
                pinned_order: 2,
                open_windowed: true,
            });
            await expect(
                service.undoClearProjectNewStatus(result.undoToken),
            ).rejects.toThrow('projects:newStatus.unavailable');
        });

        it.each(['imported', 'legacy', 'opened', 'removed', 'replaced'])(
            'rejects clearing a %s project from stale renderer data',
            async (state) => {
                if (state === 'imported')
                    current = [{ ...created, is_new: false }];
                if (state === 'legacy')
                    current = [{ ...created, is_new: undefined }];
                if (state === 'opened')
                    current = [{ ...created, last_opened: new Date() }];
                if (state === 'removed') current = [];
                if (state === 'replaced')
                    current = [
                        {
                            ...created,
                            added_at: new Date('2026-10-19T11:00:00Z'),
                        },
                    ];
                await expect(
                    service.clearProjectNewStatus(created),
                ).rejects.toThrow('projects:newStatus.unavailable');
                expect(mocks.ipcWebContentsSend).not.toHaveBeenCalled();
            },
        );

        it.each(['opened', 'removed', 'replaced'])(
            'does not restore New for a project that was %s',
            async (state) => {
                const { undoToken } =
                    await service.clearProjectNewStatus(created);
                if (state === 'opened')
                    current = [{ ...current[0], last_opened: new Date() }];
                if (state === 'removed') current = [];
                if (state === 'replaced')
                    current = [
                        {
                            ...current[0],
                            added_at: new Date('2026-10-19T11:00:00Z'),
                        },
                    ];
                await expect(
                    service.undoClearProjectNewStatus(undoToken),
                ).rejects.toThrow('projects:newStatus.unavailable');
                expect(current.some((project) => project.is_new)).toBe(false);
            },
        );

        it('keeps failed writes retryable and rejects an older clear identity', async () => {
            const first = await service.clearProjectNewStatus(created);
            store.update.mockRejectedValueOnce(new Error('write failed'));
            await expect(
                service.undoClearProjectNewStatus(first.undoToken),
            ).rejects.toThrow('write failed');
            expect(current[0].is_new).toBe(false);
            await service.undoClearProjectNewStatus(first.undoToken);
            const second = await service.clearProjectNewStatus(current[0]);
            expect(second.undoToken).not.toBe(first.undoToken);
            await expect(
                service.undoClearProjectNewStatus(first.undoToken),
            ).rejects.toThrow('projects:newStatus.unavailable');
            expect(current[0].is_new).toBe(false);
            await service.undoClearProjectNewStatus(second.undoToken);
            expect(current[0].is_new).toBe(true);
        });

        it('does not change New or publish a successful result when clearing cannot be saved', async () => {
            store.update.mockRejectedValueOnce(new Error('write failed'));
            await expect(
                service.clearProjectNewStatus(created),
            ).rejects.toThrow('write failed');
            expect(current[0].is_new).toBe(true);
            expect(mocks.ipcWebContentsSend).not.toHaveBeenCalled();
            await expect(
                service.undoClearProjectNewStatus('unknown'),
            ).rejects.toThrow('projects:newStatus.unavailable');
        });

        it('records the launch and consumes New Undo before a native launch failure', async () => {
            const { undoToken } = await service.clearProjectNewStatus(created);
            current = [{ ...current[0], valid: true, codeEditorId: null }];
            store.list.mockImplementation(async () => current);
            projectLaunch.launchProject.mockImplementationOnce(async () => {
                expect(current[0].last_opened).toBeInstanceOf(Date);
                expect(current[0].is_new).toBe(false);
                throw new Error('native launch failed');
            });
            mocks.ipcWebContentsSend.mockClear();

            await expect(service.launchProject(created)).rejects.toThrow(
                'native launch failed',
            );

            expect(current[0].last_opened).toBeInstanceOf(Date);
            await expect(
                service.undoClearProjectNewStatus(undoToken),
            ).rejects.toThrow('projects:newStatus.unavailable');
            expect(mocks.ipcWebContentsSend).not.toHaveBeenCalled();
        });

        it('keeps New Undo usable when recording a launch fails before dispatch', async () => {
            const { undoToken } = await service.clearProjectNewStatus(created);
            current = [{ ...current[0], valid: true, codeEditorId: null }];
            store.list.mockImplementation(async () => current);
            store.update.mockRejectedValueOnce(new Error('write failed'));
            mocks.ipcWebContentsSend.mockClear();

            await expect(service.launchProject(created)).rejects.toThrow(
                'write failed',
            );

            expect(projectLaunch.launchProject).not.toHaveBeenCalled();
            expect(mocks.ipcWebContentsSend).not.toHaveBeenCalled();
            expect(current[0].last_opened).toBeNull();
            await expect(
                service.undoClearProjectNewStatus(undoToken),
            ).resolves.toMatchObject({ is_new: true, last_opened: null });
        });
    });

    it.each([false, true])(
        'rejects a stale launch before changing port settings (registered at first lookup: %s)',
        async (registered) => {
            const project = {
                path: '/projects/stale',
                valid: true,
                codeEditorId: 'vscode',
                codeEditorLsp: { mode: 'automatic' },
            } as ProjectDetails;
            if (registered) {
                store.list.mockResolvedValueOnce([project]);
                store.update.mockImplementationOnce(async (mutate) =>
                    mutate([]),
                );
                codeEditors.rescanIntegration.mockResolvedValueOnce({
                    installation: {},
                });
            }

            await expect(service.launchProject(project)).resolves.toEqual({
                launched: false,
                reason: 'project_unavailable',
                project,
            });
            expect(projectLaunch.launchProject).not.toHaveBeenCalled();
            expect(mocks.syncProjectLspWorkspace).not.toHaveBeenCalled();
            expect(mocks.writeProjectLauncherConfig).not.toHaveBeenCalled();
        },
    );

    it('accepts each occupied Custom port for this launch without changing the saved ports', async () => {
        const project = {
            path: '/projects/lsp',
            valid: true,
            codeEditorId: 'vscode',
            editor_settings_file: '/projects/lsp/editor.tres',
            codeEditorLsp: {
                mode: 'manual',
                port: 41025,
                debugAdapter: 41026,
                remoteDebugger: 41027,
            },
            release: { version: '4.7-stable' },
            last_opened: null,
        } as ProjectDetails;
        const other = {
            ...project,
            path: '/projects/other',
            codeEditorLspAssignment: {
                mode: 'manual',
                port: 41025,
                ownsWorkspacePort: true,
                debugPorts: { remoteDebugger: { port: 41027 } },
            },
        } as ProjectDetails;
        let current = [project, other];
        store.list.mockImplementation(async () => current);
        const update = async (
            mutate: (projects: ProjectDetails[]) => Promise<ProjectDetails[]>,
        ) => {
            current = await mutate(current);
            return current;
        };
        store.update
            .mockImplementationOnce(update)
            .mockImplementationOnce(update)
            .mockImplementationOnce(update);
        for (let attempt = 0; attempt < 3; attempt++)
            codeEditors.rescanIntegration.mockResolvedValueOnce({
                installation: {},
            });
        const probe = async (port: number) => (port === 41027 ? port : null);
        mocks.probeProjectLspPort.mockImplementation(probe);
        mocks.syncProjectLspWorkspace.mockResolvedValueOnce({ owned: true });
        mocks.syncProjectDebugProfile.mockResolvedValueOnce({ owned: true });
        projectLaunch.launchProject.mockResolvedValueOnce({ launched: true });

        const firstLaunch = service.launchProject(project);
        await expect(service.launchProject(project)).resolves.toMatchObject({
            reason: 'project_starting',
        });
        const lsp = await firstLaunch;
        expect(lsp).toMatchObject({
            launched: false,
            reason: 'lsp_port_busy',
            port: 41025,
            busyPortKey: expect.any(String),
        });
        if (lsp.launched || lsp.reason !== 'lsp_port_busy' || !lsp.busyPortKey)
            throw new Error('Expected a busy Custom LSP port');
        const adapter = await service.launchProject(project, {
            acceptedBusyPorts: [lsp.busyPortKey],
        });
        expect(adapter).toMatchObject({
            launched: false,
            reason: 'lsp_port_busy',
            role: 'debugAdapter',
            port: 41026,
            busyPortKey: expect.any(String),
        });
        if (
            adapter.launched ||
            adapter.reason !== 'lsp_port_busy' ||
            !adapter.busyPortKey
        )
            throw new Error('Expected a separate Debug Adapter warning');
        expect(current[0]).toBe(project);
        expect(mocks.syncProjectLspWorkspace).not.toHaveBeenCalled();
        expect(mocks.updateGodotEditorPorts).not.toHaveBeenCalled();
        expect(projectLaunch.launchProject).not.toHaveBeenCalled();

        await expect(
            service.launchProject(project, {
                acceptedBusyPorts: [lsp.busyPortKey, adapter.busyPortKey],
            }),
        ).resolves.toEqual({ launched: true });
        expect(current[0].codeEditorLsp).toEqual(project.codeEditorLsp);
        expect(current[0].codeEditorLspAssignment).toMatchObject({
            port: 41025,
            debugPorts: {
                debugAdapter: { port: 41026 },
                remoteDebugger: { port: 41027 },
            },
        });
        await expect(service.launchProject(project)).resolves.toMatchObject({
            reason: 'project_starting',
        });
        expect(projectLaunch.launchProject).toHaveBeenCalledOnce();
    });

    it('checks project port overrides before changing settings or launching', async () => {
        const project = {
            path: '/projects/lsp',
            valid: true,
            codeEditorId: 'vscode',
            codeEditorLsp: {
                mode: 'manual',
                port: 41025,
                debugAdapter: 41026,
                remoteDebugger: 41027,
            },
            release: { version: '4.7-stable' },
        } as ProjectDetails;
        store.list.mockResolvedValueOnce([project]);
        store.update.mockImplementationOnce(async (mutate) =>
            mutate([project]),
        );
        codeEditors.rescanIntegration.mockResolvedValueOnce({
            installation: {},
        });
        mocks.hasConflictingProjectPortOverride.mockResolvedValueOnce(true);

        await expect(service.launchProject(project)).rejects.toThrow(
            'projectOverrideConflict',
        );
        expect(mocks.hasConflictingProjectPortOverride).toHaveBeenCalledWith(
            project.path,
            { lsp: 41025, debugAdapter: 41026, remoteDebugger: 41027 },
            '4.7-stable',
        );
        expect(mocks.updateGodotEditorPorts).not.toHaveBeenCalled();
        expect(mocks.syncProjectLspWorkspace).not.toHaveBeenCalled();
        expect(mocks.syncProjectDebugProfile).not.toHaveBeenCalled();
        expect(projectLaunch.launchProject).not.toHaveBeenCalled();
    });

    it('offers Default when Automatic encounters a Godot project override', async () => {
        const project = {
            path: '/projects/lsp',
            valid: true,
            codeEditorId: 'vscode',
            codeEditorLsp: { mode: 'automatic' },
            release: { version: '4.7-stable' },
        } as ProjectDetails;
        store.list.mockResolvedValueOnce([project]);
        store.update.mockImplementationOnce(async (mutate) => {
            const projects = [project];
            expect(await mutate(projects)).toBe(projects);
            return projects;
        });
        codeEditors.rescanIntegration.mockResolvedValueOnce({
            installation: {},
        });
        mocks.selectProjectLspPort
            .mockResolvedValueOnce(41025)
            .mockResolvedValueOnce(41026);
        mocks.hasConflictingProjectPortOverride.mockResolvedValueOnce(true);

        await expect(service.launchProject(project)).resolves.toEqual({
            launched: false,
            reason: 'lsp_project_override',
            project,
        });
        expect(mocks.updateGodotEditorPorts).not.toHaveBeenCalled();
        expect(mocks.syncProjectLspWorkspace).not.toHaveBeenCalled();
        expect(projectLaunch.launchProject).not.toHaveBeenCalled();
    });

    it('replaces occupied Automatic ports only after each saved port is confirmed', async () => {
        const project = {
            path: '/projects/lsp',
            valid: true,
            codeEditorId: 'vscode',
            codeEditorLsp: { mode: 'automatic' },
            codeEditorLspAssignment: {
                mode: 'automatic',
                port: 41025,
                ownsWorkspacePort: true,
                ownsDebugProfile: true,
                debugPorts: { debugAdapter: { port: 41026 } },
            },
            release: { version: '4.7-stable' },
        } as ProjectDetails;
        let current = [project];
        store.list.mockImplementation(async () => current);
        const update = async (
            mutate: (projects: ProjectDetails[]) => Promise<ProjectDetails[]>,
        ) => {
            current = await mutate(current);
            return current;
        };
        store.update
            .mockImplementationOnce(update)
            .mockImplementationOnce(update)
            .mockImplementationOnce(update);
        codeEditors.rescanIntegration
            .mockResolvedValueOnce({ installation: {} })
            .mockResolvedValueOnce({ installation: {} })
            .mockResolvedValueOnce({ installation: {} });
        mocks.probeProjectLspPort.mockImplementation(async (port) =>
            port === 41025 || port === 41026 ? null : port,
        );
        mocks.selectProjectLspPort
            .mockResolvedValueOnce(41027)
            .mockResolvedValueOnce(41028);
        mocks.syncProjectLspWorkspace.mockResolvedValueOnce({
            owned: true,
            changed: true,
        });
        mocks.syncProjectDebugProfile.mockResolvedValueOnce({
            owned: true,
            changed: true,
        });
        projectLaunch.launchProject.mockResolvedValueOnce({ launched: true });

        await expect(service.launchProject(project)).resolves.toMatchObject({
            port: 41025,
            canReassign: true,
        });
        await expect(
            service.launchProject(project, {
                reassignAutomaticPorts: { lsp: 41025 },
            }),
        ).resolves.toMatchObject({
            port: 41026,
            role: 'debugAdapter',
            canReassign: true,
        });
        expect(current[0]).toBe(project);
        expect(projectLaunch.launchProject).not.toHaveBeenCalled();

        await expect(
            service.launchProject(project, {
                reassignAutomaticPorts: { lsp: 41025, debugAdapter: 41026 },
            }),
        ).resolves.toEqual({ launched: true });
        expect(current[0].codeEditorLspAssignment).toMatchObject({
            mode: 'automatic',
            port: 41027,
            debugPorts: { debugAdapter: { port: 41028 } },
        });
    });

    it('requires confirmation to reassign a port in a shared managed settings file', async () => {
        const file = '/projects/editor_settings.tres';
        const project = {
            path: '/projects/lsp',
            valid: true,
            codeEditorId: 'vscode',
            editor_settings_file: file,
            codeEditorLsp: { mode: 'automatic' },
            codeEditorLspAssignment: {
                mode: 'automatic',
                port: 41025,
                ownsWorkspacePort: true,
                debugPorts: {
                    debugAdapter: {
                        port: 41026,
                        editorSettings: { file, previousPort: null },
                    },
                },
            },
        } as ProjectDetails;
        store.list.mockResolvedValueOnce([project]);
        store.update.mockImplementationOnce(async (mutate) =>
            mutate([project]),
        );
        codeEditors.rescanIntegration.mockResolvedValueOnce({
            installation: {},
        });
        mocks.readStoredEditorPorts.mockResolvedValueOnce({
            lsp: 41025,
            debugAdapter: 41026,
            remoteDebugger: null,
        });
        mocks.probeProjectLspPort.mockResolvedValueOnce(null);

        await expect(
            service.launchProject(project, {
                reassignAutomaticPorts: { lsp: 41025 },
            }),
        ).resolves.toMatchObject({ reason: 'lsp_settings_change' });
        expect(mocks.updateGodotEditorPorts).not.toHaveBeenCalled();
        expect(projectLaunch.launchProject).not.toHaveBeenCalled();
    });

    it('gives a specific recovery message when the managed editor settings file is missing', async () => {
        const project = {
            path: '/projects/lsp',
            valid: true,
            codeEditorId: 'vscodium',
            codeEditorLsp: { mode: 'automatic' },
        } as ProjectDetails;
        store.list.mockResolvedValue([project]);
        store.update.mockImplementationOnce(async (mutate) =>
            mutate([project]),
        );
        codeEditors.rescanIntegration.mockResolvedValueOnce({
            installation: {},
        });
        mocks.readEditorPortHosts.mockRejectedValueOnce(
            Object.assign(new Error('missing'), { code: 'ENOENT' }),
        );

        await expect(service.launchProject(project)).rejects.toThrow(
            'editorSettingsMissing',
        );
        expect(mocks.syncProjectLspWorkspace).not.toHaveBeenCalled();
        expect(projectLaunch.launchProject).not.toHaveBeenCalled();
    });

    it('checks a previously owned game debugger on its configured host before restoring Default', async () => {
        const editorSettings = {
            file: 'editor_settings.tres',
            previousPort: null,
        };
        const project = {
            path: '/projects/lsp',
            valid: true,
            codeEditorId: 'vscode',
            codeEditorLsp: { mode: 'default' },
            codeEditorLspAssignment: {
                mode: 'manual',
                port: 41025,
                ownsWorkspacePort: false,
                debugPorts: { remoteDebugger: { port: 41027, editorSettings } },
            },
        } as ProjectDetails;
        store.list.mockResolvedValueOnce([project]);
        store.update.mockImplementationOnce(async (mutate) =>
            mutate([project]),
        );
        codeEditors.rescanIntegration.mockResolvedValueOnce({
            installation: {},
        });
        mocks.readEditorPortHosts.mockResolvedValueOnce({
            lsp: '192.0.2.10',
            remoteDebugger: '192.0.2.10',
        });
        mocks.probeProjectLspPort.mockResolvedValueOnce(null);

        await expect(service.launchProject(project)).resolves.toMatchObject({
            reason: 'lsp_port_busy',
            role: 'remoteDebugger',
            previous: true,
        });
        expect(mocks.probeProjectLspPort).toHaveBeenCalledExactlyOnceWith(
            41027,
            '192.0.2.10',
        );
        expect(mocks.updateGodotEditorPorts).not.toHaveBeenCalled();
    });

    it('blocks rewriting Custom settings while an unchanged owned listener is busy', async () => {
        const file = '/projects/editor_settings.tres';
        const editorSettings = { file, previousPort: null };
        const project = {
            path: '/projects/lsp',
            valid: true,
            codeEditorId: 'vscode',
            editor_settings_file: file,
            codeEditorLsp: {
                mode: 'manual',
                port: 41025,
                debugAdapter: 41026,
                remoteDebugger: 41028,
            },
            codeEditorLspAssignment: {
                mode: 'manual',
                port: 41025,
                ownsWorkspacePort: true,
                editorSettings,
                debugPorts: { remoteDebugger: { port: 41027, editorSettings } },
            },
        } as ProjectDetails;
        store.list
            .mockResolvedValueOnce([project])
            .mockResolvedValueOnce([project]);
        const update = async (
            mutate: (projects: ProjectDetails[]) => Promise<ProjectDetails[]>,
        ) => mutate([project]);
        store.update
            .mockImplementationOnce(update)
            .mockImplementationOnce(update);
        codeEditors.rescanIntegration
            .mockResolvedValueOnce({ installation: {} })
            .mockResolvedValueOnce({ installation: {} });
        const confirmation = await service.launchProject(project);
        expect(confirmation).toMatchObject({ reason: 'lsp_settings_change' });
        if (
            confirmation.launched ||
            confirmation.reason !== 'lsp_settings_change'
        )
            throw new Error('Expected confirmation before changing the port');

        mocks.probeProjectLspPort.mockResolvedValueOnce(null);
        await expect(
            service.launchProject(project, {
                confirmedPortChange: confirmation.confirmationKey,
            }),
        ).resolves.toEqual({
            launched: false,
            reason: 'lsp_port_busy',
            project,
            port: 41025,
            previous: true,
        });
        expect(mocks.updateGodotEditorPorts).not.toHaveBeenCalled();
        expect(projectLaunch.launchProject).not.toHaveBeenCalled();
    });

    it.each(['lsp', 'debugAdapter'] as const)(
        'checks a drifted LSP port before changing the settings file owned through %s',
        async (owner) => {
            const file = '/projects/editor_settings.tres';
            const project = {
                path: '/projects/lsp',
                valid: true,
                codeEditorId: 'vscode',
                editor_settings_file: file,
                codeEditorLsp: {
                    mode: 'manual',
                    port: 41025,
                    debugAdapter: 41026,
                    remoteDebugger: 41027,
                },
                codeEditorLspAssignment: {
                    mode: 'manual',
                    port: 41025,
                    ownsWorkspacePort: true,
                    ...(owner === 'lsp'
                        ? { editorSettings: { file, previousPort: null } }
                        : {
                              debugPorts: {
                                  debugAdapter: {
                                      port: 41026,
                                      editorSettings: {
                                          file,
                                          previousPort: null,
                                      },
                                  },
                              },
                          }),
                },
            } as ProjectDetails;
            store.list
                .mockResolvedValueOnce([project])
                .mockResolvedValueOnce([project]);
            const update = async (
                mutate: (
                    projects: ProjectDetails[],
                ) => Promise<ProjectDetails[]>,
            ) => mutate([project]);
            store.update
                .mockImplementationOnce(update)
                .mockImplementationOnce(update);
            codeEditors.rescanIntegration
                .mockResolvedValueOnce({ installation: {} })
                .mockResolvedValueOnce({ installation: {} });
            const observed = {
                lsp: 42025,
                debugAdapter: 41026,
                remoteDebugger: 41027,
            };
            mocks.readStoredEditorPorts
                .mockResolvedValueOnce(observed)
                .mockResolvedValueOnce(observed);

            const confirmation = await service.launchProject(project);
            expect(confirmation).toMatchObject({
                reason: 'lsp_settings_change',
            });
            if (
                confirmation.launched ||
                confirmation.reason !== 'lsp_settings_change'
            )
                throw new Error(
                    'Expected confirmation before restoring the saved port',
                );
            const probe = async (port: number) =>
                port === observed.lsp ? null : port;
            mocks.probeProjectLspPort.mockImplementation(probe);
            await expect(
                service.launchProject(project, {
                    confirmedPortChange: confirmation.confirmationKey,
                }),
            ).resolves.toMatchObject({
                reason: 'lsp_port_busy',
                port: observed.lsp,
                previous: true,
            });
            expect(mocks.updateGodotEditorPorts).not.toHaveBeenCalled();
            expect(projectLaunch.launchProject).not.toHaveBeenCalled();
        },
    );

    it.each(['automatic', 'manual'] as const)(
        'protects the current Godot endpoints on the first %s launch',
        async (mode) => {
            const project = {
                path: '/projects/game',
                valid: true,
                codeEditorId: 'vscode',
                editor_settings_file: '/projects/game/editor.tres',
                codeEditorLsp:
                    mode === 'manual'
                        ? {
                              mode,
                              port: 41025,
                              debugAdapter: 41026,
                              remoteDebugger: 41027,
                          }
                        : { mode },
                codeEditorLspAssignment: { mode: 'default', port: 6020 },
            } as ProjectDetails;
            store.list.mockResolvedValue([project]);
            store.update.mockImplementation(async (mutate) =>
                mutate([project]),
            );
            codeEditors.rescanIntegration.mockResolvedValue({
                installation: {},
            });
            mocks.readStoredEditorPorts.mockResolvedValue({
                lsp: 6020,
                debugAdapter: null,
                remoteDebugger: null,
            });
            mocks.selectProjectLspPort.mockImplementation(
                async (_reserved, host) => (host ? 41025 : 41026),
            );
            mocks.probeProjectLspPort.mockImplementation(async (port) =>
                port === 6020 ? null : port,
            );

            const warning = await service.launchProject(project);
            expect(warning).toMatchObject({ reason: 'lsp_settings_change' });
            if (warning.launched || warning.reason !== 'lsp_settings_change')
                throw new Error(
                    'Expected confirmation before the first managed write',
                );
            expect(mocks.updateGodotEditorPorts).not.toHaveBeenCalled();
            expect(projectLaunch.launchProject).not.toHaveBeenCalled();

            projectLaunch.launchProject.mockResolvedValueOnce({
                launched: true,
            });
            await expect(
                service.launchProject(project, {
                    confirmedPortChange: warning.confirmationKey,
                }),
            ).resolves.toEqual({ launched: true });
            expect(mocks.updateGodotEditorPorts).toHaveBeenCalledOnce();
        },
    );

    it('uses one port confirmation when switching Godot settings files', async () => {
        const oldFile = '/projects/game/editor-old.tres';
        const newFile = '/projects/game/editor-new.tres';
        const project = {
            path: '/projects/game',
            valid: true,
            codeEditorId: 'vscode',
            editor_settings_file: newFile,
            codeEditorLsp: { mode: 'automatic' },
            codeEditorLspAssignment: {
                mode: 'automatic',
                port: 41025,
                ownsWorkspacePort: true,
                editorSettings: { file: oldFile, previousPort: null },
                debugPorts: { debugAdapter: { port: 41026 } },
            },
        } as ProjectDetails;
        store.list.mockResolvedValue([project]);
        store.update.mockImplementation(async (mutate) => mutate([project]));
        codeEditors.rescanIntegration.mockResolvedValue({ installation: {} });
        mocks.readStoredEditorPorts.mockImplementation(async (file) => ({
            lsp: file === oldFile ? 41025 : null,
            debugAdapter: null,
            remoteDebugger: null,
        }));
        mocks.probeProjectLspPort.mockImplementation(async (port) =>
            port === 6005 ? null : port,
        );

        const warning = await service.launchProject(project);
        expect(warning).toMatchObject({ reason: 'lsp_settings_change' });
        if (warning.launched || warning.reason !== 'lsp_settings_change')
            throw new Error('Expected confirmation to switch settings files');
        expect(mocks.updateGodotEditorPorts).not.toHaveBeenCalled();

        projectLaunch.launchProject.mockResolvedValueOnce({ launched: true });
        await expect(
            service.launchProject(project, {
                confirmedPortChange: warning.confirmationKey,
            }),
        ).resolves.toEqual({ launched: true });
        expect(mocks.updateGodotEditorPorts).toHaveBeenCalledWith(oldFile, [
            expect.objectContaining({
                role: 'lsp',
                port: null,
                expected: 41025,
            }),
        ]);
        expect(mocks.updateGodotEditorPorts).toHaveBeenCalledWith(
            newFile,
            expect.arrayContaining([
                expect.objectContaining({ role: 'lsp', port: 41025 }),
            ]),
        );
    });

    it('reports a linked editor and rejects saving a managed port mode for it', async () => {
        const project = {
            path: '/projects/lsp',
            launch_path: '/projects/editor/godot',
        } as ProjectDetails;
        store.list.mockResolvedValueOnce([project]);
        store.update.mockImplementationOnce(async (mutate) =>
            mutate([project]),
        );
        mocks.usesLinkedGodotOnLinux
            .mockResolvedValueOnce(true)
            .mockResolvedValueOnce(true);

        await expect(service.isProjectEditorLinked(project.path)).resolves.toBe(
            true,
        );
        await expect(
            service.setProjectLspPreference(project.path, {
                mode: 'automatic',
            }),
        ).rejects.toThrow('linkedGodot');
        expect(mocks.ipcWebContentsSend).not.toHaveBeenCalled();
    });

    it('writes separate matching automatic language and debug adapter ports before launch', async () => {
        const project = {
            path: '/projects/lsp',
            valid: true,
            codeEditorId: 'vscode',
            codeEditorLsp: { mode: 'automatic' },
            release: { version: '4.1-stable' },
            editor_settings_file: 'editor_settings-4.tres',
        } as ProjectDetails;
        const other = {
            ...project,
            path: '/projects/other',
            codeEditorLsp: { mode: 'manual', port: 41025 },
        } as ProjectDetails;
        let current = [project, other];
        codeEditors.rescanIntegration.mockResolvedValueOnce({
            installation: {},
        });
        store.list.mockImplementation(async () => current);
        store.update.mockImplementationOnce(async (mutate) => {
            current = await mutate(current);
            return current;
        });
        mocks.selectProjectLspPort
            .mockResolvedValueOnce(41026)
            .mockResolvedValueOnce(41027);
        mocks.syncProjectDebugProfile.mockResolvedValueOnce({
            owned: true,
            changed: true,
        });
        mocks.syncProjectLspWorkspace.mockResolvedValueOnce({
            owned: true,
            changed: true,
        });
        projectLaunch.launchProject.mockResolvedValueOnce({ launched: true });

        await expect(service.launchProject(project)).resolves.toEqual({
            launched: true,
        });
        expect(mocks.selectProjectLspPort).toHaveBeenNthCalledWith(
            1,
            new Set([6006, 6007, 41025]),
            '127.0.0.1',
        );
        expect(mocks.selectProjectLspPort).toHaveBeenNthCalledWith(
            2,
            new Set([6006, 6007, 41025, 41026]),
        );
        expect(mocks.syncProjectLspWorkspace).toHaveBeenCalledWith(
            project.path,
            undefined,
            41026,
        );
        expect(mocks.updateGodotEditorPorts).toHaveBeenCalledExactlyOnceWith(
            project.editor_settings_file,
            [
                expect.objectContaining({ role: 'lsp', port: 41026 }),
                expect.objectContaining({ role: 'debugAdapter', port: 41027 }),
            ],
        );
        expect(mocks.syncProjectDebugProfile).toHaveBeenCalledWith(
            project.path,
            undefined,
            41027,
            false,
        );
        expect(projectLaunch.launchProject).toHaveBeenCalledWith(
            current[0],
            expect.anything(),
            {},
            { arguments_: [], environment: [] },
        );
        expect(current[0].codeEditorLspAssignment).toEqual({
            port: 41026,
            mode: 'automatic',
            ownsWorkspacePort: true,
            editorSettings: {
                file: project.editor_settings_file,
                previousPort: null,
            },
            debugPorts: {
                debugAdapter: {
                    port: 41027,
                    editorSettings: {
                        file: project.editor_settings_file,
                        previousPort: null,
                    },
                },
            },
            ownsDebugProfile: true,
        });
        expect(current[1]).toBe(other);
    });

    it('updates only code editor ports in Default and records ownership', async () => {
        const project = {
            path: '/projects/lsp',
            valid: true,
            codeEditorId: 'vscodium',
            editor_settings_file: 'editor_settings-4.tres',
            codeEditorLsp: { mode: 'default' },
        } as ProjectDetails;
        store.list.mockResolvedValue([project]);
        store.update.mockImplementationOnce(async (mutate) =>
            mutate([project]),
        );
        codeEditors.rescanIntegration.mockResolvedValueOnce({
            installation: {},
        });
        mocks.readEffectiveEditorPorts.mockResolvedValueOnce({
            lsp: 6010,
            debugAdapter: 6006,
        });
        mocks.syncProjectLspWorkspace.mockResolvedValueOnce({ owned: true });
        mocks.syncProjectDebugProfile.mockResolvedValueOnce({
            owned: true,
            changed: true,
        });
        projectLaunch.launchProject.mockResolvedValueOnce({ launched: true });

        await expect(service.launchProject(project)).resolves.toEqual({
            launched: true,
        });

        expect(mocks.updateGodotEditorPorts).not.toHaveBeenCalled();
        expect(mocks.selectProjectLspPort).not.toHaveBeenCalled();
        expect(mocks.syncProjectLspWorkspace).toHaveBeenCalledWith(
            project.path,
            undefined,
            6010,
        );
        expect(mocks.syncProjectDebugProfile).toHaveBeenCalledWith(
            project.path,
            undefined,
            6006,
            true,
        );
        expect(projectLaunch.launchProject).toHaveBeenCalledWith(
            expect.objectContaining({
                codeEditorLspAssignment: {
                    mode: 'default',
                    port: 6010,
                    ownsWorkspacePort: true,
                    debugPorts: { debugAdapter: { port: 6006 } },
                    ownsDebugProfile: true,
                },
            }),
            expect.anything(),
            {},
            { arguments_: [], environment: [] },
        );
    });

    it('rolls back the Default workspace port if user debugger settings conflict', async () => {
        const project = {
            path: '/projects/lsp',
            valid: true,
            codeEditorId: 'vscode',
        } as ProjectDetails;
        store.list.mockResolvedValue([project]);
        store.update.mockImplementation(async (mutate) => mutate([project]));
        codeEditors.rescanIntegration.mockResolvedValueOnce({
            installation: {},
        });
        mocks.readEffectiveEditorPorts.mockResolvedValueOnce({
            lsp: 6010,
            debugAdapter: 6006,
        });
        mocks.syncProjectLspWorkspace.mockResolvedValue({
            owned: true,
            changed: true,
        });
        mocks.syncProjectDebugProfile.mockRejectedValueOnce(
            new Error('Existing user profile'),
        );

        await expect(service.launchProject(project)).resolves.toMatchObject({
            launched: false,
            reason: 'lsp_default_sync_conflict',
        });
        expect(mocks.syncProjectLspWorkspace.mock.calls).toEqual([
            [project.path, undefined, 6010],
            [project.path, 6010, undefined],
        ]);
        expect(projectLaunch.launchProject).not.toHaveBeenCalled();

        projectLaunch.launchProject.mockResolvedValueOnce({ launched: true });
        await expect(
            service.launchProject(project, { allowMissingCodeEditor: true }),
        ).resolves.toEqual({ launched: true });
        expect(mocks.syncProjectLspWorkspace).toHaveBeenCalledTimes(2);
        expect(mocks.syncProjectDebugProfile).toHaveBeenCalledOnce();
    });

    it('preserves pinned ordering rules', async () => {
        const first = {
            path: '/projects/first',
            name: 'First',
            pinned: true,
            pinned_order: 0,
        } as ProjectDetails;
        const second = {
            path: '/projects/second',
            name: 'Second',
            pinned: false,
        } as ProjectDetails;
        store.update.mockImplementation(async (mutator) =>
            mutator([first, second]),
        );

        const projects = await service.setProjectPinned(second, true);

        expect(mocks.updateLinuxTray).toHaveBeenCalledOnce();
        expect(projects).toEqual([
            expect.objectContaining({ path: first.path, pinned_order: 1 }),
            expect.objectContaining({ path: second.path, pinned_order: 0 }),
        ]);
    });

    it('rejects a pinned reorder when the stored paths changed', async () => {
        const project = {
            path: '/projects/game',
            name: 'Game',
            pinned: true,
            pinned_order: 0,
        } as ProjectDetails;
        store.update.mockImplementation(async (mutator) => mutator([project]));

        await expect(
            service.reorderPinnedProjects(['/projects/other']),
        ).rejects.toThrow('projects:pinning.errors.orderChanged');
        expect(mocks.ipcWebContentsSend).not.toHaveBeenCalled();
        expect(mocks.updateLinuxTray).not.toHaveBeenCalled();
    });

    it('refreshes the tray after saved pin reordering even without a live renderer', async () => {
        const first = {
            path: '/projects/first',
            pinned: true,
            pinned_order: 0,
        } as ProjectDetails;
        const second = {
            path: '/projects/second',
            pinned: true,
            pinned_order: 1,
        } as ProjectDetails;
        store.update.mockImplementation(async (mutator) =>
            mutator([first, second]),
        );
        mocks.getMainWindow.mockReturnValue(undefined);

        const projects = await service.reorderPinnedProjects([
            second.path,
            first.path,
        ]);

        expect(projects.map((project) => project.pinned_order)).toEqual([1, 0]);
        expect(mocks.updateLinuxTray).toHaveBeenCalledOnce();
        expect(mocks.ipcWebContentsSend).not.toHaveBeenCalled();
    });

    it('does not refresh the tray after a failed pin save', async () => {
        store.update.mockRejectedValueOnce(new Error('write failed'));
        await expect(
            service.setProjectPinned(
                { path: '/projects/game' } as ProjectDetails,
                true,
            ),
        ).rejects.toThrow('write failed');
        expect(mocks.updateLinuxTray).not.toHaveBeenCalled();
    });

    it.each([false, true])(
        'refreshes after full project validation with publishResult=%s',
        async (publishResult) => {
            mocks.checkAllProjectsValid.mockResolvedValueOnce([]);
            await service.checkAllProjectsValid({ publishResult });
            expect(mocks.updateLinuxTray).toHaveBeenCalledOnce();
        },
    );

    it('refreshes the tray after changed project health is persisted', async () => {
        mocks.checkAndUpdateProjectHealth.mockResolvedValueOnce({
            projects: [],
            changed: true,
        });
        await service.refreshProjectHealth();
        expect(mocks.updateLinuxTray).toHaveBeenCalledOnce();
    });

    it('does not refresh when project health is unchanged', async () => {
        await service.refreshProjectHealth();
        expect(mocks.updateLinuxTray).not.toHaveBeenCalled();
    });

    it('renames a project and optionally updates project.godot', async () => {
        const project = {
            path: '/projects/game',
            name: 'Game',
        } as ProjectDetails;
        store.update.mockImplementation(async (mutator) => mutator([project]));

        const result = await service.renameProject(project, {
            name: ' Renamed ',
            renameGodotProject: true,
        });

        expect(mocks.updateGodotProjectName).toHaveBeenCalledWith(
            project.path,
            'Renamed',
        );
        expect(result).toEqual(
            expect.objectContaining({
                success: true,
                project: expect.objectContaining({ name: 'Renamed' }),
            }),
        );
        expect(project.name).toBe('Renamed');
        expect(mocks.ipcWebContentsSend).toHaveBeenCalledOnce();
    });

    it('preserves duplicate-name rename errors without publishing', async () => {
        const project = {
            path: '/projects/game',
            name: 'Game',
        } as ProjectDetails;
        const duplicate = {
            path: '/projects/other',
            name: 'Duplicate',
        } as ProjectDetails;
        store.update.mockImplementation(async (mutator) =>
            mutator([project, duplicate]),
        );

        await expect(
            service.renameProject(project, {
                name: 'Duplicate',
                renameGodotProject: true,
            }),
        ).resolves.toEqual({
            success: false,
            error: 'projects:renameProject.errors.nameExists:Duplicate',
            errorField: 'name',
        });
        expect(mocks.updateGodotProjectName).not.toHaveBeenCalled();
        expect(mocks.ipcWebContentsSend).not.toHaveBeenCalled();
    });

    it('removes project-owned editor files without writing launcher metadata', async () => {
        const project = {
            path: '/projects/game',
            name: 'Game',
            release: { version: '4.5-stable' },
        } as ProjectDetails;

        await service.removeProject(project);

        expect(mocks.writeProjectLauncherConfig).not.toHaveBeenCalled();
        expect(mocks.removeProjectEditor).toHaveBeenCalledWith(project);
        expect(store.remove).toHaveBeenCalledWith(project.path);
        expect(projectTags.removeProjectAssignments).toHaveBeenCalledWith(
            project.path,
        );
        expect(mocks.ipcWebContentsSend).toHaveBeenCalledOnce();
    });

    it('keeps the project and its recorded ownership when port cleanup fails', async () => {
        const project = {
            path: '/projects/game',
            codeEditorLspAssignment: {
                mode: 'automatic',
                port: 41025,
                ownsWorkspacePort: true,
            },
        } as ProjectDetails;
        store.list.mockResolvedValueOnce([project]);
        mocks.syncProjectLspWorkspace.mockRejectedValueOnce(
            new Error('invalid settings'),
        );

        await expect(service.removeProject(project)).rejects.toThrow(
            'restoreConflict',
        );
        expect(store.remove).not.toHaveBeenCalled();
        expect(mocks.removeProjectEditor).not.toHaveBeenCalled();
    });

    it('rolls back workspace cleanup when a later removal write fails', async () => {
        const project = {
            path: '/projects/game',
            codeEditorLspAssignment: {
                mode: 'default',
                port: 41025,
                ownsWorkspacePort: true,
                ownsDebugProfile: true,
                debugPorts: { debugAdapter: { port: 41026 } },
            },
        } as ProjectDetails;
        const rollback = vi.fn(async () => {});
        store.list.mockResolvedValueOnce([project]);
        mocks.syncProjectLspWorkspace.mockResolvedValueOnce({
            changed: true,
            rollback,
        });
        mocks.syncProjectDebugProfile.mockRejectedValueOnce(
            new Error('write failed'),
        );

        await expect(service.removeProject(project)).rejects.toThrow(
            'restoreConflict',
        );
        expect(rollback).toHaveBeenCalledOnce();
        expect(store.remove).not.toHaveBeenCalled();
    });

    it('requires confirmation and a fresh port check before restoring settings on removal', async () => {
        const project = {
            path: '/projects/game',
            release: { version: '4.7-stable' },
            codeEditorLspAssignment: {
                mode: 'automatic',
                port: 41025,
                ownsWorkspacePort: true,
                editorSettings: {
                    file: '/projects/game/editor.tres',
                    previousPort: null,
                },
            },
        } as ProjectDetails;
        store.list
            .mockResolvedValueOnce([project])
            .mockResolvedValueOnce([project])
            .mockResolvedValueOnce([project]);
        mocks.readStoredEditorPorts
            .mockResolvedValueOnce({ lsp: 42025 })
            .mockResolvedValueOnce({ lsp: 41025 });
        mocks.probeProjectLspPort
            .mockResolvedValueOnce(41025)
            .mockResolvedValueOnce(null)
            .mockResolvedValueOnce(41025);

        await expect(service.removeProject(project)).rejects.toThrow(
            'closeBeforeRemove',
        );
        await expect(service.removeProject(project, true)).rejects.toThrow(
            'previousPort',
        );
        expect(mocks.probeProjectLspPort).toHaveBeenLastCalledWith(
            42025,
            '127.0.0.1',
        );
        expect(store.remove).not.toHaveBeenCalled();
        expect(mocks.syncProjectLspWorkspace).not.toHaveBeenCalled();

        await expect(service.removeProject(project, true)).resolves.toEqual([]);
        expect(mocks.updateGodotEditorPorts).toHaveBeenCalledExactlyOnceWith(
            '/projects/game/editor.tres',
            [
                expect.objectContaining({
                    role: 'lsp',
                    port: null,
                    expected: 41025,
                }),
            ],
        );
        expect(store.remove).toHaveBeenCalledExactlyOnceWith(project.path);
    });

    it('publishes successful removal even when tag cleanup fails', async () => {
        const project = { path: '/projects/game' } as ProjectDetails;
        store.remove.mockResolvedValueOnce([]);
        projectTags.removeProjectAssignments.mockRejectedValueOnce(
            new Error('write failed'),
        );
        await expect(service.removeProject(project)).resolves.toEqual([]);
        expect(mocks.ipcWebContentsSend).toHaveBeenCalledWith(
            'projects-updated',
            expect.anything(),
            [],
        );
    });

    it('persists an uninstalled official editor without installed-only setup', async () => {
        const project = {
            name: 'Game',
            version: '4.4-stable',
            version_number: 4.4,
            path: '/projects/game',
            editor_settings_path: '/projects/editor-data',
            editor_settings_file:
                '/projects/editor-data/editor_settings-4.4.tres',
            release: {
                version: '4.4-stable',
                mono: false,
                editor_path: '/editors/4.4/Godot',
                valid: true,
            },
            launch_path: '/projects/editor/Godot',
            config_version: 5,
            codeEditorId: 'vscode',
            valid: true,
        } as ProjectDetails;
        const selection = {
            release: {
                version: '4.5-stable',
                version_number: 4.5,
                name: 'Godot 4.5',
                published_at: '2026-01-01T00:00:00Z',
                draft: false,
                prerelease: false,
                assets: [],
            },
            mono: true,
        };
        store.update.mockImplementation(async (mutator) => mutator([project]));
        mocks.getProjectDefinition.mockReturnValue({
            editorConfigFilename: vi.fn(),
            editorConfigFormat: 3,
        });
        fsMocks.existsSync.mockReturnValue(false);

        const result = await service.setProjectEditor(project, selection);

        expect(result).toMatchObject({
            success: true,
            projects: [
                expect.objectContaining({
                    valid: false,
                    invalid_reason: 'missing_project_file',
                    launch_path: '',
                    editor_settings_path: '/projects/editor-data',
                    editor_settings_file:
                        '/projects/editor-data/editor_settings-4.4.tres',
                    release: expect.objectContaining({
                        version: '4.5-stable',
                        mono: true,
                        flavor: 'dotnet',
                        editor_path: '',
                        install_path: '',
                        valid: false,
                        source: 'official',
                    }),
                }),
            ],
        });
        expect(mocks.getUserPreferences).not.toHaveBeenCalled();
        expect(mocks.setProjectEditorRelease).not.toHaveBeenCalled();
        expect(codeEditors.scanIntegration).not.toHaveBeenCalled();
        expect(mocks.writeProjectLauncherConfig).toHaveBeenCalledOnce();
    });

    it.each(['vscode', 'vscodium'] as const)(
        'uses the registered official editor with the selected %s plugin',
        async (integrationId) => {
            const missingProject = {
                name: 'Game',
                version: '4.5-stable',
                version_number: 4.5,
                path: '/projects/game',
                editor_settings_path: '',
                editor_settings_file: '',
                release: {
                    version: '4.5-stable',
                    mono: false,
                    editor_path: '',
                    install_path: '',
                    valid: false,
                },
                launch_path: '',
                config_version: 5,
                codeEditorId: integrationId,
                valid: false,
                invalid_reason: 'missing_editor',
            } as ProjectDetails;
            const installedRelease = {
                version: '4.5-stable',
                version_number: 4.5,
                install_path: '/editors/4.5',
                editor_path: '/editors/4.5/Godot',
                platform: process.platform,
                arch: process.arch,
                mono: false,
                prerelease: false,
                config_version: 5 as const,
                published_at: null,
                valid: true,
                source: 'official' as const,
            } satisfies InstalledRelease;
            const selection = {
                release: {
                    version: installedRelease.version,
                    version_number: installedRelease.version_number,
                    name: 'Godot 4.5',
                    published_at: null,
                    draft: false,
                    prerelease: false,
                    assets: [],
                },
                mono: false,
            };
            const previousRelease = { ...missingProject.release };
            store.update.mockImplementation(async (mutator) =>
                mutator([missingProject]),
            );
            mocks.getInstalledEditors.mockResolvedValue([installedRelease]);
            mocks.getProjectDefinition.mockReturnValue({
                editorConfigFilename: vi.fn(() => 'editor_settings-4.5.tres'),
                editorConfigFormat: 3,
            });
            mocks.setProjectEditorRelease.mockResolvedValue(
                '/projects/editor/Godot',
            );
            codeEditors.scanIntegration.mockResolvedValue({
                path: '/code-editor',
                version: null,
            });
            codeEditors.applyToProject.mockImplementation(
                async (_id, context) => ({
                    editorSettingsFile: context.editorSettingsFile,
                    recoveredConfigFiles: ['recovered-config'],
                }),
            );

            const result = await service.setProjectEditor(
                missingProject,
                selection,
            );

            expect(mocks.setProjectEditorRelease).toHaveBeenCalledWith(
                path.resolve('/install', '.editor_config', 'Game'),
                installedRelease,
                previousRelease,
                undefined,
                undefined,
            );
            expect(result.projects?.[0]).toMatchObject({
                valid: true,
                invalid_reason: undefined,
                release: installedRelease,
            });
            expect(mocks.updateLinuxTray).toHaveBeenCalledOnce();
            expect(codeEditors.applyToProject).toHaveBeenCalledExactlyOnceWith(
                integrationId,
                expect.objectContaining({
                    projectPath: missingProject.path,
                    godotLaunchPath: '/projects/editor/Godot',
                    godotVersion: 4.5,
                    mono: false,
                }),
            );
            expect(result.recoveredCodeEditorConfigFiles).toEqual([
                'recovered-config',
            ]);
        },
    );

    it('marks a present project as missing only its selected editor', async () => {
        const project = {
            name: 'Game',
            version: '4.4-stable',
            version_number: 4.4,
            path: '/projects/game',
            editor_settings_path: '/projects/editor-data',
            editor_settings_file:
                '/projects/editor-data/editor_settings-4.4.tres',
            release: {
                version: '4.4-stable',
                mono: false,
                editor_path: '/editors/4.4/Godot',
                valid: true,
            },
            launch_path: '/projects/editor/Godot',
            config_version: 5,
            codeEditorId: null,
            valid: true,
        } as ProjectDetails;
        store.update.mockImplementation(async (mutator) => mutator([project]));
        mocks.getProjectDefinition.mockReturnValue({
            editorConfigFilename: vi.fn(),
            editorConfigFormat: 3,
        });

        const result = await service.setProjectEditor(project, {
            release: {
                version: '4.5-stable',
                version_number: 4.5,
                name: 'Godot 4.5',
                published_at: null,
                draft: false,
                prerelease: false,
                assets: [],
            },
            mono: false,
        });

        expect(result.projects?.[0]).toMatchObject({
            valid: false,
            invalid_reason: 'missing_editor',
            release: expect.objectContaining({ valid: false }),
        });
        expect(mocks.updateLinuxTray).toHaveBeenCalledOnce();
    });

    it('does not mutate the selected project when missing-editor metadata fails to write', async () => {
        const project = {
            name: 'Game',
            version: '4.4-stable',
            version_number: 4.4,
            path: '/projects/game',
            editor_settings_path: '',
            editor_settings_file: '',
            release: {
                version: '4.4-stable',
                mono: false,
                editor_path: '/editors/4.4/Godot',
                valid: true,
            },
            launch_path: '/projects/editor/Godot',
            config_version: 5,
            codeEditorId: null,
            valid: true,
        } as ProjectDetails;
        store.update.mockImplementation(async (mutator) => mutator([project]));
        mocks.getProjectDefinition.mockReturnValue({
            editorConfigFilename: vi.fn(),
            editorConfigFormat: 3,
        });
        mocks.writeProjectLauncherConfig.mockRejectedValueOnce(
            new Error('metadata write failed'),
        );

        await expect(
            service.setProjectEditor(project, {
                release: {
                    version: '4.5-stable',
                    version_number: 4.5,
                    name: 'Godot 4.5',
                    published_at: null,
                    draft: false,
                    prerelease: false,
                    assets: [],
                },
                mono: false,
            }),
        ).rejects.toThrow('metadata write failed');

        expect(mocks.updateLinuxTray).not.toHaveBeenCalled();
        expect(project).toMatchObject({
            version: '4.4-stable',
            valid: true,
            release: expect.objectContaining({
                editor_path: '/editors/4.4/Godot',
                valid: true,
            }),
        });
    });

    it('does not repair a custom selection that matches an official install identity', async () => {
        const project = {
            path: '/projects/game',
            release: {
                version: '4.5-stable',
                mono: false,
                source: 'custom',
            },
        } as ProjectDetails;
        const replacement = {
            version: '4.5-stable',
            mono: false,
        } as InstalledRelease;
        store.update.mockImplementation(async (mutator) => mutator([project]));

        const result = await service.setProjectEditor(project, replacement, {
            version: '4.5-stable',
            mono: false,
        });

        expect(result).toEqual({ success: true, projects: [project] });
        expect(mocks.setProjectEditorRelease).not.toHaveBeenCalled();
        expect(mocks.writeProjectLauncherConfig).not.toHaveBeenCalled();
    });

    it.each([
        {
            name: 'the project selected a newer editor',
            projects: [
                {
                    path: '/projects/game',
                    release: { version: '4.6-stable', mono: false },
                } as ProjectDetails,
            ],
        },
        {
            name: 'the project was removed',
            projects: [] as ProjectDetails[],
        },
    ])('skips a bridge repair when $name', async ({ projects }) => {
        const staleProject = {
            path: '/projects/game',
            release: { version: '4.5-stable', mono: false },
        } as ProjectDetails;
        const installedRelease = {
            version: '4.5-stable',
            mono: false,
        } as InstalledRelease;
        store.update.mockImplementation(async (mutator) => mutator(projects));

        const result = await service.setProjectEditor(
            staleProject,
            installedRelease,
            { version: '4.5-stable', mono: false },
        );

        expect(result).toEqual({ success: true, projects });
        expect(mocks.setProjectEditorRelease).not.toHaveBeenCalled();
        expect(mocks.writeProjectLauncherConfig).not.toHaveBeenCalled();
    });
});
