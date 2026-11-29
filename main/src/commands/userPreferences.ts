import type {
    EditorLaunchVariable,
    ProjectLaunchArgument,
    UserPreferences,
} from '@shared/contracts';
import { isLinuxCredentialStoragePreference } from '../linux-credential-storage.utils.js';
import { validateEditorEnvironment } from '../projects/editor-launch-environment.util.js';
import { normaliseProjectLaunchArguments } from '../projects/project-launch-arguments.util.js';
import { getDefaultDirs } from '../utils/platform.utils.js';
import {
    getDefaultPrefs,
    readPrefsSnapshotFromDisk,
    type StoredUserPreferences,
    updateEditorLaunchArgumentsOnDisk,
    updateEditorLaunchEnvironmentOnDisk,
    writePrefsToDisk,
} from '../utils/prefs.utils.js';
import { isProjectGroupOrder } from '../utils/project-group-order.util.js';

function migrateUserPreferences(
    prefs: UserPreferences,
    storedPrefs: StoredUserPreferences,
    defaultPrefs: UserPreferences,
): { updated: boolean; value: UserPreferences } {
    let updated = false;
    const nextPrefs: UserPreferences = { ...prefs };
    const storedPrefsVersion = storedPrefs.prefs_version ?? 0;

    if (storedPrefsVersion < 4) {
        nextPrefs.prefs_version = 4;
        updated = true;
    }

    if (typeof nextPrefs.windows_enable_symlinks === 'undefined') {
        nextPrefs.windows_enable_symlinks =
            defaultPrefs.windows_enable_symlinks;
        updated = true;
    }

    if (typeof nextPrefs.receive_beta_updates === 'undefined') {
        nextPrefs.receive_beta_updates = defaultPrefs.receive_beta_updates;
        updated = true;
    }

    if (
        nextPrefs.skipped_app_update_version !== undefined &&
        typeof nextPrefs.skipped_app_update_version !== 'string'
    ) {
        nextPrefs.skipped_app_update_version = undefined;
        updated = true;
    }

    const legacyVSCodePath = storedPrefs.vs_code_path?.trim();
    const vscodeIntegration = nextPrefs.code_editor_integrations?.vscode;
    if (
        storedPrefsVersion < 4 &&
        legacyVSCodePath &&
        !vscodeIntegration?.executable_path?.trim()
    ) {
        nextPrefs.code_editor_integrations = {
            ...nextPrefs.code_editor_integrations,
            vscode: {
                ...vscodeIntegration,
                enabled: vscodeIntegration?.enabled ?? true,
                executable_path: legacyVSCodePath,
            },
        };
        updated = true;
    }

    return { updated, value: nextPrefs };
}

/** Reads merged preferences without persisting migration or default values. */
export async function readUserPreferencesSnapshot(): Promise<UserPreferences> {
    const { prefsPath } = getDefaultDirs();
    const defaults = await getDefaultPrefs();
    return (await readPrefsSnapshotFromDisk(prefsPath, defaults)).merged;
}

export async function getUserPreferences(): Promise<UserPreferences> {
    const { prefsPath } = getDefaultDirs();

    const defaultPrefs = await getDefaultPrefs();
    const prefs = await readPrefsSnapshotFromDisk(prefsPath, defaultPrefs);
    const migrated = migrateUserPreferences(
        prefs.merged,
        prefs.stored,
        defaultPrefs,
    );

    if (migrated.updated) {
        await writePrefsToDisk(prefsPath, migrated.value);
    }

    return migrated.value;
}

/**
 * Validates and persists user preferences.
 *
 * @param prefs - Complete renderer-safe preference values to persist.
 * @returns The saved preference values.
 */
export async function setUserPreferences(
    prefs: UserPreferences,
): Promise<UserPreferences> {
    if (
        prefs.auto_create_editor_aliases !== undefined &&
        typeof prefs.auto_create_editor_aliases !== 'boolean'
    )
        throw new Error('Invalid automatic editor alias preference');
    if (
        prefs.auto_open_code_editor !== undefined &&
        typeof prefs.auto_open_code_editor !== 'boolean'
    ) {
        throw new Error('Invalid automatic code editor preference');
    }
    if (
        prefs.projects_group_order !== undefined &&
        !isProjectGroupOrder(prefs.projects_group_order)
    ) {
        throw new Error('Invalid project group order');
    }
    if (
        prefs.linux_credential_storage !== undefined &&
        !isLinuxCredentialStoragePreference(prefs.linux_credential_storage)
    ) {
        throw new Error('Invalid Linux credential-storage preference');
    }
    const { prefsPath } = getDefaultDirs();

    await writePrefsToDisk(prefsPath, prefs);
    return prefs;
}

/** Saves the editor launch defaults independently of other preferences.
 * @param rows - Ordered Godot argument rows.
 */
export async function setEditorLaunchArguments(
    rows: ProjectLaunchArgument[],
): Promise<ProjectLaunchArgument[]> {
    if (!Array.isArray(rows)) throw new Error('Invalid Godot launch arguments');
    const arguments_ = normaliseProjectLaunchArguments(rows);
    await updateEditorLaunchArgumentsOnDisk(
        getDefaultDirs().prefsPath,
        arguments_,
    );
    return arguments_;
}

/** Saves the editor environment without replacing other preferences.
 * @param rows - Default environment variables.
 */
export async function setEditorLaunchEnvironment(
    rows: EditorLaunchVariable[],
): Promise<EditorLaunchVariable[]> {
    const variables = validateEditorEnvironment(rows, process.platform);
    await updateEditorLaunchEnvironmentOnDisk(
        getDefaultDirs().prefsPath,
        variables,
    );
    return variables;
}
