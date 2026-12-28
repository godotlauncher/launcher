import type {
    AddProjectOptions,
    AddProjectToListResult,
    ChangeProjectEditorResult,
    CheckCreateProjectRepositoryNameAvailabilityResult,
    ClearProjectNewStatusResult,
    CodeEditorId,
    CodeEditorIntegrationSettings,
    CreateProjectGitOptions,
    CreateProjectParentRepositoryConsent,
    CreateProjectPublicationOptions,
    CreateProjectResult,
    CreateProjectSource,
    EditorLaunchVariable,
    GitIdentity,
    GitRepositoryInspection,
    InitializeProjectGitResult,
    InstalledRelease,
    LaunchProjectOptions,
    LaunchProjectResult,
    ListCreateProjectPublicationTargetsResult,
    OpenProjectCodeEditorResult,
    ProjectDetails,
    ProjectEditorSelection,
    ProjectEditorSelectionExpectation,
    ProjectGitIdentityResult,
    ProjectLaunchArgument,
    ProjectLspLaunchConflict,
    ProjectLspPreference,
    ProjectPublicationRecoveryAction,
    ReleaseSummary,
    RenameProjectOptions,
    RenameProjectResult,
    RendererType,
    SetProjectCodeEditorResult,
} from '@shared/contracts';
import { TriangleAlert } from 'lucide-react';
import {
    createContext,
    type FC,
    type PropsWithChildren,
    useContext,
    useEffect,
    useRef,
    useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { appRoutePaths } from '../app.routes';
import { renderSettingsError } from '../components/settings/settings-link.component';
import {
    appBridge,
    codeEditorIntegrationBridge,
    projectsBridge,
    subscribeAppEvent,
} from '../renderer.bridge.ts';
import { useAlerts } from './alerts.hook';
import { showProjectRunRecovery } from './project-run-recovery.util';
import type {
    ProjectSettingsDraft,
    ProjectSettingsSave,
} from './project-settings-save.types';
import { useRelease } from './release.hook';

export type ProjectEditorRepairRequest = {
    release: ReleaseSummary;
    mono: boolean;
    projects: ProjectDetails[];
};

interface ProjectsContext {
    settingsSaves: ReadonlyMap<string, ProjectSettingsSave>;
    startSettingsSave: (
        path: string,
        draft: ProjectSettingsDraft,
        save: () => Promise<ProjectDetails>,
    ) => void;
    clearSettingsSave: (path: string) => void;
    projects: ProjectDetails[];
    projectGitHubUrls: ReadonlyMap<string, string>;
    codeEditorSettings: CodeEditorIntegrationSettings[];
    loading: boolean;
    rescanCodeEditorIntegration: (
        integrationId: CodeEditorId,
    ) => Promise<CodeEditorIntegrationSettings>;
    addProject: (
        projectPath: string,
        options?: AddProjectOptions,
    ) => Promise<AddProjectToListResult>;
    setProjectEditor: (
        project: ProjectDetails,
        release: ProjectEditorSelection,
        expectedEditor?: ProjectEditorSelectionExpectation,
    ) => Promise<ChangeProjectEditorResult>;
    queueProjectEditorRepairs: (
        requests: ProjectEditorRepairRequest[],
    ) => Promise<void>;
    setProjectWindowed: (
        project: ProjectDetails,
        openWindowed: boolean,
    ) => Promise<ProjectDetails>;
    setProjectLaunchWithConsole: (
        project: ProjectDetails,
        launchWithConsole: boolean,
    ) => Promise<ProjectDetails>;
    setProjectLaunchEnvironment: (
        path: string,
        rows: EditorLaunchVariable[],
        skippedDefaults: string[],
    ) => Promise<ProjectDetails>;
    setProjectLspPreference: (
        path: string,
        preference: ProjectLspPreference,
    ) => Promise<ProjectDetails>;
    setProjectLaunchArguments: (
        path: string,
        arguments_: ProjectLaunchArgument[],
        skippedDefaults?: string[],
    ) => Promise<ProjectDetails>;
    setProjectPinned: (
        project: ProjectDetails,
        pinned: boolean,
    ) => Promise<ProjectDetails[]>;
    clearProjectNewStatus: (
        project: ProjectDetails,
    ) => Promise<ClearProjectNewStatusResult>;
    undoClearProjectNewStatus: (undoToken: string) => Promise<ProjectDetails>;
    reorderPinnedProjects: (
        orderedProjectPaths: string[],
    ) => Promise<ProjectDetails[]>;
    setProjectCodeEditor: (
        project: ProjectDetails,
        codeEditorId: CodeEditorId | null,
    ) => Promise<SetProjectCodeEditorResult>;
    resetProjectCodeEditorConfig: (
        project: ProjectDetails,
    ) => Promise<SetProjectCodeEditorResult>;
    initializeProjectGit: (
        project: ProjectDetails,
    ) => Promise<InitializeProjectGitResult>;
    getProjectGitIdentity: (
        project: ProjectDetails,
    ) => Promise<ProjectGitIdentityResult>;
    setProjectGitIdentity: (
        project: ProjectDetails,
        identity: GitIdentity,
    ) => Promise<ProjectGitIdentityResult>;
    exportProjectEditorSettings: (project: ProjectDetails) => Promise<void>;
    importProjectEditorSettings: (project: ProjectDetails) => Promise<void>;
    openProjectFolder: (project: ProjectDetails) => Promise<void>;
    openProjectEditorFolder: (project: ProjectDetails) => Promise<void>;
    renameProject: (
        project: ProjectDetails,
        options: RenameProjectOptions,
    ) => Promise<RenameProjectResult>;
    getProjectGodotName: (project: ProjectDetails) => Promise<string | null>;
    removeProject: (
        project: ProjectDetails,
        editorClosed?: boolean,
    ) => Promise<void>;
    openProjectCodeEditor: (project: ProjectDetails) => Promise<void>;
    launchProject: (
        project: ProjectDetails,
    ) => Promise<ProjectDetails | undefined>;
    refreshProjects: () => Promise<void>;
    checkProjectValid: (project: ProjectDetails) => Promise<ProjectDetails>;
    createProject: (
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
    ) => Promise<CreateProjectResult>;
    listCreateProjectPublicationTargets: () => Promise<ListCreateProjectPublicationTargetsResult>;
    checkCreateProjectRepositoryNameAvailability: (
        publication: CreateProjectPublicationOptions,
    ) => Promise<CheckCreateProjectRepositoryNameAvailabilityResult>;
    inspectCreateProjectRepository: (
        projectName: string,
        overwriteProjectPath?: string,
    ) => Promise<GitRepositoryInspection>;
    retryCreateProjectPublication: (
        attemptId: string,
        publication?: CreateProjectPublicationOptions,
        recoveryAction?: ProjectPublicationRecoveryAction,
    ) => Promise<CreateProjectResult>;
    discardCreateProjectPublication: (attemptId: string) => Promise<void>;
}

export const projectsContext = createContext<ProjectsContext>(
    {} as ProjectsContext,
);

export const useProjects = () => {
    const context = useContext(projectsContext);
    if (!context) {
        throw new Error('useProjects must be used within a ProjectsProvider');
    }
    return context;
};

type ProjectsProviderProps = PropsWithChildren;

export const ProjectsProvider: FC<ProjectsProviderProps> = ({ children }) => {
    const { t } = useTranslation(['projects', 'common']);
    const navigate = useNavigate();
    const { addAlert, addCustomConfirm, closeAlert } = useAlerts();

    const projectError = (message: string, projectPath: string) =>
        renderSettingsError(message, t, {
            projectPath,
            onNavigate: (open) => {
                closeAlert();
                open();
            },
        });
    const { installRelease } = useRelease();
    const [projects, setProjects] = useState<ProjectDetails[]>([]);
    const settingsSavesRef = useRef(new Map<string, ProjectSettingsSave>());
    const [settingsSaves, setSettingsSaves] = useState<
        ReadonlyMap<string, ProjectSettingsSave>
    >(settingsSavesRef.current);

    /**
     * Publishes a settings save state independently of any drawer session.
     * @param path - Project path identifying the save.
     * @param state - Latest save state, or undefined to clear it.
     */
    const publishSettingsSave = (path: string, state?: ProjectSettingsSave) => {
        const next = new Map(settingsSavesRef.current);
        if (state) next.set(path, state);
        else next.delete(path);
        settingsSavesRef.current = next;
        setSettingsSaves(next);
    };

    /**
     * Clears a settled settings submission after the drawer consumes it.
     * @param path - Project whose settled submission can be cleared.
     */
    const clearSettingsSave = (path: string) => {
        if (settingsSavesRef.current.get(path)?.status !== 'pending') {
            publishSettingsSave(path);
        }
    };

    /**
     * Runs one submitted settings save per project through navigation changes.
     * @param path - Project path used to prevent conflicting submissions.
     * @param draft - Submitted form values retained for recovery.
     * @param save - Operation returning the saved project after installation.
     */
    const startSettingsSave = (
        path: string,
        draft: ProjectSettingsDraft,
        save: () => Promise<ProjectDetails>,
    ) => {
        if (settingsSavesRef.current.get(path)?.status === 'pending') return;
        publishSettingsSave(path, { status: 'pending', draft });
        void (async () => {
            try {
                const project = await save();
                publishSettingsSave(path, {
                    status: 'complete',
                    draft,
                    project,
                });
            } catch (error) {
                const message =
                    error instanceof Error
                        ? error.message
                        : t('editProject.updateFailed');
                publishSettingsSave(path, {
                    status: 'failed',
                    draft,
                    error: message,
                });
                addAlert(
                    t('editProject.updateFailed'),
                    projectError(message, path),
                );
            }
        })();
    };

    const [projectGitHubUrls, setProjectGitHubUrls] = useState<
        ReadonlyMap<string, string>
    >(new Map());
    const githubLinksRequestRef = useRef(0);
    const [codeEditorSettings, setCodeEditorSettings] = useState<
        CodeEditorIntegrationSettings[]
    >([]);
    const [loading, setLoading] = useState<boolean>(true);

    /** Refreshes the process-local project-to-GitHub URL cache. */
    const refreshProjectGitHubLinks = async (): Promise<void> => {
        const requestId = ++githubLinksRequestRef.current;
        try {
            const links = await projectsBridge.refreshProjectGitHubLinks();
            if (githubLinksRequestRef.current === requestId) {
                setProjectGitHubUrls(
                    new Map(
                        links.map(({ projectPath, url }) => [projectPath, url]),
                    ),
                );
            }
        } catch {
            if (githubLinksRequestRef.current === requestId) {
                setProjectGitHubUrls(new Map());
            }
        }
    };

    /** Refreshes stored projects, editor integrations, and cached GitHub links. */
    const getProjects = async () => {
        setLoading(true);
        const [projects, integrations] = await Promise.all([
            projectsBridge.getProjectsDetails(),
            codeEditorIntegrationBridge
                .listIntegrationSettings()
                .catch(() => []),
        ]);
        setProjects(projects);
        setCodeEditorSettings(integrations);
        setLoading(false);
        void refreshProjectGitHubLinks();
    };

    const rescanCodeEditorIntegration = async (integrationId: CodeEditorId) => {
        const updated =
            await codeEditorIntegrationBridge.rescanIntegration(integrationId);
        setCodeEditorSettings((current) =>
            current.some(
                (settings) => settings.integration.id === integrationId,
            )
                ? current.map((settings) =>
                      settings.integration.id === integrationId
                          ? updated
                          : settings,
                  )
                : [...current, updated],
        );
        return updated;
    };

    /**
     * Creates a project and refreshes the project list after success.
     *
     * @param projectName - Display name for the new project.
     * @param release - Godot editor release assigned to the project.
     * @param renderer - Renderer selected for the project.
     * @param codeEditorId - Optional code editor integration to apply.
     * @param withGit - Whether to initialize Git when it is available.
     * @param overwriteProjectPath - Optional target project path.
     * @param gitOptions - Optional initial commit, identity, and Git LFS setup choice.
     * @param publication - Optional private GitHub repository publication request.
     * @param source - Optional existing project and captured copy choices.
     * @param parentRepositoryConsent - Exact parent repository accepted for this submission.
     * @returns The project creation result.
     */
    const createProject = async (
        projectName: string,
        release: InstalledRelease,
        renderer: RendererType[5],
        codeEditorId: CodeEditorId | null,
        withGit: boolean,
        overwriteProjectPath?: string,
        gitOptions?: CreateProjectGitOptions,
        publication?: CreateProjectPublicationOptions,
        parentRepositoryConsent?: CreateProjectParentRepositoryConsent,
        source?: CreateProjectSource,
    ) => {
        const result = await projectsBridge.createProject(
            projectName,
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

        if (result.projectDetails) {
            await refreshProjects();
        }

        return result;
    };

    /** Lists GitHub owners eligible for Create Project publishing. */
    const listCreateProjectPublicationTargets = () =>
        projectsBridge.listCreateProjectPublicationTargets('github');

    /** Checks a Create Project repository name through its selected owner route. */
    const checkCreateProjectRepositoryNameAvailability = (
        publication: CreateProjectPublicationOptions,
    ) =>
        projectsBridge.checkCreateProjectRepositoryNameAvailability(
            publication,
        );

    /**
     * Inspects the final planned Create Project path for an enclosing repository.
     *
     * @param projectName - Display name for the new project.
     * @param overwriteProjectPath - Optional path used to choose the project parent directory.
     * @returns The repository inspection for the final sanitised project path.
     */
    const inspectCreateProjectRepository = (
        projectName: string,
        overwriteProjectPath?: string,
    ) =>
        projectsBridge.inspectCreateProjectRepository(
            projectName,
            overwriteProjectPath,
        );

    /**
     * Retries a process-local Create Project publication attempt.
     *
     * @param attemptId - Opaque failed publication attempt ID.
     * @param publication - Optional edited selection before remote creation.
     * @param recoveryAction - Exact uncertain-recovery action shown by main.
     * @returns The latest project creation and publication result.
     */
    const retryCreateProjectPublication = async (
        attemptId: string,
        publication?: CreateProjectPublicationOptions,
        recoveryAction?: ProjectPublicationRecoveryAction,
    ) => {
        const result = await projectsBridge.retryCreateProjectPublication(
            attemptId,
            publication,
            recoveryAction,
        );
        if (result.publication?.status === 'published') {
            void refreshProjectGitHubLinks();
        }
        return result;
    };

    /**
     * Forgets a process-local publication attempt without changing repositories.
     *
     * @param attemptId - Opaque failed publication attempt ID.
     * @returns A promise that resolves after the attempt is forgotten.
     */
    const discardCreateProjectPublication = (attemptId: string) =>
        projectsBridge.discardCreateProjectPublication(attemptId);

    const addProject = async (
        projectPath: string,
        options?: AddProjectOptions,
    ) => {
        const addResult = await projectsBridge.addProject(projectPath, options);
        if (addResult.success && addResult.projects) {
            setProjects(addResult.projects);
        }
        return addResult;
    };

    /**
     * Saves an editor selection, optionally only while its repair target is current.
     * @param project - Project to update.
     * @param release - Installed editor or official catalogue selection.
     * @param expectedEditor - Selection that must still be current for repair.
     */
    const setProjectEditor = async (
        project: ProjectDetails,
        release: ProjectEditorSelection,
        expectedEditor?: ProjectEditorSelectionExpectation,
    ) => {
        const result = await projectsBridge.setProjectEditor(
            project,
            release,
            expectedEditor,
        );
        if (result.success && result.projects) {
            setProjects(result.projects);
        }

        return result;
    };

    /**
     * Installs one queued editor and repairs projects still using that selection.
     *
     * @param request - Editor release and projects to repair in the background.
     * @returns A promise that ends after installation and project repair.
     */
    const runProjectEditorRepair = async (
        request: ProjectEditorRepairRequest,
    ): Promise<void> => {
        const installResult = await installRelease(
            request.release,
            request.mono,
            'project',
        );
        if (installResult.cancelled) return;

        if (!installResult.success || !installResult.release) {
            addAlert(
                t('common:error'),
                installResult.error || t('messages.addProjectError'),
                <TriangleAlert className="stroke-error" />,
            );
            return;
        }

        let assignmentError: string | undefined;
        for (const project of request.projects) {
            try {
                const result = await setProjectEditor(
                    project,
                    installResult.release,
                    { version: request.release.version, mono: request.mono },
                );
                if (!result.success) {
                    assignmentError ??=
                        result.error ?? t('messages.addProjectError');
                }
            } catch (error) {
                assignmentError ??=
                    error instanceof Error ? error.message : String(error);
            }
        }

        if (assignmentError) {
            addAlert(
                t('common:error'),
                assignmentError,
                <TriangleAlert className="stroke-error" />,
            );
        }
    };

    /**
     * Runs editor repairs for independent project editor requests.
     *
     * @param requests - Editor installs and their associated projects.
     * @returns A promise that ends after all editor repairs finish.
     */
    const queueProjectEditorRepairs = async (
        requests: ProjectEditorRepairRequest[],
    ): Promise<void> => {
        await Promise.all(
            requests.map((request) => runProjectEditorRepair(request)),
        );
    };

    const updateProjectState = (updatedProject: ProjectDetails) => {
        setProjects((currentProjects) =>
            currentProjects.map((project) =>
                project.path === updatedProject.path ? updatedProject : project,
            ),
        );
    };

    const setProjectWindowed = async (
        project: ProjectDetails,
        openWindowed: boolean,
    ) => {
        const updatedProject = await projectsBridge.setProjectWindowed(
            project,
            openWindowed,
        );
        updateProjectState(updatedProject);
        return updatedProject;
    };

    /**
     * Saves a project's console launch preference.
     * @param project - Project to update.
     * @param launchWithConsole - Whether to show a console on launch.
     */
    const setProjectLaunchWithConsole = async (
        project: ProjectDetails,
        launchWithConsole: boolean,
    ) => {
        const updatedProject = await projectsBridge.setProjectLaunchWithConsole(
            project,
            launchWithConsole,
        );
        updateProjectState(updatedProject);
        return updatedProject;
    };

    /**
     * Saves the ordered arguments for a project.
     * @param path - Project to update.
     * @param arguments_ - Argument rows in launch order.
     * @param skippedDefaults - Default options disabled for this project.
     */
    const setProjectLaunchArguments = async (
        path: string,
        arguments_: ProjectLaunchArgument[],
        skippedDefaults?: string[],
    ) => {
        return projectsBridge.setProjectLaunchArguments(
            path,
            arguments_,
            skippedDefaults,
        );
    };

    /** Saves environment variables through the project bridge.
     * @param path - Exact project path.
     * @param rows - Project environment variables.
     * @param skippedDefaults - Names of defaults to skip.
     */
    const setProjectLaunchEnvironment = (
        path: string,
        rows: EditorLaunchVariable[],
        skippedDefaults: string[],
    ) =>
        projectsBridge.setProjectLaunchEnvironment(path, rows, skippedDefaults);

    /** Saves the project's language server choice.
     * @param path - Exact project path.
     * @param preference - Mode and optional fixed port.
     */
    const setProjectLspPreference = (
        path: string,
        preference: ProjectLspPreference,
    ) => projectsBridge.setProjectLspPreference(path, preference);

    const setProjectPinned = async (
        project: ProjectDetails,
        pinned: boolean,
    ) => {
        const updatedProjects = await projectsBridge.setProjectPinned(
            project,
            pinned,
        );
        setProjects(updatedProjects);
        return updatedProjects;
    };

    /** Clears one project's New flag using canonical persisted state.
     * @param project - Project whose New flag should be cleared.
     */
    const clearProjectNewStatus = async (project: ProjectDetails) => {
        const result = await projectsBridge.clearProjectNewStatus(project);
        // projects-updated is authoritative; an older IPC reply must not replace it.
        return result;
    };

    /** Restores only the New flag owned by the matching clear operation.
     * @param undoToken - Transient identity returned when New was cleared.
     */
    const undoClearProjectNewStatus = async (undoToken: string) => {
        const updated =
            await projectsBridge.undoClearProjectNewStatus(undoToken);
        // The operation publishes canonical state before returning its result.
        return updated;
    };

    const reorderPinnedProjects = async (orderedProjectPaths: string[]) => {
        const updatedProjects =
            await projectsBridge.reorderPinnedProjects(orderedProjectPaths);
        setProjects(updatedProjects);
        return updatedProjects;
    };

    const setProjectCodeEditor = async (
        project: ProjectDetails,
        codeEditorId: CodeEditorId | null,
    ) => {
        const updatedProject = await projectsBridge.setProjectCodeEditor(
            project,
            codeEditorId,
        );
        updateProjectState(updatedProject);
        return updatedProject;
    };

    const resetProjectCodeEditorConfig = async (project: ProjectDetails) => {
        const updatedProject =
            await projectsBridge.resetProjectCodeEditorConfig(project);
        updateProjectState(updatedProject);
        return updatedProject;
    };

    const initializeProjectGit = async (project: ProjectDetails) => {
        const result = await projectsBridge.initializeProjectGit(project);
        updateProjectState(result.project);
        return result;
    };

    const getProjectGitIdentity = (project: ProjectDetails) =>
        projectsBridge.getProjectGitIdentity(project);

    const setProjectGitIdentity = (
        project: ProjectDetails,
        identity: GitIdentity,
    ) => projectsBridge.setProjectGitIdentity(project, identity);

    const exportProjectEditorSettings = async (project: ProjectDetails) => {
        await projectsBridge.exportProjectEditorSettings(project);
    };

    const importProjectEditorSettings = async (project: ProjectDetails) => {
        await projectsBridge.importProjectEditorSettings(project);
    };

    const openProjectFolder = async (project: ProjectDetails) => {
        await appBridge.openShellFolder(project.path);
    };

    const openProjectEditorFolder = async (project: ProjectDetails) => {
        await appBridge.openShellFolder(project.editor_settings_path);
    };

    const renameProject = async (
        project: ProjectDetails,
        options: RenameProjectOptions,
    ) => {
        const result = await projectsBridge.renameProject(project, options);
        if (result.success && result.projects) {
            setProjects(result.projects);
        }
        return result;
    };

    const getProjectGodotName = async (project: ProjectDetails) => {
        return await projectsBridge.getProjectGodotName(project);
    };

    /** Removes the project after any required port cleanup confirmation.
     * @param project - Project shown to the user.
     * @param editorClosed - Whether the user confirmed closing Godot.
     */
    const removeProject = async (
        project: ProjectDetails,
        editorClosed?: boolean,
    ) => {
        const result = editorClosed
            ? await projectsBridge.removeProject(project, editorClosed)
            : await projectsBridge.removeProject(project);
        setProjects(result);
    };

    const showMissingCodeEditorWarning = (
        project: ProjectDetails,
        result: Extract<
            LaunchProjectResult,
            { reason: 'code_editor_unavailable' }
        >,
    ) => {
        const editor = result.integration.displayName;
        /**
         * Shows a retry error for the affected project.
         * @param error - Failure from the editor update or launch.
         * @returns Whether Settings actions replace the missing editor prompt.
         */
        const handleError = (error: unknown) => {
            const message = projectError(
                error instanceof Error
                    ? error.message
                    : t('messages.codeEditorLaunch.actionFailed'),
                project.path,
            );
            addAlert(t('common:error'), message);
            return typeof message !== 'string';
        };

        addCustomConfirm(
            t('messages.codeEditorLaunch.title', { editor }),
            <div className="flex flex-col gap-2">
                <p>{t('messages.codeEditorLaunch.message', { editor })}</p>
                {project.release.mono && (
                    <p>{t('messages.codeEditorLaunch.dotnet')}</p>
                )}
            </div>,
            [
                {
                    typeClass: 'btn-primary',
                    text: t('messages.codeEditorLaunch.launchAnyway'),
                    onClick: async () => {
                        try {
                            const options = {
                                allowMissingCodeEditor: true,
                            };
                            const launch = await projectsBridge.launchProject(
                                project,
                                options,
                            );
                            if (
                                !launch.launched &&
                                (launch.reason === 'lsp_port_busy' ||
                                    launch.reason === 'lsp_project_override' ||
                                    launch.reason === 'lsp_settings_change')
                            )
                                showLspLaunchConflict(launch, options);
                            return true;
                        } catch (error) {
                            return handleError(error);
                        }
                    },
                },
                {
                    typeClass: 'btn-neutral',
                    text: t('messages.codeEditorLaunch.disableAndLaunch'),
                    onClick: async () => {
                        try {
                            const updatedProject = await setProjectCodeEditor(
                                project,
                                null,
                            );
                            const launch =
                                await projectsBridge.launchProject(
                                    updatedProject,
                                );
                            if (
                                !launch.launched &&
                                (launch.reason === 'lsp_port_busy' ||
                                    launch.reason === 'lsp_project_override' ||
                                    launch.reason === 'lsp_settings_change')
                            )
                                showLspLaunchConflict(launch);
                            return true;
                        } catch (error) {
                            return handleError(error);
                        }
                    },
                },
                {
                    typeClass: 'btn-ghost',
                    text: t('messages.codeEditorLaunch.openSettings'),
                    onClick: () => {
                        navigate(appRoutePaths.settingsTab('codeEditors'));
                        return true;
                    },
                },
                {
                    isCancel: true,
                    typeClass: 'btn-ghost',
                    text: t('common:buttons.cancel'),
                },
            ],
            <TriangleAlert className="stroke-warning" />,
        );
    };

    /**
     * Shows an actionable folder-opening error from either launch entry point.
     * @param result - Failed code editor dispatch.
     */
    const showCodeEditorOpenFailure = (
        result: Extract<OpenProjectCodeEditorResult, { success: false }>,
    ) => {
        addCustomConfirm(
            t('messages.codeEditorOpen.title'),
            t(`messages.codeEditorOpen.${result.reason}`, {
                editor: result.editor,
            }),
            [
                {
                    typeClass: 'btn-primary',
                    text: t('messages.codeEditorLaunch.openSettings'),
                    onClick: () => {
                        navigate(appRoutePaths.settingsTab('codeEditors'));
                        return true;
                    },
                },
                {
                    isCancel: true,
                    typeClass: 'btn-ghost',
                    text: t('common:buttons.ok'),
                },
            ],
            <TriangleAlert className="stroke-warning" />,
        );
    };

    /**
     * Opens the selected project's external editor independently of Godot.
     * @param project - Registered project whose folder should open.
     */
    const openProjectCodeEditor = async (project: ProjectDetails) => {
        try {
            const result = await projectsBridge.openProjectCodeEditor(
                project.path,
            );
            if (!result.success) showCodeEditorOpenFailure(result);
        } catch (error) {
            addAlert(
                t('common:error'),
                error instanceof Error ? error.message : t('common:error'),
            );
        }
    };

    /**
     * Launches Godot and presents optional code editor dispatch feedback.
     * @param project - Project to edit.
     * @param options - Overrides from the initial launch attempt.
     */
    const launchProject = async (
        project: ProjectDetails,
        options?: LaunchProjectOptions,
    ) => {
        try {
            const result = options
                ? await projectsBridge.launchProject(project, options)
                : await projectsBridge.launchProject(project);
            if (result.launched && result.codeEditorWarning)
                showCodeEditorOpenFailure(result.codeEditorWarning);
            if (!result.launched) {
                if (result.reason === 'code_editor_unavailable') {
                    showMissingCodeEditorWarning(project, result);
                    return project;
                }
                if (
                    result.reason === 'lsp_port_busy' ||
                    result.reason === 'lsp_project_override' ||
                    result.reason === 'lsp_settings_change' ||
                    result.reason === 'lsp_default_sync_conflict'
                )
                    showLspLaunchConflict(result, options);
                return result.project;
            }
        } catch (error) {
            addAlert(
                t('common:error'),
                projectError(
                    error instanceof Error ? error.message : t('common:error'),
                    project.path,
                ),
            );
        }

        return project;
    };

    /** Presents the same launch conflict for the Projects view and system tray.
     * @param result - Port conflict that prevented launch.
     * @param options - Overrides from the initial launch attempt.
     */
    const showLspLaunchConflict = (
        result: ProjectLspLaunchConflict,
        options?: LaunchProjectOptions,
    ) => {
        /** Opens the Code Editor tab for the affected project. */
        const openPortSettings = () => {
            navigate(appRoutePaths.projects, {
                state: {
                    projectSettingsPath: result.project.path,
                    projectSettingsTab: 'codeEditor',
                },
            });
            return true;
        };
        const cancel = {
            isCancel: true,
            typeClass: 'btn-ghost',
            text: t('common:buttons.cancel'),
        };
        const projectContext = t('messages.lspLaunch.projectContext', {
            project: result.project.name,
        });
        const settingsButton = {
            typeClass: 'btn-neutral',
            text: t('messages.lspLaunch.openProjectSettings'),
            onClick: openPortSettings,
        };
        if (result.reason === 'lsp_default_sync_conflict') {
            addCustomConfirm(
                t('messages.lspLaunch.defaultSyncTitle'),
                `${projectContext} ${t('messages.lspLaunch.defaultSyncConflict')}`,
                [
                    {
                        typeClass: 'btn-primary',
                        text: t('messages.lspLaunch.launchGodotOnly'),
                        onClick: () => {
                            void launchProject(result.project, {
                                ...options,
                                allowMissingCodeEditor: true,
                            });
                            return true;
                        },
                    },
                    settingsButton,
                    cancel,
                ],
                undefined,
                'warning',
            );
            return;
        }
        if (result.reason === 'lsp_project_override') {
            addCustomConfirm(
                t('messages.lspLaunch.projectOverrideTitle'),
                `${projectContext} ${t('messages.lspLaunch.projectOverrideMessage')}`,
                [
                    {
                        typeClass: 'btn-primary',
                        text: t('messages.lspLaunch.useDefaultAndLaunch'),
                        onClick: () => {
                            void setProjectLspPreference(result.project.path, {
                                mode: 'default',
                            })
                                .then((updated) =>
                                    launchProject(updated, options),
                                )
                                .catch((error: unknown) => {
                                    addAlert(
                                        t('common:error'),
                                        error instanceof Error
                                            ? error.message
                                            : t('common:error'),
                                    );
                                });
                            return true;
                        },
                    },
                    settingsButton,
                    cancel,
                ],
                undefined,
                'warning',
            );
            return;
        }
        if (result.reason === 'lsp_settings_change') {
            addCustomConfirm(
                t('messages.lspLaunch.closeGodotTitle'),
                `${projectContext} ${t('messages.lspLaunch.closeBeforePortChange')}`,
                [
                    {
                        typeClass: 'btn-primary',
                        text: t('messages.lspLaunch.continueLaunch'),
                        onClick: () => {
                            void launchProject(result.project, {
                                ...options,
                                confirmedPortChange: result.confirmationKey,
                            });
                            return true;
                        },
                    },
                    cancel,
                ],
                undefined,
                'warning',
            );
            return;
        }
        const busyPortKey = result.busyPortKey;
        if (busyPortKey) {
            addCustomConfirm(
                t('messages.lspLaunch.debugPortBusy', {
                    service: t(
                        `editProject.codeEditor.lsp.${result.role ?? 'port'}`,
                    ),
                    port: result.port,
                }),
                `${projectContext} ${t(
                    result.role
                        ? 'messages.lspLaunch.busyDebugger'
                        : 'messages.lspLaunch.busyLanguageServer',
                )}`,
                [
                    { ...settingsButton, typeClass: 'btn-primary' },
                    {
                        typeClass: 'btn-neutral',
                        text: t('messages.codeEditorLaunch.launchAnyway'),
                        onClick: () => {
                            void launchProject(result.project, {
                                ...options,
                                acceptedBusyPorts: [
                                    ...(options?.acceptedBusyPorts ?? []),
                                    busyPortKey,
                                ],
                            });
                            return true;
                        },
                    },
                    cancel,
                ],
                undefined,
                'warning',
            );
            return;
        }
        addCustomConfirm(
            result.role
                ? t('messages.lspLaunch.debugPortBusy', {
                      service: t(`editProject.codeEditor.lsp.${result.role}`),
                      port: result.port,
                  })
                : t('messages.lspLaunch.title', { port: result.port }),
            `${projectContext} ${t(
                result.canReassign
                    ? 'messages.lspLaunch.automaticPortBusy'
                    : result.previous
                      ? 'messages.lspLaunch.previousPort'
                      : 'messages.lspLaunch.message',
            )}`,
            [
                {
                    typeClass: 'btn-primary',
                    text: t('common:buttons.retry'),
                    onClick: async () => {
                        await launchProject(result.project, options);
                        return true;
                    },
                },
                ...(result.canReassign
                    ? [
                          {
                              typeClass: 'btn-neutral',
                              text: t('messages.lspLaunch.useNewPort'),
                              onClick: () => {
                                  const role =
                                      result.role === 'debugAdapter'
                                          ? 'debugAdapter'
                                          : 'lsp';
                                  void launchProject(result.project, {
                                      ...options,
                                      reassignAutomaticPorts: {
                                          ...options?.reassignAutomaticPorts,
                                          [role]: result.port,
                                      },
                                  });
                                  return true;
                              },
                          },
                      ]
                    : !result.previous
                      ? [settingsButton]
                      : []),
                cancel,
            ],
            <TriangleAlert className="stroke-warning" />,
        );
    };

    const refreshProjects = async () => {
        await getProjects();
    };

    const runFailureHandler = useRef<
        (
            project: ProjectDetails,
            diagnostic?: string,
            diagnosticWarning?: boolean,
        ) => void
    >(() => {});
    runFailureHandler.current = (
        project,
        diagnostic,
        diagnosticWarning = false,
    ) => {
        showProjectRunRecovery({
            project,
            reason: 'launch_failed',
            afterStartup: true,
            diagnosticWarning,
            diagnostic,
            t,
            addCustomConfirm,
            onEditProject: async (selected) => {
                const result = await launchProject(selected);
                if (result && !result.valid)
                    addAlert(t('common:error'), t('messages.invalidProject'));
            },
        });
    };
    useEffect(() => {
        const unsubscribeFailure = subscribeAppEvent(
            'project-run-failed',
            ({ project, diagnostic }) => {
                runFailureHandler.current(project, diagnostic);
            },
        );
        const unsubscribeDiagnostic = subscribeAppEvent(
            'project-run-diagnostic',
            ({ project, diagnostic }) => {
                runFailureHandler.current(project, diagnostic, true);
            },
        );
        return () => {
            unsubscribeFailure();
            unsubscribeDiagnostic();
        };
    }, []);

    const checkProjectValid = (project: ProjectDetails) => {
        const result = projectsBridge.checkProjectValid(project);
        return result;
    };

    // biome-ignore lint/correctness/useExhaustiveDependencies: getProjects would refresh infinitely
    useEffect(() => {
        const off = subscribeAppEvent('projects-updated', (updatedProjects) => {
            setProjects(updatedProjects);
            void refreshProjectGitHubLinks();
        });
        const offCodeEditorIntegrations = subscribeAppEvent(
            'code-editor-integrations-updated',
            setCodeEditorSettings,
        );
        const offLaunchWarning = subscribeAppEvent(
            'project-launch-code-editor-warning',
            ({ project, result }) =>
                showMissingCodeEditorWarning(project, result),
        );
        const offEditorOpenFailure = subscribeAppEvent(
            'project-code-editor-open-failed',
            showCodeEditorOpenFailure,
        );
        const offLspConflict = subscribeAppEvent(
            'project-lsp-launch-conflict',
            showLspLaunchConflict,
        );
        // Initial data fetching on mount
        getProjects();

        return () => {
            off();
            offCodeEditorIntegrations();
            offLaunchWarning();
            offEditorOpenFailure();
            offLspConflict();
        };
    }, []);

    return (
        <projectsContext.Provider
            value={{
                projects,
                settingsSaves,
                startSettingsSave,
                clearSettingsSave,
                projectGitHubUrls,
                codeEditorSettings,
                loading,
                rescanCodeEditorIntegration,
                addProject,
                setProjectEditor,
                queueProjectEditorRepairs,
                setProjectWindowed,
                setProjectLaunchWithConsole,
                setProjectLaunchArguments,
                setProjectLaunchEnvironment,
                setProjectLspPreference,
                setProjectPinned,
                reorderPinnedProjects,
                clearProjectNewStatus,
                undoClearProjectNewStatus,
                setProjectCodeEditor,
                resetProjectCodeEditorConfig,
                initializeProjectGit,
                getProjectGitIdentity,
                setProjectGitIdentity,
                exportProjectEditorSettings,
                importProjectEditorSettings,
                openProjectFolder,
                openProjectEditorFolder,
                renameProject,
                getProjectGodotName,
                removeProject,
                launchProject,
                openProjectCodeEditor,
                refreshProjects,
                checkProjectValid,
                createProject,
                listCreateProjectPublicationTargets,
                checkCreateProjectRepositoryNameAvailability,
                inspectCreateProjectRepository,
                retryCreateProjectPublication,
                discardCreateProjectPublication,
            }}
        >
            {children}
        </projectsContext.Provider>
    );
};
