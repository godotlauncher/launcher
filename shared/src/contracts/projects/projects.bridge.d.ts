import type {
    CodeEditorId,
    OpenProjectCodeEditorResult,
} from '../codeEditorIntegration/index.js';
import type { InstalledRelease } from '../releases/index.js';
import type {
    AddProjectOptions,
    AddProjectToListResult,
    CancelRemoteProjectImportResult,
    ChangeProjectEditorResult,
    CheckCreateProjectRepositoryNameAvailabilityResult,
    ClearProjectNewStatusResult,
    CreateProjectDestinationInspection,
    CreateProjectGitOptions,
    CreateProjectParentRepositoryConsent,
    CreateProjectPublicationOptions,
    CreateProjectResult,
    CreateProjectSource,
    EditorLaunchVariable,
    FolderProjectScanResult,
    GitIdentity,
    GitRepositoryInspection,
    GodotProjectListResult,
    InitialiseRemoteProjectSubmodulesResult,
    InitializeProjectGitResult,
    LaunchProjectOptions,
    LaunchProjectResult,
    ListConnectedRepositoriesResult,
    ListCreateProjectPublicationTargetsResult,
    ProjectDetails,
    ProjectEditorSelection,
    ProjectEditorSelectionExpectation,
    ProjectGitHubLink,
    ProjectGitIdentityResult,
    ProjectImportInspection,
    ProjectLaunchArgument,
    ProjectLspPreference,
    ProjectPublicationRecoveryAction,
    ProjectRunReadiness,
    PublicGitSourceInspectionResult,
    RemoteProjectImportRequest,
    RemoteProjectImportResult,
    RenameProjectOptions,
    RenameProjectResult,
    RendererType,
    ResolveRemoteProjectCloneAction,
    ResolveRemoteProjectCloneResult,
    RunProjectResult,
    SetProjectCodeEditorResult,
    SetRemoteProjectGitIdentityResult,
} from './index.js';

/** Defines project requests available to the renderer. */
export type ProjectsBridge = {
    /** Finds known Godot Project Manager registration lists. */
    discoverGodotProjectLists(): Promise<string[]>;
    /** Inspects a selected registration list without modifying source files. */
    readGodotProjectList(
        source: string,
        scanId: string,
    ): Promise<GodotProjectListResult>;
    /** Scans one existing folder without changing its contents. */
    scanProjectFolder(
        folder: string,
        scanId: string,
    ): Promise<FolderProjectScanResult>;
    /** Stops the matching scan while retaining discoveries. */
    cancelProjectFolderScan(scanId: string): Promise<boolean>;

    /** Clones a repository and discovers its Godot projects. */
    importRemoteProject(
        request: RemoteProjectImportRequest,
    ): Promise<RemoteProjectImportResult>;

    /** Cancels the active remote project import when it is still cancellable. */
    cancelRemoteProjectImport(
        jobId: string,
    ): Promise<CancelRemoteProjectImportResult>;

    /** Keeps or deletes the exact final clone owned by an import job. */
    resolveRemoteProjectClone(
        jobId: string,
        action: ResolveRemoteProjectCloneAction,
    ): Promise<ResolveRemoteProjectCloneResult>;

    /** Sets repository-scoped Git identity for an unchanged imported clone. */
    setRemoteProjectGitIdentity(
        jobId: string,
        identity: GitIdentity,
    ): Promise<SetRemoteProjectGitIdentityResult>;

    /** Initialises validated anonymous public submodules for an owned clone. */
    initialiseRemoteProjectSubmodules(
        jobId: string,
    ): Promise<InitialiseRemoteProjectSubmodulesResult>;

    /** Inspects an anonymous public Git repository URL. */
    inspectPublicGitSource(
        url: string,
    ): Promise<PublicGitSourceInspectionResult>;

    /** Lists repositories available through a connected hosting provider. */
    listConnectedRepositories(
        providerId: string,
        cursor?: string,
    ): Promise<ListConnectedRepositoriesResult>;

    /** Gets every stored project. */
    getProjectsDetails(): Promise<ProjectDetails[]>;
    isProjectEditorLinked(projectPath: string): Promise<boolean>;

    /** Refreshes safe GitHub links for the current stored projects. */
    refreshProjectGitHubLinks(): Promise<readonly ProjectGitHubLink[]>;

    /** Lists current GitHub owners eligible for Create Project publishing. */
    listCreateProjectPublicationTargets(
        providerId: string,
    ): Promise<ListCreateProjectPublicationTargetsResult>;

    /** Checks whether one owner route visibly contains the requested repository name. */
    checkCreateProjectRepositoryNameAvailability(
        publication: CreateProjectPublicationOptions,
    ): Promise<CheckCreateProjectRepositoryNameAvailabilityResult>;

    /** Inspects whether the final planned Create Project directory can be used. */
    inspectCreateProjectDestination(
        projectName: string,
        overwriteProjectPath?: string,
    ): Promise<CreateProjectDestinationInspection>;

    /** Inspects the final planned Create Project path for an enclosing repository. */
    inspectCreateProjectRepository(
        projectName: string,
        overwriteProjectPath?: string,
    ): Promise<GitRepositoryInspection>;

    /** Cancels the active source copy before final registration. */
    cancelCreateProjectCopy(jobId: string): Promise<boolean>;

    /** Creates and registers a project. */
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
    ): Promise<CreateProjectResult>;

    /** Retries one process-local publication attempt for its exact project. */
    retryCreateProjectPublication(
        attemptId: string,
        publication?: CreateProjectPublicationOptions,
        recoveryAction?: ProjectPublicationRecoveryAction,
    ): Promise<CreateProjectResult>;

    /** Discards one process-local publication attempt without changing either repository. */
    discardCreateProjectPublication(attemptId: string): Promise<void>;

    /** Removes a project from Launcher without deleting its directory. */
    removeProject(
        project: ProjectDetails,
        editorClosed?: boolean,
    ): Promise<ProjectDetails[]>;

    /** Renames a stored project and optionally its Godot project name. */
    renameProject(
        project: ProjectDetails,
        options: RenameProjectOptions,
    ): Promise<RenameProjectResult>;

    /** Reads the project name stored in project.godot. */
    getProjectGodotName(project: ProjectDetails): Promise<string | null>;

    /** Reads selected project files without registration.
     * @param paths - Up to 100 absolute project file paths.
     */
    inspectProjectImports(paths: string[]): Promise<ProjectImportInspection[]>;

    /** Adds an existing project to Launcher.
     * @param path - Selected project file path.
     * @param options - Launcher name, code editor and Godot editor choices.
     */
    addProject(
        path: string,
        options?: AddProjectOptions,
    ): Promise<AddProjectToListResult>;

    /** Changes the Godot editor assigned to a project. */
    setProjectEditor(
        project: ProjectDetails,
        selection: ProjectEditorSelection,
        expectedEditor?: ProjectEditorSelectionExpectation,
    ): Promise<ChangeProjectEditorResult>;

    /** Changes whether a project opens in windowed mode. */
    setProjectWindowed(
        project: ProjectDetails,
        openWindowed: boolean,
    ): Promise<ProjectDetails>;

    /** Changes whether a project launches with a visible console. */
    setProjectLaunchWithConsole(
        project: ProjectDetails,
        launchWithConsole: boolean,
    ): Promise<ProjectDetails>;

    /**
     * Saves the project's ordered Godot arguments.
     * @param path - Exact project path.
     * @param arguments_ - Argument rows in launch order.
     * @param skippedDefaults - Default options disabled for this project.
     */
    setProjectLaunchArguments(
        path: string,
        arguments_: ProjectLaunchArgument[],
        skippedDefaults?: string[],
    ): Promise<ProjectDetails>;
    setProjectLaunchEnvironment(
        path: string,
        variables: EditorLaunchVariable[],
        skippedDefaults: string[],
    ): Promise<ProjectDetails>;
    setProjectLspPreference(
        path: string,
        preference: ProjectLspPreference,
    ): Promise<ProjectDetails>;

    /** Clears New on the current project and returns its transient Undo identity.
     * @param project - Project whose New status should be cleared.
     */
    clearProjectNewStatus(
        project: ProjectDetails,
    ): Promise<ClearProjectNewStatusResult>;

    /** Restores only the New status cleared by the matching operation.
     * @param undoToken - Main-owned identity returned when New was cleared.
     */
    undoClearProjectNewStatus(undoToken: string): Promise<ProjectDetails>;

    /** Changes whether a project is pinned. */
    setProjectPinned(
        project: ProjectDetails,
        pinned: boolean,
    ): Promise<ProjectDetails[]>;

    /** Reorders the pinned projects. */
    reorderPinnedProjects(
        orderedProjectPaths: string[],
    ): Promise<ProjectDetails[]>;

    /** Changes the code editor assigned to a project. */
    setProjectCodeEditor(
        project: ProjectDetails,
        codeEditorId: CodeEditorId | null,
    ): Promise<SetProjectCodeEditorResult>;

    /** Resets Launcher-owned code editor configuration for a project. */
    resetProjectCodeEditorConfig(
        project: ProjectDetails,
    ): Promise<SetProjectCodeEditorResult>;

    /** Initializes or detects the Git repository for a project. */
    initializeProjectGit(
        project: ProjectDetails,
    ): Promise<InitializeProjectGitResult>;

    /** Gets effective Git identity values for a project. */
    getProjectGitIdentity(
        project: ProjectDetails,
    ): Promise<ProjectGitIdentityResult>;

    /** Saves repository-scoped Git identity for a project. */
    setProjectGitIdentity(
        project: ProjectDetails,
        identity: GitIdentity,
    ): Promise<ProjectGitIdentityResult>;

    /** Exports the Godot editor settings for a project. */
    exportProjectEditorSettings(project: ProjectDetails): Promise<void>;

    /** Imports Godot editor settings into a project. */
    importProjectEditorSettings(project: ProjectDetails): Promise<void>;

    /** Opens the registered project's associated code editor.
     * @param projectPath - Exact registered project folder.
     */
    openProjectCodeEditor(
        projectPath: string,
    ): Promise<OpenProjectCodeEditorResult>;

    /** Launches a project with its configured editor and post-launch action.
     * @param project - Project to edit in Godot.
     * @param options - Optional launch overrides.
     */
    launchProject(
        project: ProjectDetails,
        options?: LaunchProjectOptions,
    ): Promise<LaunchProjectResult>;

    /** Checks the registered project's configured main scene.
     * @param projectPath - Exact registered project directory.
     */
    inspectProjectRun(projectPath: string): Promise<ProjectRunReadiness>;

    /** Starts a separate runtime for the registered project.
     * @param projectPath - Exact registered project directory.
     */
    runProject(projectPath: string): Promise<RunProjectResult>;

    /** Revalidates one project. */
    checkProjectValid(project: ProjectDetails): Promise<ProjectDetails>;

    /** Revalidates and persists every project. */
    checkAllProjectsValid(): Promise<ProjectDetails[]>;
};
