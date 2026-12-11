import type {
    CodeEditorId,
    CodeEditorIntegrationSettings,
    InstalledRelease,
    ProjectDetails,
    ProjectLaunchArgument,
    ProjectLaunchEnvironment,
    ProjectLspPreference,
} from '@shared/contracts';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
    editorEnvironmentKey,
    hasInvalidEditorEnvironment,
    isEditorEnvironmentName,
} from '#launch/editor-launch-environment.util';
import {
    projectLaunchArgumentError,
    readProjectLaunchArguments,
    readSkippedLaunchArguments,
} from '#launch/project-launch-arguments.util';
import {
    getCustomProjectPorts,
    getProjectPortIssues,
} from '#launch/project-lsp-port.util';
import { useCodeEditorIntegrations } from '../../../../hooks/code-editor-integrations.hook';
import type { ProjectSettingsSave } from '../../../../hooks/project-settings-save.types';
import { useRelease } from '../../../../hooks/release.hook';
import type { Translate } from '../../../../i18n/translation.types';
import { sortReleases } from '../../../../release-sorting.util';
import { projectsBridge } from '../../../../renderer.bridge';
import {
    type CreateProjectEditorSelection,
    getCreateProjectReleaseKey,
} from '../../create-project/create-project.model';
import {
    createEditorEnvironmentRows,
    type EditorEnvironmentDraft,
} from '../components/editor-launch-environment.component';
import {
    canRenameGodotProject,
    hasProjectCodeEditorChanges,
    hasProjectRenameChanges,
    validateProjectRenameName,
} from '../project-settings.model';

export type ProjectLaunchArgumentRow = ProjectLaunchArgument & { id: string };

/**
 * Creates stable editor identities for a set of saved argument rows.
 * @param arguments_ - Saved arguments for the selected project.
 */
export function createLaunchArgumentRows(
    arguments_: unknown = [],
): ProjectLaunchArgumentRow[] {
    return readProjectLaunchArguments(arguments_).map((argument) => ({
        ...argument,
        id: crypto.randomUUID(),
    }));
}

type ProjectSettingsFormOptions = {
    project: ProjectDetails | null;
    platform: string;
    open: boolean;
    installedReleases: InstalledRelease[];
    getProjectGodotName: (project: ProjectDetails) => Promise<string | null>;
    settingsSave: ProjectSettingsSave | undefined;
    clearSettingsSave: (path: string) => void;
    t: Translate;
};

/**
 * Owns staged Settings values and session-safe project initialisation.
 *
 * @param options - The project session, persisted draft and external lookups.
 * @returns Form values, derived state and domain actions for the drawer coordinator.
 */
export function useProjectSettingsForm({
    project,
    platform,
    open,
    installedReleases,
    getProjectGodotName,
    settingsSave,
    clearSettingsSave,
    t,
}: ProjectSettingsFormOptions) {
    const { listIntegrationSettings } = useCodeEditorIntegrations();
    const {
        availableReleases,
        availablePrereleases,
        releaseInstallProgress,
        loading: releasesLoading,
        hasError: catalogueError,
        refreshAvailableReleases,
        cancelInstall,
    } = useRelease();
    const [initialName, setInitialName] = useState('');
    const [name, setName] = useState('');
    const [initialReleaseKey, setInitialReleaseKey] = useState('');
    const [releaseSelection, setReleaseSelection] =
        useState<CreateProjectEditorSelection | null>(null);
    const [initialWindowed, setInitialWindowed] = useState(false);
    const [windowed, setWindowed] = useState(false);
    const [initialLaunchWithConsole, setInitialLaunchWithConsole] =
        useState(false);
    const [launchWithConsole, setLaunchWithConsole] = useState(false);
    const [initialLaunchArguments, setInitialLaunchArguments] =
        useState<unknown>([]);
    const [launchArgumentRows, setLaunchArgumentRows] = useState<
        ProjectLaunchArgumentRow[]
    >([]);
    const [initialSkippedDefaults, setInitialSkippedDefaults] =
        useState<unknown>([]);
    const [skippedDefaults, setSkippedDefaults] = useState<string[]>([]);
    const [savedEnvironment, setSavedEnvironment] =
        useState<ProjectLaunchEnvironment>();
    const [environmentDraft, setEnvironmentDraft] =
        useState<EditorEnvironmentDraft>();
    const [godotProjectName, setGodotProjectName] = useState<string | null>(
        null,
    );
    const [loadingGodotName, setLoadingGodotName] = useState(false);
    const [renameGodotProject, setRenameGodotProject] = useState(false);
    const [nameError, setNameError] = useState<string>();
    const [godotError, setGodotError] = useState<string>();
    const [formError, setFormError] = useState<string>();
    const [initialCodeEditorId, setInitialCodeEditorId] =
        useState<CodeEditorId | null>(null);
    const [codeEditorId, setCodeEditorId] = useState<CodeEditorId | null>(null);
    const [codeEditorTouched, setCodeEditorTouched] = useState(false);
    const [initialLsp, setInitialLsp] = useState<ProjectLspPreference>();
    const [lspMode, setLspMode] =
        useState<ProjectLspPreference['mode']>('default');
    const [portInputs, setPortInputs] = useState({
        lsp: '6005',
        debugAdapter: '6006',
        remoteDebugger: '6007',
    });
    const [portTouched, setPortTouched] = useState<
        Partial<Record<keyof typeof portInputs, boolean>>
    >({});
    const [codeEditorSettings, setCodeEditorSettings] = useState<
        CodeEditorIntegrationSettings[]
    >([]);
    const [loadingCodeEditors, setLoadingCodeEditors] = useState(false);
    const [codeEditorLoadFailed, setCodeEditorLoadFailed] = useState(false);
    const [linkedEditor, setLinkedEditor] = useState<{
        launchPath: string;
        linked: boolean;
    }>();
    const activeProjectPathRef = useRef<string | null>(null);
    const sessionRef = useRef(0);
    const restoredSaveRef = useRef<ProjectSettingsSave | undefined>(undefined);

    useEffect(
        () => () => {
            sessionRef.current += 1;
        },
        [],
    );
    useEffect(() => {
        if (!open || !project) {
            activeProjectPathRef.current = null;
            sessionRef.current += 1;
            return;
        }
        if (activeProjectPathRef.current === project.path) return;

        activeProjectPathRef.current = project.path;
        sessionRef.current += 1;
        const session = sessionRef.current;
        const releaseKey = getCreateProjectReleaseKey(project.release);
        const currentCodeEditorId = project.codeEditorId ?? null;
        setInitialName(project.name);
        setName(project.name);
        setInitialReleaseKey(releaseKey);
        setReleaseSelection({
            source: 'installed',
            key: releaseKey,
            release: project.release,
        });
        setInitialWindowed(Boolean(project.open_windowed));
        setWindowed(Boolean(project.open_windowed));
        setInitialLaunchWithConsole(Boolean(project.launch_with_console));
        setLaunchWithConsole(Boolean(project.launch_with_console));
        const launchArguments = project.launch?.arguments;
        setInitialLaunchArguments(
            launchArguments === undefined ? [] : launchArguments,
        );
        setLaunchArgumentRows(createLaunchArgumentRows(launchArguments));
        const { skippedDefaultArguments: skipped = [] } = project.launch ?? {};
        setInitialSkippedDefaults(skipped);
        setSkippedDefaults(readSkippedLaunchArguments(skipped));
        setSavedEnvironment(project.launch?.environment);
        setEnvironmentDraft(undefined);
        setGodotProjectName(null);
        setRenameGodotProject(false);
        setNameError(undefined);
        setGodotError(undefined);
        setFormError(undefined);
        setInitialCodeEditorId(currentCodeEditorId);
        setCodeEditorId(currentCodeEditorId);
        setCodeEditorTouched(false);
        setInitialLsp(project.codeEditorLsp);
        setLspMode(project.codeEditorLsp?.mode ?? 'default');
        const ports = getCustomProjectPorts(
            project.codeEditorLsp?.mode === 'manual'
                ? project.codeEditorLsp
                : { mode: 'manual', port: 6005 },
        );
        setPortInputs({
            lsp: String(ports.lsp),
            debugAdapter: String(ports.debugAdapter),
            remoteDebugger: String(ports.remoteDebugger),
        });
        setPortTouched({});
        setCodeEditorSettings([]);
        setCodeEditorLoadFailed(false);
        setLoadingGodotName(true);
        setLoadingCodeEditors(true);

        getProjectGodotName(project)
            .then((value) => {
                if (session === sessionRef.current) setGodotProjectName(value);
            })
            .catch(() => {
                if (session === sessionRef.current) setGodotProjectName(null);
            })
            .finally(() => {
                if (session === sessionRef.current) setLoadingGodotName(false);
            });
        listIntegrationSettings()
            .then((settings) => {
                if (session === sessionRef.current)
                    setCodeEditorSettings(settings);
            })
            .catch(() => {
                if (session === sessionRef.current)
                    setCodeEditorLoadFailed(true);
            })
            .finally(() => {
                if (session === sessionRef.current)
                    setLoadingCodeEditors(false);
            });
    }, [getProjectGodotName, listIntegrationSettings, open, project]);

    const projectPath = project?.path;
    const launchPath =
        platform === 'linux' && project?.valid
            ? project.launch_path
            : undefined;
    useEffect(() => {
        if (!open || !projectPath || !launchPath) return;
        let cancelled = false;
        void projectsBridge
            .isProjectEditorLinked(projectPath)
            .catch(() => false)
            .then((linked) => {
                if (!cancelled) setLinkedEditor({ launchPath, linked });
            });
        return () => {
            cancelled = true;
        };
    }, [launchPath, open, projectPath]);
    const checkingPortSupport = Boolean(
        launchPath && linkedEditor?.launchPath !== launchPath,
    );
    const linkedEditorUnsupported =
        linkedEditor?.launchPath === launchPath &&
        linkedEditor?.linked === true;

    useEffect(() => {
        if (
            !open ||
            initialLsp?.mode !== 'automatic' ||
            project?.codeEditorLsp?.mode !== 'default'
        )
            return;
        setInitialLsp(project.codeEditorLsp);
        setLspMode((draft) => (draft === 'automatic' ? 'default' : draft));
    }, [initialLsp?.mode, open, project?.codeEditorLsp]);

    useEffect(() => {
        if (!open || !project) {
            restoredSaveRef.current = undefined;
            return;
        }
        if (
            !settingsSave ||
            restoredSaveRef.current === settingsSave ||
            loadingCodeEditors ||
            loadingGodotName
        )
            return;
        restoredSaveRef.current = settingsSave;
        if (settingsSave.status === 'complete' && settingsSave.project) {
            const saved = settingsSave.project;
            const releaseKey = getCreateProjectReleaseKey(saved.release);
            setName(saved.name);
            setInitialName(saved.name);
            setReleaseSelection({
                source: 'installed',
                key: releaseKey,
                release: saved.release,
            });
            setInitialReleaseKey(releaseKey);
            setWindowed(Boolean(saved.open_windowed));
            setInitialWindowed(Boolean(saved.open_windowed));
            setLaunchWithConsole(Boolean(saved.launch_with_console));
            setInitialLaunchWithConsole(Boolean(saved.launch_with_console));
            const launchArguments = saved.launch?.arguments;
            setInitialLaunchArguments(
                launchArguments === undefined ? [] : launchArguments,
            );
            setLaunchArgumentRows(createLaunchArgumentRows(launchArguments));
            const { skippedDefaultArguments: skipped = [] } =
                saved.launch ?? {};
            setInitialSkippedDefaults(skipped);
            setSkippedDefaults(readSkippedLaunchArguments(skipped));
            setSavedEnvironment(saved.launch?.environment);
            setEnvironmentDraft(undefined);
            setCodeEditorId(saved.codeEditorId ?? null);
            setInitialCodeEditorId(saved.codeEditorId ?? null);
            setCodeEditorTouched(false);
            setRenameGodotProject(false);
            if (settingsSave.draft.renameGodotProject)
                setGodotProjectName(saved.name);
            setFormError(undefined);
            clearSettingsSave(project.path);
            return;
        }
        const draft = settingsSave.draft;
        setName(draft.name);
        setReleaseSelection(draft.releaseSelection);
        setWindowed(draft.windowed);
        setLaunchWithConsole(draft.launchWithConsole);
        setCodeEditorId(draft.codeEditorId);
        setCodeEditorTouched(draft.codeEditorTouched);
        setRenameGodotProject(draft.renameGodotProject);
        setFormError(settingsSave.error);
    }, [
        clearSettingsSave,
        loadingCodeEditors,
        loadingGodotName,
        open,
        project,
        settingsSave,
    ]);

    const selectableReleases = useMemo(() => {
        if (!project) return [];
        const major = Math.trunc(project.release.version_number);
        return installedReleases
            .filter(
                (release) =>
                    release.valid !== false &&
                    Boolean(release.editor_path) &&
                    Math.trunc(release.version_number) >= major,
            )
            .sort(sortReleases);
    }, [installedReleases, project]);
    const compatibleCatalogueReleases = useMemo(
        () =>
            project
                ? availableReleases.filter(
                      (release) =>
                          Math.trunc(release.version_number) >=
                          Math.trunc(project.release.version_number),
                  )
                : [],
        [availableReleases, project],
    );
    const compatibleCataloguePrereleases = useMemo(
        () =>
            project
                ? availablePrereleases.filter(
                      (release) =>
                          Math.trunc(release.version_number) >=
                          Math.trunc(project.release.version_number),
                  )
                : [],
        [availablePrereleases, project],
    );
    const hasRenameChanges = Boolean(
        project &&
            hasProjectRenameChanges(
                initialName,
                godotProjectName,
                name,
                renameGodotProject,
            ),
    );
    const hasCodeEditorChanges = Boolean(
        project &&
            hasProjectCodeEditorChanges(
                initialCodeEditorId,
                codeEditorId,
                codeEditorTouched,
            ),
    );
    const hasReleaseChanges = Boolean(
        project &&
            releaseSelection &&
            (initialReleaseKey !==
                getCreateProjectReleaseKey({
                    version: releaseSelection.release.version,
                    mono:
                        releaseSelection.source === 'installed'
                            ? releaseSelection.release.mono
                            : releaseSelection.mono,
                }) ||
                (releaseSelection.source === 'catalogue' &&
                    (project.release.valid === false ||
                        !project.release.editor_path))),
    );
    const hasWindowedChanges = Boolean(project && initialWindowed !== windowed);
    const hasLaunchWithConsoleChanges = Boolean(
        project && initialLaunchWithConsole !== launchWithConsole,
    );

    const launchArguments = launchArgumentRows.map(
        ({ option, value, enabled }) => ({
            option,
            value,
            enabled,
        }),
    );
    const savedEnvironmentDraft = useMemo<EditorEnvironmentDraft>(
        () => ({
            rows: createEditorEnvironmentRows(savedEnvironment?.variables),
            skippedDefaults: Array.isArray(savedEnvironment?.skippedDefaults)
                ? [
                      ...new Set(
                          savedEnvironment.skippedDefaults
                              .filter((name) =>
                                  isEditorEnvironmentName(name, platform),
                              )
                              .map((name) =>
                                  editorEnvironmentKey(name, platform),
                              ),
                      ),
                  ]
                : [],
        }),
        [savedEnvironment, platform],
    );
    const environment = environmentDraft ?? savedEnvironmentDraft;
    const environmentVariables = environment.rows.map(
        ({ name, value, enabled }) => ({
            name,
            value,
            ...(enabled === false ? { enabled } : {}),
        }),
    );
    const environmentInvalid = hasInvalidEditorEnvironment(
        environmentVariables,
        platform,
    );
    const { variables: savedEnvironmentVariables = [] } =
        savedEnvironment ?? {};
    const environmentChanged =
        JSON.stringify(environmentVariables) !==
            JSON.stringify(savedEnvironmentVariables) ||
        environment.skippedDefaults.length !==
            savedEnvironmentDraft.skippedDefaults.length ||
        environment.skippedDefaults.some(
            (name) => !savedEnvironmentDraft.skippedDefaults.includes(name),
        ) ||
        (savedEnvironment !== undefined &&
            JSON.stringify(savedEnvironmentDraft.skippedDefaults) !==
                JSON.stringify(savedEnvironment?.skippedDefaults));

    /** Accepts the environment returned by the project update.
     * @param saved - Updated project from the bridge.
     */
    function acceptEnvironment(saved: ProjectDetails) {
        setSavedEnvironment(saved.launch?.environment);
        setEnvironmentDraft(undefined);
    }

    const launchArgumentsInvalid = launchArguments.some(
        projectLaunchArgumentError,
    );
    const savedSkippedDefaults = readSkippedLaunchArguments(
        initialSkippedDefaults,
    );
    const hasLaunchArgumentChanges =
        JSON.stringify(launchArguments) !==
            JSON.stringify(initialLaunchArguments) ||
        JSON.stringify(savedSkippedDefaults) !==
            JSON.stringify(initialSkippedDefaults) ||
        skippedDefaults.length !== savedSkippedDefaults.length ||
        skippedDefaults.some((name) => !savedSkippedDefaults.includes(name));

    /** @param rows - The staged launch argument rows. */
    const changeLaunchArgumentRows = (rows: ProjectLaunchArgumentRow[]) => {
        setLaunchArgumentRows(rows);
        setFormError(undefined);
    };

    /** @param saved - The project returned by the successful argument update. */
    const acceptLaunchArguments = (saved: ProjectDetails) => {
        const arguments_ = saved.launch?.arguments ?? [];
        setInitialLaunchArguments(arguments_);
        setLaunchArgumentRows(createLaunchArgumentRows(arguments_));
        const { skippedDefaultArguments: skipped = [] } = saved.launch ?? {};
        setInitialSkippedDefaults(skipped);
        setSkippedDefaults(readSkippedLaunchArguments(skipped));
    };

    /** @param value - The edited Launcher project name. */
    const changeName = (value: string) => {
        setName(value);
        setNameError(undefined);
        setFormError(undefined);
        setGodotError(undefined);
        if (!canRenameGodotProject(value, godotProjectName))
            setRenameGodotProject(false);
    };
    /** @returns Whether the staged name is valid. */
    const validateName = () => {
        const error = validateProjectRenameName(name);
        const message = error
            ? t(`editProject.validation.${error}`)
            : undefined;
        setNameError(message);
        return !message;
    };
    /** @param value - Whether to rename project.godot with the Launcher name. */
    const changeRenameGodotProject = (value: boolean) => {
        setRenameGodotProject(value);
        setGodotError(undefined);
        setFormError(undefined);
    };
    /** @param value - The staged editor picker selection. */
    const changeReleaseSelection = (
        value: CreateProjectEditorSelection | null,
    ) => {
        setReleaseSelection(value);
        setFormError(undefined);
    };
    /** @param value - The staged code editor id. */
    const changeCodeEditor = (value: CodeEditorId | null) => {
        setCodeEditorId(value);
        setCodeEditorTouched(true);
        setFormError(undefined);
    };
    /** @param value - Whether launches should use a windowed game window. */
    const changeWindowed = (value: boolean) => {
        setWindowed(value);
        setFormError(undefined);
    };
    /** @param value - Whether launches should show a console. */
    const changeLaunchWithConsole = (value: boolean) => {
        setLaunchWithConsole(value);
        setFormError(undefined);
    };
    /** @param message - The form-level save error. */
    const setSaveError = (message: string | undefined) => setFormError(message);
    /** @param message - The Godot project name error. */
    const setGodotNameError = (message: string | undefined) =>
        setGodotError(message);
    /** @param message - The Launcher project name error. */
    const setProjectNameError = (message: string | undefined) =>
        setNameError(message);
    /** @param saved - The successful renamed project baseline. */
    const acceptRename = (saved: ProjectDetails) => {
        setInitialName(saved.name);
        setName(saved.name);
        if (renameGodotProject) setGodotProjectName(saved.name);
        setRenameGodotProject(false);
    };
    /** @param saved - The successful code editor baseline. */
    const acceptCodeEditor = (saved: ProjectDetails) => {
        setInitialCodeEditorId(saved.codeEditorId ?? null);
        setCodeEditorTouched(false);
    };
    /** @param key - The successful editor selection key. */
    const acceptRelease = (key: string) => setInitialReleaseKey(key);
    /** @param value - The successful launch preference baseline. */
    const acceptWindowed = (value: boolean) => setInitialWindowed(value);
    /** @param value - The successful console preference baseline. */
    const acceptLaunchWithConsole = (value: boolean) =>
        setInitialLaunchWithConsole(value);

    const lspPreference: ProjectLspPreference =
        lspMode === 'manual'
            ? {
                  mode: lspMode,
                  port: Number(portInputs.lsp),
                  debugAdapter: Number(portInputs.debugAdapter),
                  remoteDebugger: Number(portInputs.remoteDebugger),
              }
            : { mode: lspMode };
    const priorPorts =
        initialLsp?.mode === 'manual'
            ? getCustomProjectPorts(initialLsp)
            : undefined;
    const lspChanged =
        lspMode !== (initialLsp?.mode ?? 'default') ||
        (lspMode === 'manual' &&
            priorPorts !== undefined &&
            (portInputs.lsp !== String(priorPorts.lsp) ||
                portInputs.debugAdapter !== String(priorPorts.debugAdapter) ||
                portInputs.remoteDebugger !==
                    String(priorPorts.remoteDebugger)));
    const portModeNeedsEditorSave = platform === 'linux' && hasReleaseChanges;
    const lspEditorAvailable =
        !linkedEditorUnsupported &&
        !portModeNeedsEditorSave &&
        codeEditorSettings.some(
            ({ integration, enabled, installation }) =>
                integration.id === codeEditorId &&
                (integration.id === 'vscode' ||
                    integration.id === 'vscodium') &&
                enabled &&
                Boolean(installation),
        );
    const portIssues =
        lspMode === 'manual'
            ? getProjectPortIssues({
                  lsp: /^\d+$/.test(portInputs.lsp)
                      ? Number(portInputs.lsp)
                      : NaN,
                  debugAdapter: /^\d+$/.test(portInputs.debugAdapter)
                      ? Number(portInputs.debugAdapter)
                      : NaN,
                  remoteDebugger: /^\d+$/.test(portInputs.remoteDebugger)
                      ? Number(portInputs.remoteDebugger)
                      : NaN,
              })
            : {};
    const lspInvalid =
        lspChanged &&
        lspMode !== 'default' &&
        (!project?.valid ||
            checkingPortSupport ||
            !lspEditorAvailable ||
            Object.keys(portIssues).length > 0);

    return {
        sessionRef,
        initialName,
        name,
        initialReleaseKey,
        releaseSelection,
        initialWindowed,
        windowed,
        initialLaunchWithConsole,
        launchWithConsole,
        environment,
        environmentVariables,
        environmentInvalid,
        environmentChanged,
        setEnvironmentDraft,
        acceptEnvironment,
        launchArgumentRows,
        launchArguments,
        launchArgumentsInvalid,
        hasLaunchArgumentChanges,
        skippedDefaults,
        setSkippedDefaults,
        changeLaunchArgumentRows,
        acceptLaunchArguments,
        godotProjectName,
        loadingGodotName,
        renameGodotProject,
        nameError,
        godotError,
        formError,
        initialCodeEditorId,
        codeEditorId,
        codeEditorTouched,
        lspMode,
        portInputs,
        portTouched,
        portIssues,
        lspPreference,
        lspInvalid,
        lspEditorAvailable,
        checkingPortSupport,
        linkedEditorUnsupported,
        portModeNeedsEditorSave,
        lspChanged,
        setLspMode,
        setPortInputs,
        setPortTouched,
        acceptLsp: setInitialLsp,
        codeEditorSettings,
        loadingCodeEditors,
        codeEditorLoadFailed,
        selectableReleases,
        compatibleCatalogueReleases,
        compatibleCataloguePrereleases,
        releaseInstallProgress,
        releasesLoading,
        catalogueError,
        refreshAvailableReleases,
        cancelInstall,
        hasRenameChanges,
        hasCodeEditorChanges,
        hasReleaseChanges,
        hasWindowedChanges,
        hasLaunchWithConsoleChanges,
        changeName,
        validateName,
        changeRenameGodotProject,
        changeReleaseSelection,
        changeCodeEditor,
        changeWindowed,
        changeLaunchWithConsole,
        setSaveError,
        setGodotNameError,
        setProjectNameError,
        acceptRename,
        acceptCodeEditor,
        acceptRelease,
        acceptWindowed,
        acceptLaunchWithConsole,
    };
}
