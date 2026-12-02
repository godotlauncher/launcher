import type {
    CodeEditorId,
    EditorLaunchVariable,
    GitIdentity,
    InitializeProjectGitResult,
    InstalledRelease,
    ProjectDetails,
    ProjectEditorSelection,
    ProjectGitIdentityResult,
    ProjectLaunchArgument,
    RenameProjectOptions,
    RenameProjectResult,
} from '@shared/contracts';
import type { Ref } from 'react';

/** Identifies one Project Settings tab. */
export type ProjectSettingsTab =
    | 'project'
    | 'sourceControl'
    | 'codeEditor'
    | 'launch'
    | 'launchArguments'
    | 'environment'
    | 'exportTemplates';

export type ProjectSettingsDrawerHandle = {
    requestClose: (afterClose?: () => void) => void;
    selectTab: (tab: ProjectSettingsTab) => void;
};

/** Project state and update operations accepted by the drawer. */
export type ProjectSettingsDrawerProps = {
    initialTab?: ProjectSettingsTab;
    drawerRef?: Ref<ProjectSettingsDrawerHandle>;
    project: ProjectDetails | null;
    open: boolean;
    installedReleases: InstalledRelease[];
    onOpenChange: (open: boolean) => void;
    onRenameProject: (
        project: ProjectDetails,
        options: RenameProjectOptions,
    ) => Promise<RenameProjectResult>;
    onSetProjectEditor: (
        project: ProjectDetails,
        release: ProjectEditorSelection,
    ) => Promise<ProjectDetails>;
    onSetProjectCodeEditor: (
        project: ProjectDetails,
        id: CodeEditorId | null,
    ) => Promise<ProjectDetails>;
    onSetProjectWindowed: (
        project: ProjectDetails,
        windowed: boolean,
    ) => Promise<ProjectDetails>;
    onSetProjectLaunchWithConsole: (
        project: ProjectDetails,
        launchWithConsole: boolean,
    ) => Promise<ProjectDetails>;
    onSetProjectLaunchArguments: (
        path: string,
        arguments_: ProjectLaunchArgument[],
        skippedDefaults: string[],
    ) => Promise<ProjectDetails>;
    defaultLaunchArguments?: ProjectLaunchArgument[];
    onSetProjectLaunchEnvironment: (
        path: string,
        variables: EditorLaunchVariable[],
        skippedDefaults: string[],
    ) => Promise<ProjectDetails>;
    defaultLaunchEnvironment?: EditorLaunchVariable[];
    platform: string;
    onInitializeProjectGit: (
        project: ProjectDetails,
    ) => Promise<InitializeProjectGitResult>;
    getProjectGitIdentity: (
        project: ProjectDetails,
    ) => Promise<ProjectGitIdentityResult>;
    onSetProjectGitIdentity: (
        project: ProjectDetails,
        identity: GitIdentity,
    ) => Promise<ProjectGitIdentityResult>;
    onResetProjectCodeEditorConfig: (
        project: ProjectDetails,
    ) => Promise<ProjectDetails>;
    getProjectGodotName: (project: ProjectDetails) => Promise<string | null>;
};
