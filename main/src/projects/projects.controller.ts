import {
    BridgeController,
    createIpcHandleTyped,
} from '@mariodebono/di-electron';
import type {
    AddProjectOptions,
    CodeEditorId,
    CreateProjectDestinationInspection,
    CreateProjectGitOptions,
    CreateProjectParentRepositoryConsent,
    CreateProjectPublicationOptions,
    CreateProjectSource,
    EditorLaunchVariable,
    GitIdentity,
    InstalledRelease,
    LaunchProjectOptions,
    ProjectDetails,
    ProjectEditorSelection,
    ProjectEditorSelectionExpectation,
    ProjectLaunchArgument,
    ProjectLspPreference,
    ProjectPublicationRecoveryAction,
    ProjectsBridge,
    RemoteProjectImportRequest,
    RenameProjectOptions,
    RendererType,
    ResolveRemoteProjectCloneAction,
} from '@shared/contracts';
// biome-ignore lint/style/useImportType: Required for DI constructor metadata
import { GodotProjectListService } from './godot-project-list.service.js';
// biome-ignore lint/style/useImportType: Required for DI constructor metadata
import { ProjectFolderScanService } from './project-folder-scan.service.js';
// biome-ignore lint/style/useImportType: Required for DI constructor metadata
import { ProjectRunService } from './project-run.service.js';
// biome-ignore lint/style/useImportType: Required for DI constructor metadata
import { ProjectsService } from './projects.service.js';

const ProjectsHandler = createIpcHandleTyped<ProjectsBridge>();

/** Handles project requests from the renderer. */
@BridgeController({ namespace: 'projects' })
export class ProjectsController implements ProjectsBridge {
    /**
     * Creates the project controller.
     *
     * @param projects - Project workflow facade.
     * @param folderScan - Read-only local project scanner.
     * @param godotLists - Read-only Godot registration source reader.
     * @param projectRuns - Separate game runtime boundary.
     */
    constructor(
        private readonly projects: ProjectsService,
        private readonly folderScan: ProjectFolderScanService,
        private readonly godotLists: GodotProjectListService,
        private readonly projectRuns: ProjectRunService,
    ) {}

    /** Finds existing normal Godot project lists. */
    @ProjectsHandler('discoverGodotProjectLists')
    discoverGodotProjectLists() {
        return this.godotLists.discover();
    }

    /** Inspects a Godot project list without changing its contents.
     * @param source - Absolute source file chosen by the user.
     * @param scanId - Renderer identity for this read.
     */
    @ProjectsHandler('readGodotProjectList')
    readGodotProjectList(source: string, scanId: string) {
        return this.godotLists.read(source, scanId);
    }

    /** Scans the selected folder without changing project files.
     * @param folder - Absolute root selected in the native picker.
     * @param scanId - Unique identifier for progress and cancellation.
     */
    @ProjectsHandler('scanProjectFolder')
    scanProjectFolder(folder: string, scanId: string) {
        return this.folderScan.scan(folder, scanId);
    }

    /** Stops a scan while retaining discoveries.
     * @param scanId - Exact identifier of the active scan.
     */
    @ProjectsHandler('cancelProjectFolderScan')
    async cancelProjectFolderScan(scanId: string) {
        return this.folderScan.cancel(scanId);
    }

    /**
     * Clones a remote repository and discovers its Godot projects.
     *
     * @param request - Renderer-safe remote source and destination request.
     */
    @ProjectsHandler('importRemoteProject')
    importRemoteProject(request: RemoteProjectImportRequest) {
        return this.projects.importRemoteProject(request);
    }

    /**
     * Cancels the active remote clone job.
     *
     * @param jobId - Exact process-local clone job ID.
     */
    @ProjectsHandler('cancelRemoteProjectImport')
    cancelRemoteProjectImport(jobId: string) {
        return this.projects.cancelRemoteProjectImport(jobId);
    }

    /**
     * Keeps or deletes the exact final clone owned by an import job.
     *
     * @param jobId - Exact process-local clone job ID.
     * @param action - Whether to retain the clone or delete it.
     */
    @ProjectsHandler('resolveRemoteProjectClone')
    resolveRemoteProjectClone(
        jobId: string,
        action: ResolveRemoteProjectCloneAction,
    ) {
        return this.projects.resolveRemoteProjectClone(jobId, action);
    }

    /**
     * Sets repository-scoped Git identity for an unchanged imported clone.
     *
     * @param jobId - Exact process-local clone job ID.
     * @param identity - Complete identity to write to the clone.
     */
    @ProjectsHandler('setRemoteProjectGitIdentity')
    setRemoteProjectGitIdentity(jobId: string, identity: GitIdentity) {
        return this.projects.setRemoteProjectGitIdentity(jobId, identity);
    }

    /**
     * Initialises validated public submodules for one retained remote clone.
     *
     * @param jobId - Exact process-local clone job ID.
     */
    @ProjectsHandler('initialiseRemoteProjectSubmodules')
    initialiseRemoteProjectSubmodules(jobId: string) {
        return this.projects.initialiseRemoteProjectSubmodules(jobId);
    }

    /**
     * Inspects one anonymous public Git source.
     *
     * @param url - Anonymous HTTPS repository URL.
     */
    @ProjectsHandler('inspectPublicGitSource')
    inspectPublicGitSource(url: string) {
        return this.projects.inspectPublicGitSource(url);
    }

    /**
     * Lists one page of connected hosting repositories.
     *
     * @param providerId - Registered hosting provider ID.
     * @param cursor - Optional opaque browse cursor.
     */
    @ProjectsHandler('listConnectedRepositories')
    listConnectedRepositories(providerId: string, cursor?: string) {
        return this.projects.listConnectedRepositories(providerId, cursor);
    }

    /** Gets every stored project. */
    @ProjectsHandler('getProjectsDetails')
    getProjectsDetails() {
        return this.projects.getProjectsDetails();
    }

    /** Checks whether managed ports can use the current Linux project editor.
     * @param projectPath - Exact project path.
     */
    @ProjectsHandler('isProjectEditorLinked')
    isProjectEditorLinked(projectPath: string) {
        return this.projects.isProjectEditorLinked(projectPath);
    }

    /** Refreshes safe GitHub links for the current stored projects. */
    @ProjectsHandler('refreshProjectGitHubLinks')
    refreshProjectGitHubLinks() {
        return this.projects.refreshProjectGitHubLinks();
    }

    /**
     * Lists current owner routes eligible for Create Project publishing.
     *
     * @param providerId - Registered repository provider ID.
     */
    @ProjectsHandler('listCreateProjectPublicationTargets')
    listCreateProjectPublicationTargets(providerId: string) {
        return this.projects.listCreateProjectPublicationTargets(providerId);
    }

    /**
     * Checks whether one selected owner visibly contains a repository name.
     *
     * @param publication - Renderer-safe owner route and repository name.
     */
    @ProjectsHandler('checkCreateProjectRepositoryNameAvailability')
    checkCreateProjectRepositoryNameAvailability(
        publication: CreateProjectPublicationOptions,
    ) {
        return this.projects.checkCreateProjectRepositoryNameAvailability(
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
    @ProjectsHandler('inspectCreateProjectDestination')
    inspectCreateProjectDestination(
        projectName: string,
        overwriteProjectPath?: string,
    ): Promise<CreateProjectDestinationInspection> {
        return this.projects.inspectCreateProjectDestination(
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
    @ProjectsHandler('inspectCreateProjectRepository')
    inspectCreateProjectRepository(
        projectName: string,
        overwriteProjectPath?: string,
    ) {
        return this.projects.inspectCreateProjectRepository(
            projectName,
            overwriteProjectPath,
        );
    }

    /** Cancels a source copy before final registration.
     * @param jobId - Exact active creation job.
     */
    @ProjectsHandler('cancelCreateProjectCopy')
    async cancelCreateProjectCopy(jobId: string) {
        return this.projects.cancelCreateProjectCopy(jobId);
    }

    /**
     * Creates and registers a project.
     *
     * @param name - Display name for the new project.
     * @param release - Godot editor assigned to the project.
     * @param renderer - Godot renderer selected for the project.
     * @param codeEditorId - Optional code editor integration.
     * @param withGit - Whether Git setup is requested.
     * @param overwriteProjectPath - Optional existing target to replace.
     * @param gitOptions - Optional initial commit, identity, and Git LFS choices.
     * @param publication - Optional private repository publication request.
     * @param source - Optional existing project and captured copy choices.
     * @param parentRepositoryConsent - Exact parent repository accepted for this submission.
     */
    @ProjectsHandler('createProject')
    createProject(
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
    ) {
        return this.projects.createProject(
            name,
            release,
            renderer,
            codeEditorId,
            withGit,
            overwriteProjectPath,
            gitOptions,
            publication,
            parentRepositoryConsent,
            ...(source ? [source] : []),
        );
    }

    /**
     * Retries one process-local publication attempt for its exact project.
     *
     * @param attemptId - Opaque failed publication attempt ID.
     * @param publication - Optional edited selection before remote creation.
     * @param recoveryAction - Exact uncertain-recovery action shown by main.
     */
    @ProjectsHandler('retryCreateProjectPublication')
    retryCreateProjectPublication(
        attemptId: string,
        publication?: CreateProjectPublicationOptions,
        recoveryAction?: ProjectPublicationRecoveryAction,
    ) {
        return this.projects.retryCreateProjectPublication(
            attemptId,
            publication,
            recoveryAction,
        );
    }

    /**
     * Discards one process-local publication attempt without changing repositories.
     *
     * @param attemptId - Opaque failed publication attempt ID.
     */
    @ProjectsHandler('discardCreateProjectPublication')
    discardCreateProjectPublication(attemptId: string) {
        return this.projects.discardCreateProjectPublication(attemptId);
    }

    /**
     * Removes one project from Launcher without deleting its directory.
     *
     * @param project - Project to remove.
     * @param editorClosed - Whether the user confirmed closing Godot.
     */
    @ProjectsHandler('removeProject')
    removeProject(project: ProjectDetails, editorClosed?: boolean) {
        return editorClosed
            ? this.projects.removeProject(project, editorClosed)
            : this.projects.removeProject(project);
    }

    /**
     * Renames a project and optionally its Godot project name.
     *
     * @param project - Project to rename.
     * @param options - New name and Godot project update choice.
     */
    @ProjectsHandler('renameProject')
    renameProject(project: ProjectDetails, options: RenameProjectOptions) {
        return this.projects.renameProject(project, options);
    }

    /**
     * Reads the project name stored in project.godot.
     *
     * @param project - Project whose Godot name is required.
     */
    @ProjectsHandler('getProjectGodotName')
    getProjectGodotName(project: ProjectDetails) {
        return this.projects.getProjectGodotName(project);
    }

    /**
     * Reads the names of explicitly selected project files without registering them.
     * @param paths - Bounded list of selected project files.
     */
    @ProjectsHandler('inspectProjectImports')
    inspectProjectImports(paths: string[]) {
        return this.projects.inspectProjectImports(paths);
    }

    /**
     * Adds an existing project to Launcher.
     *
     * @param projectPath - Selected project file or directory path.
     * @param options - Optional missing-editor resolution.
     */
    @ProjectsHandler('addProject')
    addProject(projectPath: string, options?: AddProjectOptions) {
        return this.projects.addProject(projectPath, options);
    }

    /**
     * Changes the Godot editor assigned to a project.
     *
     * @param project - Project to update.
     * @param selection - Installed editor or official editor selection to assign.
     * @param expectedEditor - Optional current selection required for repair.
     */
    @ProjectsHandler('setProjectEditor')
    setProjectEditor(
        project: ProjectDetails,
        selection: ProjectEditorSelection,
        expectedEditor?: ProjectEditorSelectionExpectation,
    ) {
        return expectedEditor
            ? this.projects.setProjectEditor(project, selection, expectedEditor)
            : this.projects.setProjectEditor(project, selection);
    }

    /**
     * Changes whether a project opens in windowed mode.
     *
     * @param project - Project to update.
     * @param openWindowed - Whether to request windowed mode.
     */
    @ProjectsHandler('setProjectWindowed')
    setProjectWindowed(project: ProjectDetails, openWindowed: boolean) {
        return this.projects.setProjectWindowed(project, openWindowed);
    }

    /**
     * Changes whether a project launches with a visible console.
     *
     * @param project - Project to update.
     * @param launchWithConsole - Whether to request console mode.
     */
    @ProjectsHandler('setProjectLaunchWithConsole')
    setProjectLaunchWithConsole(
        project: ProjectDetails,
        launchWithConsole: boolean,
    ) {
        return this.projects.setProjectLaunchWithConsole(
            project,
            launchWithConsole,
        );
    }

    /** Saves the environment settings for a project.
     * @param path - Exact project path.
     * @param variables - Project variables.
     * @param skippedDefaults - Names of global variables to skip.
     */
    @ProjectsHandler('setProjectLaunchEnvironment')
    setProjectLaunchEnvironment(
        path: string,
        variables: EditorLaunchVariable[],
        skippedDefaults: string[],
    ) {
        return this.projects.setProjectLaunchEnvironment(
            path,
            variables,
            skippedDefaults,
        );
    }

    /** Saves the project's language server preference.
     * @param path - Exact project path.
     * @param preference - Language server mode and optional fixed port.
     */
    @ProjectsHandler('setProjectLspPreference')
    setProjectLspPreference(path: string, preference: ProjectLspPreference) {
        return this.projects.setProjectLspPreference(path, preference);
    }

    /**
     * Saves the project's ordered Godot arguments.
     * @param path - Project to update.
     * @param arguments_ - Ordered argument rows.
     * @param skippedDefaults - Default options disabled for this project.
     */
    @ProjectsHandler('setProjectLaunchArguments')
    setProjectLaunchArguments(
        path: string,
        arguments_: ProjectLaunchArgument[],
        skippedDefaults?: string[],
    ) {
        return this.projects.setProjectLaunchArguments(
            path,
            arguments_,
            skippedDefaults,
        );
    }

    /** Clears a project's New status and offers a matching Undo.
     * @param project - Project whose New flag should be cleared.
     */
    @ProjectsHandler('clearProjectNewStatus')
    clearProjectNewStatus(project: ProjectDetails) {
        return this.projects.clearProjectNewStatus(project);
    }

    /** Restores the New status owned by an unopened project's clear operation.
     * @param undoToken - Transient identity returned by the matching clear.
     */
    @ProjectsHandler('undoClearProjectNewStatus')
    undoClearProjectNewStatus(undoToken: string) {
        return this.projects.undoClearProjectNewStatus(undoToken);
    }

    /**
     * Changes whether a project is pinned.
     *
     * @param project - Project to update.
     * @param pinned - Whether the project should be pinned.
     */
    @ProjectsHandler('setProjectPinned')
    setProjectPinned(project: ProjectDetails, pinned: boolean) {
        return this.projects.setProjectPinned(project, pinned);
    }

    /**
     * Reorders the pinned projects.
     *
     * @param orderedProjectPaths - Pinned project paths in display order.
     */
    @ProjectsHandler('reorderPinnedProjects')
    reorderPinnedProjects(orderedProjectPaths: string[]) {
        return this.projects.reorderPinnedProjects(orderedProjectPaths);
    }

    /**
     * Changes the code editor assigned to a project.
     *
     * @param project - Project to update.
     * @param codeEditorId - Code editor to assign, or null to disable it.
     */
    @ProjectsHandler('setProjectCodeEditor')
    setProjectCodeEditor(
        project: ProjectDetails,
        codeEditorId: CodeEditorId | null,
    ) {
        return this.projects.setProjectCodeEditor(project, codeEditorId);
    }

    /**
     * Resets Launcher-owned code editor configuration for a project.
     *
     * @param project - Project whose configuration should be reset.
     */
    @ProjectsHandler('resetProjectCodeEditorConfig')
    resetProjectCodeEditorConfig(project: ProjectDetails) {
        return this.projects.resetProjectCodeEditorConfig(project);
    }

    /**
     * Initializes or detects the Git repository for a project.
     *
     * @param project - Project to inspect or initialize.
     */
    @ProjectsHandler('initializeProjectGit')
    initializeProjectGit(project: ProjectDetails) {
        return this.projects.initializeProjectGit(project);
    }

    /**
     * Gets effective Git identity values for a project.
     *
     * @param project - Project whose Git identity is required.
     */
    @ProjectsHandler('getProjectGitIdentity')
    getProjectGitIdentity(project: ProjectDetails) {
        return this.projects.getProjectGitIdentity(project);
    }

    /**
     * Saves repository-scoped Git identity for a project.
     *
     * @param project - Project whose repository should be configured.
     * @param identity - Git identity to save.
     */
    @ProjectsHandler('setProjectGitIdentity')
    setProjectGitIdentity(project: ProjectDetails, identity: GitIdentity) {
        return this.projects.setProjectGitIdentity(project, identity);
    }

    /**
     * Exports the Godot editor settings for a project.
     *
     * @param project - Project whose settings should be exported.
     */
    @ProjectsHandler('exportProjectEditorSettings')
    exportProjectEditorSettings(project: ProjectDetails) {
        return this.projects.exportProjectEditorSettings(project);
    }

    /**
     * Imports Godot editor settings into a project.
     *
     * @param project - Project that receives the imported settings.
     */
    @ProjectsHandler('importProjectEditorSettings')
    importProjectEditorSettings(project: ProjectDetails) {
        return this.projects.importProjectEditorSettings(project);
    }

    /**
     * Opens the registered project's associated code editor.
     * @param projectPath - Exact registered project folder.
     */
    @ProjectsHandler('openProjectCodeEditor')
    openProjectCodeEditor(projectPath: string) {
        return this.projects.openProjectCodeEditor(projectPath);
    }

    /**
     * Launches a project with its configured post-launch action.
     *
     * @param project - Project to launch.
     * @param options - Optional launch overrides.
     */
    @ProjectsHandler('launchProject')
    launchProject(project: ProjectDetails, options?: LaunchProjectOptions) {
        return this.projects.launchProject(project, options);
    }

    /** Checks the registered project's current run readiness.
     * @param projectPath - Exact registered project folder.
     */
    @ProjectsHandler('inspectProjectRun')
    inspectProjectRun(projectPath: string) {
        return this.projectRuns.inspectProjectRun(projectPath);
    }

    /** Starts the registered project's configured main scene.
     * @param projectPath - Exact registered project folder.
     */
    @ProjectsHandler('runProject')
    runProject(projectPath: string) {
        return this.projectRuns.runProject(projectPath);
    }

    /**
     * Revalidates one project.
     *
     * @param project - Project to validate.
     */
    @ProjectsHandler('checkProjectValid')
    checkProjectValid(project: ProjectDetails) {
        return this.projects.checkProjectValid(project);
    }

    /** Revalidates and persists every project. */
    @ProjectsHandler('checkAllProjectsValid')
    checkAllProjectsValid() {
        return this.projects.checkAllProjectsValid();
    }
}
