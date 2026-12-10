import { randomUUID } from 'node:crypto';
import { Injectable } from '@mariodebono/di';
import type {
    AddProjectOptions,
    ChangeProjectEditorResult,
    ClearProjectNewStatusResult,
    CodeEditorId,
    CreateProjectDestinationInspection,
    CreateProjectGitOptions,
    CreateProjectParentRepositoryConsent,
    CreateProjectPublicationOptions,
    CreateProjectResult,
    CreateProjectSource,
    EditorLaunchVariable,
    GitIdentity,
    InstalledRelease,
    LaunchProjectOptions,
    LaunchProjectResult,
    OpenProjectCodeEditorResult,
    ProjectDebugPortRole,
    ProjectDetails,
    ProjectEditorPortSetting,
    ProjectEditorSelection,
    ProjectEditorSelectionExpectation,
    ProjectGitIdentityResult,
    ProjectLaunchArgument,
    ProjectLspLaunchConflict,
    ProjectLspPreference,
    ProjectPublicationRecoveryAction,
    RemoteProjectImportRequest,
    RenameProjectOptions,
    RenameProjectResult,
    RendererType,
    ResolveRemoteProjectCloneAction,
    ResolveRemoteProjectCloneResult,
} from '@shared/contracts';
import { app } from 'electron';
import logger from 'electron-log';
import {
    validateEditorEnvironment,
    validateSkippedEnvironment,
} from '#launch/editor-launch-environment.util';
import {
    normaliseProjectLaunchArguments,
    normaliseSkippedLaunchArguments,
} from '#launch/project-launch-arguments.util';
import {
    getCustomProjectPorts,
    getProjectPortIssues,
    hasOwnedGodotPorts,
    projectDebugPortRoles,
} from '#launch/project-lsp-port.util';
import {
    checkAndUpdateProjectHealth,
    checkAndUpdateProjects,
    checkProjectHealth,
    hasProjectHealthChanged,
    type ProjectValidationOptions,
    checkProjectValid as validateProject,
} from '../checks.js';
// biome-ignore lint/style/useImportType: Required for DI constructor metadata
import { CodeEditorIntegrationService } from '../codeEditorIntegration/codeEditorIntegration.service.js';
import {
    exportProjectEditorSettings,
    importProjectEditorSettings,
} from '../commands/projectEditorSettings.js';
import { getUserPreferences } from '../commands/userPreferences.js';
import { updateLinuxTray } from '../helpers/tray.helper.js';
import { t } from '../i18n/index.js';
// biome-ignore lint/style/useImportType: Required for DI constructor metadata
import { ProjectTagService } from '../project-tags/project-tag.service.js';
// biome-ignore lint/style/useImportType: Required for DI constructor metadata
import { GitService } from '../tool-integration/integrations/git/git.service.js';
import { getExternalProcessEnvironment } from '../utils/child-process-environment.util.js';
import { removeProjectEditor } from '../utils/godot.utils.js';
import { repairLinkedLinuxEditor } from '../utils/godot.utils.linux.js';
import {
    type GodotEditorPortEdit,
    hasConflictingProjectPortOverride,
    readEditorPortHosts,
    readEffectiveEditorPorts,
    readStoredEditorPorts,
    updateGodotEditorPorts,
} from '../utils/godotProject/editorSettings.utils.js';
import {
    readGodotProjectName,
    updateGodotProjectName,
} from '../utils/godotProject.utils.js';
import { writeProjectLauncherConfig } from '../utils/projectLauncherConfig.utils.js';
import { ipcSendToMainWindowSync } from '../utils.js';
import {
    applyEditorEnvironment,
    resolveEditorEnvironment,
} from './editor-launch-environment.util.js';
// biome-ignore lint/style/useImportType: Required for DI constructor metadata
import { ProjectCreationService } from './project-creation.service.js';
// biome-ignore lint/style/useImportType: Required for DI constructor metadata
import { ProjectEditorService } from './project-editor.service.js';
import { publishProjectUpdates } from './project-events.util.js';
// biome-ignore lint/style/useImportType: Required for DI constructor metadata
import { ProjectGitService } from './project-git.service.js';
// biome-ignore lint/style/useImportType: Required for DI constructor metadata
import { ProjectImportService } from './project-import.service.js';
// biome-ignore lint/style/useImportType: Required for DI constructor metadata
import { ProjectLaunchService } from './project-launch.service.js';
import { resolveProjectLaunchArguments } from './project-launch-arguments.util.js';
import {
    linkedGodotSettingsDirectory,
    probeProjectLspPort,
    selectProjectLspPort,
    usesLinkedGodotOnLinux,
} from './project-lsp-port.util.js';
import {
    syncProjectDebugProfile,
    syncProjectLspWorkspace,
    validateProjectPortCleanup,
} from './project-lsp-workspace.util.js';
// biome-ignore lint/style/useImportType: Required for DI constructor metadata
import { ProjectPublicationService } from './project-publication.service.js';
// biome-ignore lint/style/useImportType: Required for DI constructor metadata
import { ProjectRemoteImportService } from './project-remote-import.service.js';
// biome-ignore lint/style/useImportType: Required for DI constructor metadata
import { ProjectRemoteSourceService } from './project-remote-source.service.js';
// biome-ignore lint/style/useImportType: Required for DI constructor metadata
import { ProjectRepositoryOriginIndexService } from './project-repository-origin-index.service.js';
// biome-ignore lint/style/useImportType: Required for DI constructor metadata
import { ProjectsStore } from './projects.store.js';

const editorStartupGraceMs = 3_000;

/** Provides the application-facing boundary for existing project workflows. */
@Injectable()
export class ProjectsService {
    private readonly startingProjectPorts = new Map<string, number[]>();
    private readonly pendingProjectRemovals = new Set<string>();
    private readonly pendingProjectLaunches = new Set<string>();
    private readonly newStatusUndo = new Map<
        string,
        { token: string; addedAt: number | undefined }
    >();
    /**
     * Creates the project service.
     *
     * @param codeEditors - Code editor integration facade.
     * @param projectImport - Transactional Add Project workflow.
     * @param git - Guarded Git command service.
     * @param projectCreation - Transactional Create Project workflow.
     * @param projectLaunch - Native Godot dispatch and post-launch actions.
     * @param projectEditors - Project-specific Godot and code editor configuration.
     * @param store - Canonical project persistence store.
     * @param remoteSources - Remote project source discovery boundary.
     * @param remoteImport - Cancellable remote clone transaction boundary.
     * @param projectPublication - Follow-on remote publication and retry workflow.
     * @param projectOrigins - Process-local stored-project origin index.
     * @param projectTags - Launcher-owned project tag assignments.
     * @param projectGit - Guarded project Git setup and identity workflows.
     */
    constructor(
        private readonly codeEditors: CodeEditorIntegrationService,
        private readonly projectImport: ProjectImportService,
        private readonly git: GitService,
        private readonly projectCreation: ProjectCreationService,
        private readonly projectLaunch: ProjectLaunchService,
        private readonly projectEditors: ProjectEditorService,
        private readonly store: ProjectsStore,
        private readonly remoteSources: ProjectRemoteSourceService,
        private readonly remoteImport: ProjectRemoteImportService,
        private readonly projectPublication: ProjectPublicationService,
        private readonly projectOrigins: ProjectRepositoryOriginIndexService,
        private readonly projectTags: ProjectTagService,
        private readonly projectGit: ProjectGitService,
    ) {}

    /**
     * Clones and validates one remote project without registering it.
     *
     * @param request - Renderer-safe remote source and destination request.
     */
    importRemoteProject(request: RemoteProjectImportRequest) {
        return this.remoteImport.importRemoteProject(request);
    }

    /**
     * Cancels the active remote clone job.
     *
     * @param jobId - Exact process-local clone job ID.
     */
    cancelRemoteProjectImport(jobId: string) {
        return this.remoteImport.cancelRemoteProjectImport(jobId);
    }

    /**
     * Keeps or deletes the exact final clone owned by an import job.
     *
     * @param jobId - Exact process-local clone job ID.
     * @param action - Whether to retain the clone or delete it.
     */
    resolveRemoteProjectClone(
        jobId: string,
        action: ResolveRemoteProjectCloneAction,
    ): Promise<ResolveRemoteProjectCloneResult> {
        return this.remoteImport.resolveRemoteProjectClone(jobId, action);
    }

    /**
     * Sets repository-scoped Git identity for an unchanged imported clone.
     *
     * @param jobId - Exact process-local clone job ID.
     * @param identity - Complete identity to write to the clone.
     */
    setRemoteProjectGitIdentity(jobId: string, identity: GitIdentity) {
        return this.remoteImport.setRemoteProjectGitIdentity(jobId, identity);
    }

    /**
     * Initialises validated public submodules for one retained remote clone.
     *
     * @param jobId - Exact process-local clone job ID.
     */
    initialiseRemoteProjectSubmodules(jobId: string) {
        return this.remoteImport.initialiseRemoteProjectSubmodules(jobId);
    }

    /**
     * Inspects one anonymous public Git source.
     *
     * @param url - Anonymous HTTPS repository URL.
     */
    inspectPublicGitSource(url: string) {
        return this.remoteSources.inspectPublicGitSource(url);
    }

    /**
     * Lists one page of connected hosting repositories.
     *
     * @param providerId - Registered hosting provider ID.
     * @param cursor - Optional opaque browse cursor.
     */
    listConnectedRepositories(providerId: string, cursor?: string) {
        return this.remoteSources.listConnectedRepositories(providerId, cursor);
    }

    /** Gets every stored project. */
    getProjectsDetails() {
        return this.store.list();
    }

    /** Checks whether a project's Godot executable uses a Linux symbolic link.
     * @param projectPath - Exact project path.
     */
    async isProjectEditorLinked(projectPath: string): Promise<boolean> {
        const project = (await this.store.list()).find(
            ({ path }) => path === projectPath,
        );
        return project ? usesLinkedGodotOnLinux(project.launch_path) : false;
    }

    /** Refreshes safe GitHub links for the current stored projects. */
    refreshProjectGitHubLinks() {
        return this.projectOrigins.refreshGitHubLinks();
    }

    /**
     * Lists current owner routes eligible for Create Project publishing.
     *
     * @param providerId - Registered repository provider ID.
     */
    listCreateProjectPublicationTargets(providerId: string) {
        return this.projectPublication.listTargets(providerId);
    }

    /**
     * Checks whether one selected owner visibly contains a repository name.
     *
     * @param publication - Renderer-safe owner route and repository name.
     */
    checkCreateProjectRepositoryNameAvailability(
        publication: CreateProjectPublicationOptions,
    ) {
        return this.projectPublication.checkRepositoryNameAvailability(
            publication,
        );
    }

    /**
     * Inspects whether the final planned Create Project directory can be used.
     *
     * @param projectName - Display name for the new project.
     * @param overwriteProjectPath - Optional path used to choose the project parent directory.
     * @returns Whether the final sanitised project path is available.
     */
    inspectCreateProjectDestination(
        projectName: string,
        overwriteProjectPath?: string,
    ): Promise<CreateProjectDestinationInspection> {
        return this.projectCreation.inspectCreateProjectDestination(
            projectName,
            overwriteProjectPath,
        );
    }

    /**
     * Inspects the final planned Create Project path for an enclosing repository.
     *
     * @param projectName - Display name for the new project.
     * @param overwriteProjectPath - Optional path used to choose the project parent directory.
     */
    inspectCreateProjectRepository(
        projectName: string,
        overwriteProjectPath?: string,
    ) {
        return this.projectCreation.inspectCreateProjectRepository(
            projectName,
            overwriteProjectPath,
        );
    }

    /** Cancels the exact active source-copy operation.
     * @param jobId - Active creation job identifier.
     */
    async cancelCreateProjectCopy(jobId: string) {
        return this.projectCreation.cancelCreateProjectCopy(jobId);
    }

    /** Creates a project using the existing creation and publication pipeline.
     * @param name - New name.
     * @param release - Selected editor.
     * @param renderer - Selected renderer.
     * @param codeEditorId - Selected integration.
     * @param withGit - Git choice.
     * @param overwriteProjectPath - Destination.
     * @param gitOptions - Git options.
     * @param publication - Publication options.
     * @param parentRepositoryConsent - Accepted parent repository.
     * @param source - Optional project source.
     */
    async createProject(
        name: string,
        release: InstalledRelease,
        renderer: RendererType[5],
        codeEditorId: CodeEditorId | null,
        withGit: boolean,
        overwriteProjectPath?: string,
        gitOptions?: CreateProjectGitOptions,
        publication?: CreateProjectPublicationOptions,
        parentRepositoryConsent?: CreateProjectParentRepositoryConsent,
        source?: CreateProjectSource,
    ): Promise<CreateProjectResult> {
        if (
            publication &&
            !parentRepositoryConsent &&
            (!withGit || gitOptions?.initialCommit === 'skip')
        ) {
            return {
                success: false,
                error: t('createProject:publishToGitHub.requiresInitialCommit'),
                publication: { status: 'not-requested' as const },
            };
        }
        const result = await this.projectCreation.createProject(
            name,
            release,
            renderer,
            codeEditorId,
            withGit,
            overwriteProjectPath,
            gitOptions,
            parentRepositoryConsent,
            ...(source ? [source] : []),
        );
        const usesParentRepository =
            result.gitSetup?.status === 'existing-repository' &&
            !result.gitSetup.isProjectRoot;
        if (
            !publication ||
            !result.success ||
            !result.projectDetails ||
            usesParentRepository
        ) {
            return {
                ...result,
                publication: { status: 'not-requested' as const },
            };
        }
        if (source) {
            try {
                ipcSendToMainWindowSync('project-copy-progress', {
                    jobId: source.jobId,
                    stage: 'publishing',
                    canCancel: false,
                });
            } catch {
                // Progress delivery does not determine publication success.
            }
        }
        const publicationOutcome = await this.projectPublication.publish(
            result.projectDetails,
            publication,
            result.gitLfsSetup?.status === 'configured',
            result.gitSetup?.status === 'initialized',
        );
        return publicationOutcome.status === 'published'
            ? { ...result, publication: publicationOutcome }
            : {
                  ...result,
                  success: false,
                  error: t('createProject:publishToGitHub.publicationFailed'),
                  publication: publicationOutcome,
              };
    }

    /**
     * Retries one process-local publication attempt for its exact project.
     *
     * @param attemptId - Opaque failed publication attempt ID.
     * @param publication - Optional edited selection before remote creation.
     * @param recoveryAction - Exact uncertain-recovery action shown by main.
     */
    async retryCreateProjectPublication(
        attemptId: string,
        publication?: CreateProjectPublicationOptions,
        recoveryAction?: ProjectPublicationRecoveryAction,
    ): Promise<CreateProjectResult> {
        const result = await this.projectPublication.retry(
            attemptId,
            publication,
            recoveryAction,
        );
        if (!result) {
            return {
                success: false,
                error: t('createProject:publishToGitHub.attemptExpired'),
                publication: { status: 'not-requested' as const },
            };
        }
        const success = result.publication.status === 'published';
        return {
            success,
            projectPath: result.projectDetails.path,
            projectDetails: result.projectDetails,
            publication: result.publication,
            ...(success
                ? {}
                : {
                      error: t(
                          'createProject:publishToGitHub.publicationFailed',
                      ),
                  }),
        };
    }

    /**
     * Discards one process-local retry attempt without changing repositories.
     *
     * @param attemptId - Opaque failed publication attempt ID.
     */
    async discardCreateProjectPublication(attemptId: string): Promise<void> {
        this.projectPublication.discard(attemptId);
    }

    /**
     * Removes one project from Launcher without changing its launcher metadata or deleting its directory.
     *
     * @param project - Project to remove.
     * @param editorClosed - Whether the user confirmed closing Godot.
     */
    async removeProject(project: ProjectDetails, editorClosed = false) {
        const path = project.path;
        if (
            this.pendingProjectRemovals.has(path) ||
            this.pendingProjectLaunches.has(path) ||
            this.startingProjectPorts.has(path)
        )
            throw new Error(t('projects:messages.lspLaunch.previousPort'));
        this.pendingProjectRemovals.add(path);
        try {
            return await this.removeStoredProject(project, editorClosed);
        } finally {
            this.pendingProjectRemovals.delete(path);
        }
    }

    /** Cleans up saved ownership before removing the project registration.
     * @param project - Project to remove.
     * @param editorClosed - Whether the user confirmed closing Godot.
     */
    private async removeStoredProject(
        project: ProjectDetails,
        editorClosed: boolean,
    ) {
        const current = (await this.store.list()).find(
            ({ path }) => path === project.path,
        );
        const assignment = current?.codeEditorLspAssignment;
        if (current && hasOwnedGodotPorts(current)) {
            if (
                editorClosed !== true ||
                JSON.stringify(assignment) !==
                    JSON.stringify(project.codeEditorLspAssignment)
            )
                throw new Error(
                    t('projects:messages.lspLaunch.closeBeforeRemove'),
                );
            await this.checkOwnedPortsBeforeRemoval(current);
        }
        const undo: (() => Promise<unknown>)[] = [];
        let projects: ProjectDetails[];
        try {
            if (assignment) {
                await validateProjectPortCleanup(
                    project.path,
                    Boolean(
                        assignment.ownsWorkspacePort ||
                            assignment.workspaceLspHost,
                    ),
                    Boolean(assignment.ownsDebugProfile),
                );
            }
            if (assignment?.ownsWorkspacePort || assignment?.workspaceLspHost) {
                const workspace = await syncProjectLspWorkspace(
                    project.path,
                    assignment.ownsWorkspacePort ? assignment.port : undefined,
                    undefined,
                    ...(assignment.workspaceLspHost
                        ? [{ owned: assignment.workspaceLspHost }]
                        : []),
                );
                if (workspace?.rollback) undo.push(workspace.rollback);
            }
            if (assignment?.ownsDebugProfile) {
                const profile = await syncProjectDebugProfile(
                    project.path,
                    assignment.debugPorts?.debugAdapter?.port,
                    undefined,
                );
                if (profile?.rollback) undo.push(profile.rollback);
            }
            const edits: (GodotEditorPortEdit & { file: string })[] = [];
            for (const role of ['lsp', ...projectDebugPortRoles] as const) {
                const setting =
                    role === 'lsp'
                        ? assignment
                        : assignment?.debugPorts?.[role];
                if (!setting?.editorSettings) continue;
                edits.push({
                    file: setting.editorSettings.file,
                    role,
                    port: setting.editorSettings.previousPort,
                    expected: setting.port,
                });
            }
            for (const [file, changes] of Map.groupBy(
                edits,
                ({ file }) => file,
            )) {
                const { rollback } = await updateGodotEditorPorts(
                    file,
                    changes,
                );
                if (rollback) undo.push(rollback);
            }
            await removeProjectEditor(current ?? project);
            projects = await this.store.remove(project.path);
        } catch (error) {
            await rollbackPortEdits(undo);
            if (!assignment) throw error;
            logger.warn('Could not restore the removed project ports', error);
            throw new Error(t('projects:messages.lspLaunch.restoreConflict'), {
                cause: error,
            });
        }
        this.newStatusUndo.delete(project.path);
        try {
            await this.projectTags.removeProjectAssignments(project.path);
        } catch (error) {
            // Project removal has already succeeded; tag reads retry orphan cleanup.
            logger.warn(
                'Could not clean up removed project tag assignments',
                error,
            );
        }
        publishProjectUpdates(projects);

        return projects;
    }

    /** Checks all owned endpoints before removal changes any project files.
     * @param project - Current project and its saved port assignment.
     */
    private async checkOwnedPortsBeforeRemoval(project: ProjectDetails) {
        const assignment = project.codeEditorLspAssignment;
        const version = project.release.base_version ?? project.release.version;
        const ownedFile =
            assignment?.editorSettings?.file ??
            assignment?.debugPorts?.debugAdapter?.editorSettings?.file ??
            assignment?.debugPorts?.remoteDebugger?.editorSettings?.file;
        const observedPorts = new Map<
            string,
            Awaited<ReturnType<typeof readStoredEditorPorts>>
        >();
        for (const role of ['lsp', ...projectDebugPortRoles] as const) {
            const setting =
                role === 'lsp' ? assignment : assignment?.debugPorts?.[role];
            const file = setting?.editorSettings?.file ?? ownedFile;
            if (!setting || !file) continue;
            let host = '127.0.0.1';
            let observed: Awaited<ReturnType<typeof readStoredEditorPorts>>;
            try {
                if (!observedPorts.has(file))
                    observedPorts.set(file, await readStoredEditorPorts(file));
                observed = observedPorts.get(file);
                if (!observed) continue;
                if (role !== 'debugAdapter') {
                    const hosts = await readEditorPortHosts(
                        file,
                        project.path,
                        version,
                        role === 'remoteDebugger',
                        true,
                    );
                    host = hosts[role];
                }
            } catch (error) {
                const missing = error as NodeJS.ErrnoException;
                if (missing.code === 'ENOENT' && missing.path === file)
                    continue;
                throw new Error(
                    t('projects:messages.lspLaunch.restoreConflict'),
                    {
                        cause: error,
                    },
                );
            }
            for (const port of ownedPortsToCheck(
                role,
                setting.port,
                observed,
            )) {
                if ((await probeProjectLspPort(port, host)) === null)
                    throw new Error(
                        t('projects:messages.lspLaunch.previousPort'),
                    );
            }
        }
    }

    /**
     * Renames a project, saves its import name, and optionally renames its Godot project.
     *
     * @param project - Project to rename.
     * @param options - New name and Godot project update choice.
     */
    async renameProject(
        project: ProjectDetails,
        options: RenameProjectOptions,
    ) {
        const newName = options.name.trim();
        const validationError = validateProjectName(newName);

        if (validationError) {
            return validationError;
        }

        let updatedProject: ProjectDetails | undefined;
        let failure: RenameProjectResult | undefined;
        const projects = await this.store.update(async (currentProjects) => {
            const projectIndex = currentProjects.findIndex(
                (candidate) => candidate.path === project.path,
            );

            if (projectIndex === -1) {
                failure = {
                    success: false,
                    error: t('projects:renameProject.errors.projectNotFound'),
                };
                return currentProjects;
            }

            if (
                currentProjects.some(
                    (candidate) =>
                        candidate.path !== project.path &&
                        candidate.name === newName,
                )
            ) {
                failure = {
                    success: false,
                    error: t('projects:renameProject.errors.nameExists', {
                        name: newName,
                    }),
                    errorField: 'name',
                };
                return currentProjects;
            }

            if (options.renameGodotProject) {
                try {
                    await updateGodotProjectName(
                        currentProjects[projectIndex].path,
                        newName,
                    );
                } catch (error) {
                    failure = {
                        success: false,
                        error:
                            error instanceof Error
                                ? error.message
                                : String(error),
                        errorField: 'godot',
                    };
                    return currentProjects;
                }
            }

            updatedProject = {
                ...currentProjects[projectIndex],
                name: newName,
            };
            const updatedProjects = [...currentProjects];
            updatedProjects[projectIndex] = updatedProject;
            return updatedProjects;
        });

        if (failure) {
            return failure;
        }

        if (!updatedProject) {
            throw new Error('Failed to rename project');
        }

        const latestProject =
            projects.find((candidate) => candidate.path === project.path) ??
            updatedProject;
        project.name = latestProject.name;
        try {
            await writeProjectLauncherConfig(latestProject.path, {
                release: latestProject.release,
                projectName: latestProject.name,
                launcherVersion: app.getVersion(),
            });
        } catch (error) {
            logger.warn(
                `Failed to save renamed project metadata for '${latestProject.name}'`,
                error,
            );
        }
        publishProjectUpdates(projects);

        return {
            success: true,
            project: latestProject,
            projects,
        };
    }

    /**
     * Reads the project name stored in project.godot.
     *
     * @param project - Project whose Godot name is required.
     */
    getProjectGodotName(project: ProjectDetails) {
        return readGodotProjectName(project.path);
    }

    /**
     * Reads the names of explicitly selected project files without registering them.
     * @param paths - Bounded list of selected project files.
     */
    inspectProjectImports(paths: string[]) {
        return this.projectImport.inspectProjectImports(paths);
    }

    /**
     * Adds an existing project through the current characterized workflow.
     *
     * @param projectPath - Selected project file or directory path.
     * @param options - Optional missing-editor resolution.
     * @returns The import result after publishing a successful project-list update.
     */
    async addProject(projectPath: string, options?: AddProjectOptions) {
        const result = await this.projectImport.addProject(
            projectPath,
            options,
        );
        if (result.success && result.projects) {
            publishProjectUpdates(result.projects);
        }
        return result;
    }

    /**
     * Changes the Godot editor assigned to a project.
     *
     * @param project - Project to update.
     * @param selection - Installed editor or official editor selection to assign.
     * @param expectedEditor - Optional current selection required for repair.
     */
    async setProjectEditor(
        project: ProjectDetails,
        selection: ProjectEditorSelection,
        expectedEditor?: ProjectEditorSelectionExpectation,
    ): Promise<ChangeProjectEditorResult> {
        return this.projectEditors.setProjectEditor(
            project,
            selection,
            expectedEditor,
        );
    }

    /**
     * Changes whether a project opens in windowed mode.
     *
     * @param project - Project to update.
     * @param openWindowed - Whether to request windowed mode.
     */
    async setProjectWindowed(project: ProjectDetails, openWindowed: boolean) {
        project.open_windowed = openWindowed;
        const projects = await this.store.update((currentProjects) =>
            currentProjects.map((candidate) =>
                candidate.path === project.path
                    ? { ...candidate, open_windowed: openWindowed }
                    : candidate,
            ),
        );
        const updatedProject =
            projects.find((candidate) => candidate.path === project.path) ??
            project;
        publishProjectUpdates(projects);
        return updatedProject;
    }

    /**
     * Changes whether a project launches with a visible console.
     *
     * @param project - Project to update.
     * @param launchWithConsole - Whether to request console mode.
     */
    async setProjectLaunchWithConsole(
        project: ProjectDetails,
        launchWithConsole: boolean,
    ) {
        const projects = await this.store.update((currentProjects) =>
            currentProjects.map((candidate) =>
                candidate.path === project.path
                    ? { ...candidate, launch_with_console: launchWithConsole }
                    : candidate,
            ),
        );
        const updatedProject = projects.find(
            (candidate) => candidate.path === project.path,
        );
        if (!updatedProject) {
            throw new Error('Project not found');
        }
        publishProjectUpdates(projects);
        return updatedProject;
    }

    /**
     * Saves ordered Godot arguments in Launcher storage.
     * @param path - Exact project path.
     * @param arguments_ - Ordered argument rows.
     * @param skippedDefaults - Default options disabled for this project.
     */
    async setProjectLaunchArguments(
        path: string,
        arguments_: ProjectLaunchArgument[],
        skippedDefaults?: string[],
    ) {
        if (!Array.isArray(arguments_))
            throw new Error(t('projects:editProject.launch.arguments.invalid'));
        let argumentsToSave: ProjectLaunchArgument[];
        let skippedToSave: string[] | undefined;
        try {
            argumentsToSave = normaliseProjectLaunchArguments(arguments_);
            if (skippedDefaults !== undefined)
                skippedToSave =
                    normaliseSkippedLaunchArguments(skippedDefaults);
        } catch {
            throw new Error(t('projects:editProject.launch.arguments.invalid'));
        }
        const projects = await this.store.update((currentProjects) =>
            currentProjects.map((project) =>
                project.path === path
                    ? {
                          ...project,
                          launch: {
                              ...project.launch,
                              arguments: argumentsToSave,
                              ...(skippedToSave !== undefined
                                  ? { skippedDefaultArguments: skippedToSave }
                                  : {}),
                          },
                      }
                    : project,
            ),
        );
        const updated = projects.find((project) => project.path === path);
        if (!updated) throw new Error('Project not found');
        publishProjectUpdates(projects);
        return updated;
    }

    /** Saves the Godot environment for a single project.
     * @param path - Exact project path.
     * @param variables - Project environment variables.
     * @param skippedDefaults - Names of global variables to skip.
     */
    async setProjectLaunchEnvironment(
        path: string,
        variables: EditorLaunchVariable[],
        skippedDefaults: string[],
    ) {
        const environment = {
            variables: validateEditorEnvironment(variables, process.platform),
            skippedDefaults: validateSkippedEnvironment(
                skippedDefaults,
                process.platform,
            ),
        };
        const projects = await this.store.update((current) =>
            current.map((project) =>
                project.path === path
                    ? { ...project, launch: { ...project.launch, environment } }
                    : project,
            ),
        );
        const updated = projects.find((project) => project.path === path);
        if (!updated) throw new Error('Project not found');
        publishProjectUpdates(projects);
        return updated;
    }

    /** Saves the language server preference for a single project.
     * @param path - Exact project path.
     * @param preference - Language server mode and optional fixed port.
     */
    async setProjectLspPreference(
        path: string,
        preference: ProjectLspPreference,
    ) {
        const mode = preference?.mode;
        if (mode !== 'default' && mode !== 'automatic' && mode !== 'manual') {
            throw new Error('Invalid language server mode');
        }
        let codeEditorLsp: ProjectLspPreference = { mode: 'default' };
        if (preference.mode === 'manual') {
            const { lsp, debugAdapter, remoteDebugger } =
                getCustomProjectPorts(preference);
            const issue = Object.values(
                getProjectPortIssues({ lsp, debugAdapter, remoteDebugger }),
            )[0];
            if (issue)
                throw new Error(
                    t(`projects:editProject.codeEditor.lsp.${issue}`),
                );
            codeEditorLsp = {
                mode: 'manual',
                port: lsp,
                debugAdapter,
                remoteDebugger,
            };
        } else codeEditorLsp = { mode: preference.mode };
        const projects = await this.store.update(async (current) => {
            const project = current.find(
                (candidate) => candidate.path === path,
            );
            if (
                mode !== 'default' &&
                project &&
                (await usesLinkedGodotOnLinux(project.launch_path))
            ) {
                throw new Error(t('projects:messages.lspLaunch.linkedGodot'));
            }
            return current.map((project) =>
                project.path === path ? { ...project, codeEditorLsp } : project,
            );
        });
        const updated = projects.find((project) => project.path === path);
        if (!updated) throw new Error('Project not found');
        publishProjectUpdates(projects);
        return updated;
    }

    /**
     * Clears only the current project's New flag after an atomic save.
     * @param project - Project whose currently displayed New status is being cleared.
     */
    async clearProjectNewStatus(
        project: ProjectDetails,
    ): Promise<ClearProjectNewStatusResult> {
        const token = randomUUID();
        const projects = await this.store.update((currentProjects) => {
            const current = currentProjects.find(
                (candidate) => candidate.path === project.path,
            );
            if (
                !current?.is_new ||
                current.last_opened ||
                current.added_at?.getTime() !== project.added_at?.getTime()
            )
                throw new Error(t('projects:newStatus.unavailable'));
            return currentProjects.map((candidate) =>
                candidate === current
                    ? { ...candidate, is_new: false }
                    : candidate,
            );
        });
        const updated = projects.find(
            (candidate) => candidate.path === project.path,
        );
        if (!updated) throw new Error(t('projects:newStatus.unavailable'));
        this.newStatusUndo.set(project.path, {
            token,
            addedAt: updated.added_at?.getTime(),
        });
        publishProjectUpdates(projects);
        return { project: updated, undoToken: token };
    }

    /**
     * Restores New only for the unchanged, unopened project owned by this Undo.
     * @param undoToken - Transient identity returned by the matching clear operation.
     */
    async undoClearProjectNewStatus(
        undoToken: string,
    ): Promise<ProjectDetails> {
        const entry = [...this.newStatusUndo].find(
            ([, undo]) => undo.token === undoToken,
        );
        if (!entry) throw new Error(t('projects:newStatus.unavailable'));
        const [projectPath, undo] = entry;
        const projects = await this.store.update((currentProjects) => {
            const current = currentProjects.find(
                (candidate) => candidate.path === projectPath,
            );
            if (
                this.newStatusUndo.get(projectPath) !== undo ||
                !current ||
                current.last_opened ||
                current.is_new ||
                current.added_at?.getTime() !== undo.addedAt
            )
                throw new Error(t('projects:newStatus.unavailable'));
            return currentProjects.map((candidate) =>
                candidate === current
                    ? { ...candidate, is_new: true }
                    : candidate,
            );
        });
        if (this.newStatusUndo.get(projectPath) === undo)
            this.newStatusUndo.delete(projectPath);
        publishProjectUpdates(projects);
        const restored = projects.find(
            (candidate) => candidate.path === projectPath,
        );
        if (!restored) throw new Error(t('projects:newStatus.unavailable'));
        return restored;
    }

    /**
     * Changes whether a project is pinned.
     *
     * @param project - Project to update.
     * @param pinned - Whether the project should be pinned.
     */
    async setProjectPinned(project: ProjectDetails, pinned: boolean) {
        const projects = await this.store.update((currentProjects) => {
            const projectIndex = currentProjects.findIndex(
                (candidate) => candidate.path === project.path,
            );
            if (projectIndex === -1) {
                return currentProjects;
            }

            let updatedProjects = [...currentProjects];
            updatedProjects[projectIndex] = {
                ...updatedProjects[projectIndex],
                pinned,
                pinned_order: undefined,
            };
            const currentPinnedPaths = getPinnedPathsInOrder(updatedProjects);
            const orderedPinnedPaths = pinned
                ? [
                      project.path,
                      ...currentPinnedPaths.filter(
                          (projectPath) => projectPath !== project.path,
                      ),
                  ]
                : currentPinnedPaths;
            updatedProjects = applyPinnedOrder(
                updatedProjects,
                orderedPinnedPaths,
            );
            return updatedProjects;
        });
        publishProjectUpdates(projects);
        return projects;
    }

    /**
     * Reorders the pinned projects.
     *
     * @param orderedProjectPaths - Pinned project paths in display order.
     */
    async reorderPinnedProjects(orderedProjectPaths: string[]) {
        const projects = await this.store.update((currentProjects) => {
            const currentPinnedPaths = getPinnedPathsInOrder(currentProjects);
            if (!hasSameProjectPaths(currentPinnedPaths, orderedProjectPaths)) {
                throw new Error(t('projects:pinning.errors.orderChanged'));
            }
            return applyPinnedOrder(currentProjects, orderedProjectPaths);
        });
        publishProjectUpdates(projects);
        return projects;
    }

    /**
     * Changes the code editor assigned to a project.
     *
     * @param project - Project to update.
     * @param codeEditorId - Code editor to assign, or null to disable it.
     */
    setProjectCodeEditor(
        project: ProjectDetails,
        codeEditorId: CodeEditorId | null,
    ) {
        return this.projectEditors.setProjectCodeEditor(project, codeEditorId);
    }

    /**
     * Resets Launcher-owned code editor configuration for a project.
     *
     * @param project - Project whose configuration should be reset.
     */
    resetProjectCodeEditorConfig(project: ProjectDetails) {
        return this.projectEditors.resetProjectCodeEditorConfig(project);
    }

    /**
     * Initialises or detects the Git repository for a project.
     *
     * @param project - Project to inspect or initialise.
     */
    async initializeProjectGit(project: ProjectDetails) {
        return this.projectGit.initializeProjectGit(project);
    }

    /**
     * Gets effective Git identity values for a project.
     *
     * @param project - Project whose Git identity is required.
     */
    async getProjectGitIdentity(
        project: ProjectDetails,
    ): Promise<ProjectGitIdentityResult> {
        return this.projectGit.getProjectGitIdentity(project);
    }

    /**
     * Saves repository-scoped Git identity for a project.
     *
     * @param project - Project whose repository should be configured.
     * @param identity - Git identity to save.
     */
    async setProjectGitIdentity(
        project: ProjectDetails,
        identity: GitIdentity,
    ): Promise<ProjectGitIdentityResult> {
        return this.projectGit.setProjectGitIdentity(project, identity);
    }

    /**
     * Exports the Godot editor settings for a project.
     *
     * @param project - Project whose settings should be exported.
     */
    exportProjectEditorSettings(project: ProjectDetails) {
        return exportProjectEditorSettings(project);
    }

    /**
     * Imports Godot editor settings into a project.
     *
     * @param project - Project that receives the imported settings.
     */
    importProjectEditorSettings(project: ProjectDetails) {
        return importProjectEditorSettings(project);
    }

    /**
     * Opens a stored project's folder without changing its Godot launch state.
     * @param projectPath - Exact registered project folder.
     */
    async openProjectCodeEditor(
        projectPath: string,
    ): Promise<OpenProjectCodeEditorResult> {
        return this.projectEditors.openProjectCodeEditor(projectPath);
    }

    /**
     * Launches a project with its configured post-launch action.
     * Console launches confirm the terminal hand-off before optional code editor opening.
     *
     * @param project - Project to launch.
     * @param options - Optional launch overrides.
     */
    async launchProject(
        project: ProjectDetails,
        options: LaunchProjectOptions = {},
    ): Promise<LaunchProjectResult> {
        if (this.pendingProjectRemovals.has(project.path))
            return { launched: false, reason: 'project_unavailable', project };
        if (
            this.pendingProjectLaunches.has(project.path) ||
            this.startingProjectPorts.has(project.path)
        )
            return {
                launched: false,
                reason: 'project_starting',
                project,
            };
        this.pendingProjectLaunches.add(project.path);
        try {
            return await this.launchStoredProject(project, options);
        } finally {
            this.pendingProjectLaunches.delete(project.path);
        }
    }

    /** Resolves the latest stored project and dispatches its editor launch.
     * @param project - Requested project.
     * @param options - Optional launch overrides.
     */
    private async launchStoredProject(
        project: ProjectDetails,
        options: LaunchProjectOptions,
    ): Promise<LaunchProjectResult> {
        const currentProject = (await this.store.list()).find(
            (candidate) => candidate.path === project.path,
        );
        if (!currentProject)
            return { launched: false, reason: 'project_unavailable', project };
        const checkedProject = await checkProjectHealth(currentProject);
        if (hasProjectHealthChanged(currentProject, checkedProject)) {
            const updatedProjects = await this.store.update((currentProjects) =>
                currentProjects.map((candidate) =>
                    candidate.path === checkedProject.path
                        ? {
                              ...checkedProject,
                              launch: candidate.launch,
                              codeEditorLsp: candidate.codeEditorLsp,
                              codeEditorLspAssignment:
                                  candidate.codeEditorLspAssignment,
                          }
                        : candidate,
                ),
            );
            publishProjectUpdates(updatedProjects);
        }
        project = checkedProject;

        if (!project.valid) {
            return {
                launched: false,
                reason: 'project_unavailable',
                project,
            };
        }

        if (project.codeEditorId && !options.allowMissingCodeEditor) {
            const integrationSettings =
                await this.codeEditors.rescanIntegration(project.codeEditorId);
            if (!integrationSettings.installation) {
                return {
                    launched: false,
                    reason: 'code_editor_unavailable',
                    integration: integrationSettings.integration,
                };
            }
        }

        const prefs = await getUserPreferences();
        let conflict: ProjectLspLaunchConflict | undefined;
        let launchInputs:
            | {
                  arguments_: ProjectLaunchArgument[];
                  environment: EditorLaunchVariable[];
              }
            | undefined;
        let heldForDispatch = false;
        let rollback: (() => Promise<unknown>) | undefined;
        let projects: ProjectDetails[];
        try {
            projects = await this.store.update(async (currentProjects) => {
                const current = currentProjects.find(
                    (candidate) => candidate.path === project.path,
                );
                if (!current) return currentProjects;
                let arguments_: ProjectLaunchArgument[];
                try {
                    arguments_ = resolveProjectLaunchArguments(
                        prefs.editor_launch_arguments,
                        current.launch,
                    );
                } catch {
                    throw new Error(
                        t('projects:editProject.launch.arguments.invalid'),
                    );
                }
                let environment: EditorLaunchVariable[];
                try {
                    environment = resolveEditorEnvironment(
                        prefs.editor_launch_environment,
                        current.launch?.environment,
                        process.platform,
                    );
                } catch {
                    throw new Error(
                        t('projects:editProject.launch.environment.invalid'),
                    );
                }
                if (await usesLinkedGodotOnLinux(current.launch_path)) {
                    await repairLinkedLinuxEditor(
                        current,
                        applyEditorEnvironment(
                            getExternalProcessEnvironment(),
                            environment,
                            process.platform,
                        ),
                    );
                }
                let assignment = current.codeEditorLspAssignment;
                if (
                    assignment ||
                    current.codeEditorId === 'vscode' ||
                    current.codeEditorId === 'vscodium'
                ) {
                    const lsp = await this.prepareLspLaunch(
                        current,
                        currentProjects,
                        arguments_,
                        !options.allowMissingCodeEditor,
                        environment,
                        options,
                    );
                    if ('reason' in lsp) {
                        conflict = lsp;
                        return currentProjects;
                    }
                    assignment = lsp.assignment;
                    rollback = lsp.rollback;
                    if (assignment && assignment.mode !== 'default') {
                        this.startingProjectPorts.set(project.path, [
                            assignment.port,
                            ...Object.values(assignment.debugPorts ?? {}).map(
                                ({ port }) => port,
                            ),
                        ]);
                        heldForDispatch = true;
                    }
                }
                launchInputs = { arguments_, environment };
                return currentProjects.map((candidate) =>
                    candidate.path === project.path
                        ? {
                              ...candidate,
                              ...(assignment !==
                              candidate.codeEditorLspAssignment
                                  ? { codeEditorLspAssignment: assignment }
                                  : {}),
                              last_opened: new Date(),
                              ...(candidate.is_new !== undefined
                                  ? { is_new: false }
                                  : {}),
                          }
                        : candidate,
                );
            });
        } catch (error) {
            if (heldForDispatch) this.startingProjectPorts.delete(project.path);
            await rollback?.().catch((failure: unknown) =>
                logger.warn('Could not restore the workspace port', failure),
            );
            throw error;
        }
        if (conflict) return conflict;
        if (!launchInputs)
            return { launched: false, reason: 'project_unavailable', project };
        const launchedProject = projects.find(
            (candidate) => candidate.path === project.path,
        );
        this.newStatusUndo.delete(project.path);

        if (launchedProject) {
            project = launchedProject;
            try {
                await writeProjectLauncherConfig(launchedProject.path, {
                    release: launchedProject.release,
                    projectName: launchedProject.name,
                    launcherVersion: app.getVersion(),
                });
            } catch (error) {
                logger.warn(
                    `Failed to write project launcher config for '${launchedProject.name}'`,
                    error,
                );
            }
        }

        let result: LaunchProjectResult;
        try {
            result = await this.projectLaunch.launchProject(
                project,
                prefs,
                options,
                launchInputs,
            );
        } catch (error) {
            if (heldForDispatch) this.startingProjectPorts.delete(project.path);
            throw error;
        }
        if (heldForDispatch) {
            if (result.launched) {
                const projectPath = project.path;
                setTimeout(
                    () => this.startingProjectPorts.delete(projectPath),
                    editorStartupGraceMs,
                ).unref();
            } else {
                this.startingProjectPorts.delete(project.path);
            }
        }
        const latestProjects = await this.store.list().catch((error) => {
            logger.warn('Failed to refresh projects after launch', error);
        });
        if (latestProjects) publishProjectUpdates(latestProjects);
        return result;
    }

    /** Applies matching settings before Godot or its code editor opens.
     * @param project - Current project from the locked store.
     * @param projects - Current project list and its saved port assignments.
     * @param arguments_ - Effective Godot launch arguments.
     * @param useCodeEditor - Whether this launch uses the configured integration.
     * @param environment - Effective environment overrides for the Godot editor.
     * @param options - User choices for this launch attempt.
     */
    private async prepareLspLaunch(
        project: ProjectDetails,
        projects: ProjectDetails[],
        arguments_: ProjectLaunchArgument[],
        useCodeEditor: boolean,
        environment: EditorLaunchVariable[],
        options: LaunchProjectOptions,
    ): Promise<
        | ProjectLspLaunchConflict
        | {
              assignment?: ProjectDetails['codeEditorLspAssignment'];
              rollback?: () => Promise<unknown>;
          }
    > {
        const preference = project.codeEditorLsp;
        const previous = project.codeEditorLspAssignment;
        const ownedPort = previous?.ownsWorkspacePort
            ? previous.port
            : undefined;
        const previousAdapter = previous?.ownsDebugProfile
            ? previous.debugPorts?.debugAdapter?.port
            : undefined;
        const supported =
            project.codeEditorId === 'vscode' ||
            project.codeEditorId === 'vscodium';
        const managed =
            supported &&
            preference?.mode !== undefined &&
            preference.mode !== 'default';
        const followsGodot = useCodeEditor && supported && !managed;
        if (!managed && !followsGodot && !previous) return {};
        if (!useCodeEditor && !managed && supported)
            return { assignment: previous };
        const version =
            project.release?.base_version ?? project.release?.version ?? '';

        const custom =
            managed && preference?.mode === 'manual'
                ? getCustomProjectPorts(preference)
                : undefined;
        const ports: Partial<Record<'lsp' | ProjectDebugPortRole, number>> =
            custom ?? {};
        if (managed) {
            if (await usesLinkedGodotOnLinux(project.launch_path)) {
                throw new Error(t('projects:messages.lspLaunch.linkedGodot'));
            }
            if (
                arguments_.some(
                    ({ option }) =>
                        option === '--lsp-port' ||
                        option === '--dap-port' ||
                        (custom && option === '--debug-server'),
                )
            ) {
                throw new Error(
                    t('projects:messages.lspLaunch.duplicateArgument'),
                );
            }
            if (custom) {
                const issue = Object.values(getProjectPortIssues(custom))[0];
                if (issue)
                    throw new Error(
                        t(`projects:editProject.codeEditor.lsp.${issue}`),
                    );
            } else if (previous?.mode === 'automatic') {
                ports.lsp = previous.port;
                ports.debugAdapter = previous.debugPorts?.debugAdapter?.port;
            }
        }

        const loopback = { lsp: '127.0.0.1', remoteDebugger: '127.0.0.1' };
        const previousRemote =
            previous?.debugPorts?.remoteDebugger?.editorSettings;
        const previousFile =
            previous?.editorSettings?.file ??
            previous?.debugPorts?.debugAdapter?.editorSettings?.file ??
            previousRemote?.file;
        /** Gets current or previous editor hosts without treating a missing project as missing settings.
         * @param filename - Godot editor settings to read.
         * @param required - Whether this launch will write the file.
         */
        const readHosts = async (filename: string, required: boolean) => {
            try {
                return await readEditorPortHosts(
                    filename,
                    project.path,
                    version,
                    Boolean(custom || previousRemote),
                );
            } catch (error) {
                const { code, path } = error as NodeJS.ErrnoException & {
                    path?: string;
                };
                const missingSettings =
                    code === 'ENOENT' &&
                    (path === undefined || path === filename);
                if (!required && missingSettings) return loopback;
                logger.warn('Could not read Godot editor port hosts', error);
                throw new Error(
                    t(
                        missingSettings
                            ? 'projects:messages.lspLaunch.editorSettingsMissing'
                            : 'projects:messages.lspLaunch.workspaceConflict',
                    ),
                );
            }
        };
        const hosts = managed
            ? await readHosts(project.editor_settings_file, true)
            : loopback;
        const previousHosts =
            previousFile &&
            (!managed || previousFile !== project.editor_settings_file)
                ? await readHosts(previousFile, false)
                : hosts;
        if (managed && hosts.lsp !== '127.0.0.1' && hosts.lsp !== '0.0.0.0') {
            throw new Error(t('projects:messages.lspLaunch.lspHost'));
        }
        const roles = ['lsp', ...projectDebugPortRoles] as const;
        const observedPorts = new Map<
            string,
            Awaited<ReturnType<typeof readStoredEditorPorts>>
        >();
        for (const role of roles) {
            const prior =
                role === 'lsp' ? previous : previous?.debugPorts?.[role];
            const file = prior?.editorSettings?.file;
            if (file && !observedPorts.has(file)) {
                observedPorts.set(file, await readStoredEditorPorts(file));
            }
        }
        const ownsCurrentFile = observedPorts.has(project.editor_settings_file);
        const firstManagedWrite = managed && !ownsCurrentFile;
        const managedPorts = firstManagedWrite
            ? await readStoredEditorPorts(project.editor_settings_file)
            : observedPorts.get(project.editor_settings_file);
        const starting = new Set(
            [...this.startingProjectPorts.values()].flat(),
        );
        const replaced = new Set<number>();
        let changesOwnedSettings = roles.some((role) => {
            const prior =
                role === 'lsp' ? previous : previous?.debugPorts?.[role];
            return (
                (prior?.editorSettings &&
                    (prior.port !== ports[role] ||
                        prior.editorSettings.file !==
                            project.editor_settings_file)) ||
                (ports[role] !== undefined &&
                    ownsCurrentFile &&
                    managedPorts &&
                    managedPorts[role] !== ports[role])
            );
        });
        for (const role of roles) {
            const port = ports[role];
            if (port === undefined) continue;
            const prior =
                role === 'lsp' ? previous : previous?.debugPorts?.[role];
            const host = role === 'debugAdapter' ? '127.0.0.1' : hosts[role];
            const pending = starting.has(port);
            if (!pending && (await probeProjectLspPort(port, host)) !== null)
                continue;
            const canReassign =
                !pending &&
                managed &&
                previous?.mode === 'automatic' &&
                preference?.mode === 'automatic' &&
                role !== 'remoteDebugger' &&
                prior?.port === port;
            if (
                canReassign &&
                options.reassignAutomaticPorts?.[role] === port
            ) {
                replaced.add(port);
                delete ports[role];
                changesOwnedSettings ||= Boolean(
                    prior?.editorSettings ||
                        observedPorts.has(project.editor_settings_file),
                );
                continue;
            }
            const previousPort = Boolean(
                changesOwnedSettings &&
                    prior?.port === port &&
                    (prior.editorSettings || ownsCurrentFile),
            );
            const busyPortKey =
                custom && !pending && !previousPort
                    ? JSON.stringify([
                          project.codeEditorId,
                          project.editor_settings_file,
                          preference,
                          previous,
                          role,
                          host,
                          port,
                      ])
                    : undefined;
            if (busyPortKey && options.acceptedBusyPorts?.includes(busyPortKey))
                continue;
            return {
                launched: false,
                reason: 'lsp_port_busy',
                project,
                port,
                ...(role !== 'lsp' ? { role } : {}),
                ...(canReassign ? { canReassign: true } : {}),
                ...(busyPortKey ? { busyPortKey } : {}),
                ...(previousPort ? { previous: true } : {}),
            };
        }
        const confirmationKey = JSON.stringify([
            previous,
            preference,
            project.editor_settings_file,
            [...replaced],
            [...observedPorts],
            managedPorts,
            hosts,
            previousHosts,
        ]);
        if (changesOwnedSettings) {
            for (const role of roles) {
                const prior =
                    role === 'lsp' ? previous : previous?.debugPorts?.[role];
                const file = prior?.editorSettings?.file ?? previousFile;
                if (
                    !file ||
                    (!prior && (!managedPorts || ports[role] === undefined))
                )
                    continue;
                const actual = observedPorts.get(file);
                if (!actual && !prior?.editorSettings) continue;
                const recorded =
                    prior?.port ?? actual?.[role] ?? defaultEditorPorts[role];
                const bindHosts =
                    file === project.editor_settings_file && managed
                        ? hosts
                        : previousHosts;
                const host =
                    role === 'debugAdapter' ? '127.0.0.1' : bindHosts[role];
                for (const port of ownedPortsToCheck(role, recorded, actual)) {
                    if (
                        role !== 'remoteDebugger' &&
                        port === prior?.port &&
                        options.reassignAutomaticPorts?.[role] === port &&
                        replaced.has(port) &&
                        file === project.editor_settings_file
                    )
                        continue;
                    if (
                        starting.has(port) ||
                        (await probeProjectLspPort(port, host)) === null
                    )
                        return {
                            launched: false,
                            reason: 'lsp_port_busy',
                            project,
                            port,
                            ...(role !== 'lsp' ? { role } : {}),
                            previous: true,
                        };
                }
            }
            if (options.confirmedPortChange !== confirmationKey)
                return {
                    launched: false,
                    reason: 'lsp_settings_change',
                    project,
                    confirmationKey,
                };
        }
        if (managed && !custom) {
            const reserved = new Set([...starting, ...replaced]);
            for (const other of projects) {
                if (other.path === project.path) continue;
                const assigned = other.codeEditorLspAssignment;
                if (assigned && assigned.mode !== 'default') {
                    reserved.add(assigned.port);
                    for (const { port } of Object.values(
                        assigned.debugPorts ?? {},
                    ))
                        reserved.add(port);
                }
                if (other.codeEditorLsp?.mode === 'manual') {
                    for (const port of Object.values(
                        getCustomProjectPorts(other.codeEditorLsp),
                    ))
                        reserved.add(port);
                }
            }
            for (const port of Object.values(ports))
                if (port !== undefined) reserved.add(port);
            ports.lsp ??= await selectProjectLspPort(reserved, hosts.lsp);
            ports.debugAdapter ??= await selectProjectLspPort(
                new Set([...reserved, ports.lsp]),
            );
        }

        if (
            managed &&
            (await hasConflictingProjectPortOverride(
                project.path,
                ports,
                version,
            ))
        ) {
            if (!custom) {
                return {
                    launched: false,
                    reason: 'lsp_project_override',
                    project,
                };
            }
            throw new Error(
                t('projects:messages.lspLaunch.projectOverrideConflict'),
            );
        }

        if (
            firstManagedWrite &&
            managedPorts &&
            options.confirmedPortChange !== confirmationKey &&
            roles.some(
                (role) =>
                    ports[role] !== undefined &&
                    ports[role] !==
                        (managedPorts[role] ?? defaultEditorPorts[role]),
            )
        ) {
            for (const role of roles) {
                if (ports[role] === undefined) continue;
                const port = managedPorts[role] ?? defaultEditorPorts[role];
                const host =
                    role === 'debugAdapter' ? '127.0.0.1' : hosts[role];
                if (
                    starting.has(port) ||
                    (await probeProjectLspPort(port, host)) === null
                )
                    return {
                        launched: false,
                        reason: 'lsp_settings_change',
                        project,
                        confirmationKey,
                    };
            }
        }

        const restore: (() => Promise<unknown>)[] = [];
        const rollback = () => rollbackPortEdits(restore);

        try {
            const settings: Partial<
                Record<(typeof roles)[number], ProjectEditorPortSetting>
            > = {};
            const file = project.editor_settings_file;
            const edits: (GodotEditorPortEdit & { file: string })[] = [];
            for (const role of roles) {
                const prior =
                    role === 'lsp' ? previous : previous?.debugPorts?.[role];
                const oldSettings = prior?.editorSettings;
                const next = ports[role];
                if (
                    oldSettings &&
                    (next === undefined || oldSettings.file !== file)
                ) {
                    edits.push({
                        file: oldSettings.file,
                        role,
                        port: oldSettings.previousPort,
                        expected: prior.port,
                    });
                }
                if (next !== undefined) {
                    edits.push({
                        file,
                        role,
                        port: next,
                        expected: managedPorts?.[role],
                        requireMatch: true,
                    });
                }
            }
            for (const [target, changes] of Map.groupBy(
                edits,
                ({ file }) => file,
            )) {
                const edit = await updateGodotEditorPorts(target, changes);
                if (edit.rollback) restore.push(edit.rollback);
                if (target !== file) continue;
                for (const { role, port, requireMatch } of changes) {
                    if (!requireMatch) continue;
                    const old = edit.previous[role] ?? null;
                    const prior =
                        role === 'lsp'
                            ? previous
                            : previous?.debugPorts?.[role];
                    if (
                        prior?.editorSettings &&
                        prior.editorSettings.file === file &&
                        old === prior.port
                    )
                        settings[role] = prior.editorSettings;
                    else if (old !== port)
                        settings[role] = { file, previousPort: old };
                }
            }
            // Restore previous Launcher-owned Godot values before reading what Godot will use.
            const linkedSettings =
                followsGodot &&
                (await usesLinkedGodotOnLinux(project.launch_path))
                    ? await linkedGodotSettingsDirectory(
                          project.launch_path,
                          project.path,
                          applyEditorEnvironment(
                              getExternalProcessEnvironment(),
                              environment,
                              process.platform,
                          ),
                      )
                    : undefined;
            const workspacePorts: typeof ports & { lspHost?: string } =
                followsGodot
                    ? await readEffectiveEditorPorts(
                          project.path,
                          project.editor_settings_file,
                          arguments_,
                          version,
                          linkedSettings,
                      )
                    : ports;
            if (
                followsGodot &&
                workspacePorts.lsp === 6008 &&
                (await probeProjectLspPort(6005, workspacePorts.lspHost)) ===
                    null
            ) {
                throw new Error(
                    'Godot Tools tries the occupied port 6005 before port 6008',
                );
            }
            const workspace = await syncProjectLspWorkspace(
                project.path,
                ownedPort,
                workspacePorts.lsp,
                ...(previous?.workspaceLspHost || workspacePorts.lspHost
                    ? [
                          {
                              owned: previous?.workspaceLspHost,
                              next: workspacePorts.lspHost,
                          },
                      ]
                    : []),
            );
            if (workspace.changed) {
                restore.push(
                    workspace.rollback ??
                        (() =>
                            syncProjectLspWorkspace(
                                project.path,
                                workspacePorts.lsp,
                                workspace.previousPort,
                                ...(workspace.ownedHost
                                    ? [{ owned: workspace.ownedHost }]
                                    : []),
                            )),
                );
            }
            const profile = await syncProjectDebugProfile(
                project.path,
                previousAdapter,
                workspacePorts.debugAdapter,
                followsGodot,
            );
            if (profile.changed) {
                restore.push(
                    profile.rollback ??
                        (() =>
                            syncProjectDebugProfile(
                                project.path,
                                workspacePorts.debugAdapter,
                                profile.previousPort,
                            )),
                );
            }

            const debugPorts: NonNullable<
                NonNullable<
                    ProjectDetails['codeEditorLspAssignment']
                >['debugPorts']
            > = {};
            for (const role of projectDebugPortRoles) {
                const port =
                    role === 'debugAdapter'
                        ? workspacePorts.debugAdapter
                        : ports[role];
                if (port !== undefined)
                    debugPorts[role] = { port, editorSettings: settings[role] };
            }
            return {
                assignment:
                    workspacePorts.lsp === undefined
                        ? undefined
                        : {
                              port: workspacePorts.lsp,
                              mode: followsGodot
                                  ? 'default'
                                  : custom
                                    ? 'manual'
                                    : 'automatic',
                              ownsWorkspacePort: workspace.owned,
                              ...(workspace.ownedHost
                                  ? { workspaceLspHost: workspace.ownedHost }
                                  : {}),
                              editorSettings: settings.lsp,
                              debugPorts,
                              ownsDebugProfile: profile.owned,
                          },
                rollback,
            };
        } catch (error) {
            await rollback();
            logger.warn('Could not update the project ports', error);
            if (followsGodot)
                return {
                    launched: false,
                    reason: 'lsp_default_sync_conflict',
                    project,
                };
            throw new Error(
                t(
                    managed
                        ? 'projects:messages.lspLaunch.workspaceConflict'
                        : 'projects:messages.lspLaunch.restoreConflict',
                ),
            );
        }
    }

    /**
     * Revalidates one project.
     *
     * @param project - Project to validate.
     */
    checkProjectValid(project: ProjectDetails) {
        return validateProject(project, {}, this.git);
    }

    /**
     * Revalidates and persists every project.
     *
     * @param options - Optional validation behaviour for internal consumers.
     */
    async checkAllProjectsValid(options: ProjectValidationOptions = {}) {
        const projects = await checkAndUpdateProjects(
            options,
            this.git,
            this.store,
        );
        if (options.publishResult) {
            publishProjectUpdates(projects);
        } else {
            void updateLinuxTray();
        }
        return projects;
    }

    /** Quickly refreshes renderer-visible health for every stored project. */
    async refreshProjectHealth(): Promise<void> {
        const result = await checkAndUpdateProjectHealth(this.store);
        if (result.changed) {
            publishProjectUpdates(result.projects);
        }
    }
}

/**
 * Validates a project display name.
 *
 * @param name - Trimmed project name.
 * @returns A bridge-compatible validation failure, or null.
 */
function validateProjectName(name: string): RenameProjectResult | null {
    if (name.length === 0) {
        return {
            success: false,
            error: t('projects:renameProject.errors.nameRequired'),
            errorField: 'name',
        };
    }

    if (hasControlCharacters(name)) {
        return {
            success: false,
            error: t('projects:renameProject.errors.invalidName'),
            errorField: 'name',
        };
    }

    return null;
}

/**
 * Checks whether a value contains ASCII control characters.
 *
 * @param value - Value to inspect.
 * @returns Whether the value contains a control character.
 */
function hasControlCharacters(value: string): boolean {
    return Array.from(value).some((character) => {
        const codePoint = character.codePointAt(0) ?? 0;
        return codePoint <= 31 || codePoint === 127;
    });
}

/**
 * Returns pinned project paths in their current display order.
 *
 * @param projects - Current project list.
 * @returns Ordered pinned project paths.
 */
function getPinnedPathsInOrder(projects: ProjectDetails[]): string[] {
    return projects
        .filter((project) => project.pinned)
        .sort((first, second) => {
            const firstOrder = isValidPinnedOrder(first.pinned_order)
                ? first.pinned_order
                : undefined;
            const secondOrder = isValidPinnedOrder(second.pinned_order)
                ? second.pinned_order
                : undefined;

            if (
                firstOrder !== undefined &&
                secondOrder !== undefined &&
                firstOrder !== secondOrder
            ) {
                return firstOrder - secondOrder;
            }
            if ((firstOrder !== undefined) !== (secondOrder !== undefined)) {
                return firstOrder !== undefined ? -1 : 1;
            }

            const dateDifference =
                (second.last_opened?.getTime() ?? 0) -
                (first.last_opened?.getTime() ?? 0);
            return dateDifference || first.name.localeCompare(second.name);
        })
        .map((project) => project.path);
}

/**
 * Applies a complete pinned ordering to the project list.
 *
 * @param projects - Current project list.
 * @param orderedProjectPaths - Pinned project paths in display order.
 * @returns Updated project list.
 */
function applyPinnedOrder(
    projects: ProjectDetails[],
    orderedProjectPaths: string[],
): ProjectDetails[] {
    const orderByPath = new Map(
        orderedProjectPaths.map((projectPath, index) => [projectPath, index]),
    );
    return projects.map((project) => ({
        ...project,
        pinned_order: project.pinned
            ? orderByPath.get(project.path)
            : undefined,
    }));
}

/**
 * Checks whether two path lists contain the same unique paths.
 *
 * @param left - First path list.
 * @param right - Second path list.
 * @returns Whether both lists contain the same unique paths.
 */
function hasSameProjectPaths(left: string[], right: string[]): boolean {
    return (
        left.length === right.length &&
        new Set(left).size === left.length &&
        new Set(right).size === right.length &&
        left.every((projectPath) => right.includes(projectPath))
    );
}

/**
 * Checks whether a pinned order is usable.
 *
 * @param value - Candidate pinned order.
 * @returns Whether the order is a non-negative integer.
 */
function isValidPinnedOrder(value: number | undefined): value is number {
    return value !== undefined && Number.isInteger(value) && value >= 0;
}

const defaultEditorPorts = {
    lsp: 6005,
    debugAdapter: 6006,
    remoteDebugger: 6007,
};

/** Checks both a recorded port and any live configuration that replaced it.
 * @param role - Godot service being checked.
 * @param recorded - Port last written by Launcher.
 * @param observed - Ports currently saved on disk, when available.
 */
function ownedPortsToCheck(
    role: keyof typeof defaultEditorPorts,
    recorded: number,
    observed: Awaited<ReturnType<typeof readStoredEditorPorts>>,
) {
    return new Set([
        recorded,
        observed ? (observed[role] ?? defaultEditorPorts[role]) : recorded,
    ]);
}

/** Undoes completed port edits in reverse order.
 * @param edits - Guarded undo operations for completed writes.
 */
async function rollbackPortEdits(edits: (() => Promise<unknown>)[]) {
    for (const undo of edits.reverse()) {
        await undo().catch((error: unknown) =>
            logger.warn('Could not restore the project port settings', error),
        );
    }
    edits.length = 0;
}
