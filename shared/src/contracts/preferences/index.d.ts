import type { CodeEditorId } from '../codeEditorIntegration/index.js';
import type {
    EditorLaunchVariable,
    ProjectLaunchArgument,
} from '../projects/index.js';

export type LinuxCredentialStoragePreference = 'automatic' | 'gnome-libsecret';

export type ProjectSectionKey = 'pinned' | 'new' | 'recents';

export type LinuxCredentialStorageStatus = {
    startupPreference: LinuxCredentialStoragePreference;
    selectionSource: 'automatic' | 'preference' | 'command-line';
    requestedBackend: string | null;
    activeBackend: string;
    available: boolean;
};

export type CodeEditorDetectedInstallationPreferences = {
    path: string | null;
    version: string | null;
    checked_at: number;
};

export type CodeEditorIntegrationPreferences = {
    is_default?: boolean;
    enabled?: boolean;
    executable_path?: string;
    executable_args?: string;
    detected_installations?: Record<
        string,
        Record<string, CodeEditorDetectedInstallationPreferences>
    >;
};

export type UserPreferences = {
    /** Preferred Projects presentation; older preferences default to Cards. */
    projects_view_mode?: 'cards' | 'list' | 'dense';
    /** Projects group order; older preferences use Pinned, New, Recents. */
    projects_group_order?: ProjectSectionKey[];
    /** Selected project tag IDs; older preferences default to no filter. */
    projects_tag_filter?: string[];
    prefs_version: number;
    install_location: string;
    config_location: string;
    projects_location: string;
    post_launch_action: 'none' | 'minimize' | 'close_to_tray';
    /** Default arguments for project editor launches. */
    editor_launch_arguments?: ProjectLaunchArgument[];
    editor_launch_environment?: EditorLaunchVariable[];
    /** Opens the associated code editor after an edit launch; defaults to true. */
    auto_open_code_editor?: boolean;
    /** Attempts a named command for each new editor; defaults to false. */
    auto_create_editor_aliases?: boolean;
    auto_check_updates: boolean;
    receive_beta_updates: boolean;
    auto_start: boolean;
    start_in_tray: boolean;
    close_window_to_tray?: boolean;
    confirm_project_remove: boolean;
    first_run: boolean;
    /** The shared-template migration introduction has been acknowledged. */
    export_template_migration_offered?: boolean;
    windows_enable_symlinks: boolean;
    code_editor_integrations?: Partial<
        Record<CodeEditorId, CodeEditorIntegrationPreferences>
    >;
    linux_credential_storage?: LinuxCredentialStoragePreference;
    language?: string;
    skipped_app_update_version?: string;
};
