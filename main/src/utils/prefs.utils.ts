import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type {
    EditorLaunchVariable,
    ProjectLaunchArgument,
    UserPreferences,
} from '@shared/contracts';
import { dialog } from 'electron';
import logger from 'electron-log';
import { startAutoUpdateChecks, stopAutoUpdateChecks } from '../autoUpdater.js';
import {
    getUserPreferences,
    setUserPreferences,
} from '../commands/userPreferences.js';
import { t } from '../i18n/index.js';
import { isLinuxCredentialStoragePreference } from '../linux-credential-storage.utils.js';
import { getMainWindow } from '../mainWindow.js';
import {
    __resetJsonStoreFactoryForTesting,
    createTypedJsonStore,
    type TypedJsonStore,
} from './jsonStoreFactory.js';
import { getDefaultDirs } from './platform.utils.js';
import {
    DEFAULT_PROJECT_GROUP_ORDER,
    normaliseProjectGroupOrder,
} from './project-group-order.util.js';

export type StoredUserPreferences = Partial<UserPreferences> & {
    vs_code_path?: string;
    windows_symlink_win_notify?: boolean;
    installed_tools?: {
        last_scan: number;
        tools: Array<{
            name: string;
            path: string;
            version: string | null;
            verified: boolean;
        }>;
    };
};

export type UserPreferencesSnapshot = {
    stored: StoredUserPreferences;
    merged: UserPreferences;
};

let prefsPathCache: string | null = null;
let prefsStore: TypedJsonStore<StoredUserPreferences> | null = null;

function clonePrefs<T>(prefs: T): T {
    if (prefs === undefined || prefs === null) {
        return prefs;
    }
    return JSON.parse(JSON.stringify(prefs));
}

/**
 * Keeps unique nonblank project tag IDs without changing their stored values.
 * @param value - Saved project tag filter value.
 */
function normaliseProjectTagFilter(value: unknown): string[] {
    if (!Array.isArray(value)) {
        return [];
    }

    return [
        ...new Set(value.filter((id) => typeof id === 'string' && id.trim())),
    ];
}

/**
 * Merges saved preferences and normalises optional project and credential-storage preferences.
 * @param defaultPrefs - Defaults for missing preferences.
 * @param prefs - Saved preference values.
 */
function mergeWithDefaults(
    defaultPrefs: UserPreferences,
    prefs: StoredUserPreferences,
): UserPreferences {
    const { vs_code_path: _legacyVSCodePath, ...runtimePrefs } =
        clonePrefs(prefs);

    return {
        ...clonePrefs(defaultPrefs),
        ...runtimePrefs,
        auto_create_editor_aliases:
            runtimePrefs.auto_create_editor_aliases === true,
        projects_view_mode:
            runtimePrefs.projects_view_mode === 'list' ||
            runtimePrefs.projects_view_mode === 'dense'
                ? runtimePrefs.projects_view_mode
                : 'cards',
        projects_tag_filter: normaliseProjectTagFilter(
            runtimePrefs.projects_tag_filter,
        ),
        projects_group_order: normaliseProjectGroupOrder(
            runtimePrefs.projects_group_order,
        ),
        linux_credential_storage: isLinuxCredentialStoragePreference(
            runtimePrefs.linux_credential_storage,
        )
            ? runtimePrefs.linux_credential_storage
            : 'automatic',
    };
}

function resolvePrefsPath(pathOverride?: string): string {
    if (pathOverride) {
        prefsPathCache = pathOverride;
        return pathOverride;
    }

    if (!prefsPathCache) {
        const defaultPaths = getDefaultDirs();
        prefsPathCache = defaultPaths.prefsPath;
    }

    return prefsPathCache;
}

/** Reports malformed preferences without including stored values in logs. */
async function showPreferencesParseError(): Promise<void> {
    logger.debug('Could not parse user preferences, using defaults');
    try {
        await dialog.showMessageBox(getMainWindow(), {
            type: 'error',
            title: t('dialogs:preferencesError.title'),
            message: t('dialogs:preferencesError.message'),
            buttons: ['OK'],
        });
    } catch (dialogError) {
        logger.error('Failed to show preferences error dialog', dialogError);
    }
}

function ensurePrefsStore(
    pathOverride?: string,
): TypedJsonStore<StoredUserPreferences> {
    const resolvedPath = resolvePrefsPath(pathOverride);
    if (prefsStore && prefsPathCache === resolvedPath) {
        return prefsStore;
    }

    prefsStore = createTypedJsonStore<StoredUserPreferences>({
        id: `user-preferences:${resolvedPath}`,
        logLabel: 'user preferences',
        pathProvider: () => resolvedPath,
        defaultValue: async () => ({}) as StoredUserPreferences,
        onParseError: async () => {
            await showPreferencesParseError();
            return {} as StoredUserPreferences;
        },
    });

    return prefsStore;
}

export async function getPrefsPath(): Promise<string> {
    return resolvePrefsPath();
}

export async function getConfigDir(): Promise<string> {
    const defaultPaths = getDefaultDirs();
    return defaultPaths.configDir;
}

/** Returns defaults for a new preferences file and missing saved values. */
export async function getDefaultPrefs(): Promise<UserPreferences> {
    const defaultPrefs = getDefaultDirs();
    const platform = os.platform();
    const pathModule = platform === 'win32' ? path.win32 : path.posix;

    return {
        prefs_version: 4,
        projects_view_mode: 'cards',
        projects_group_order: [...DEFAULT_PROJECT_GROUP_ORDER],
        projects_tag_filter: [],
        install_location: pathModule.resolve(defaultPrefs.dataDir),
        config_location: pathModule.resolve(defaultPrefs.configDir),
        projects_location: pathModule.resolve(defaultPrefs.projectDir),
        post_launch_action: 'close_to_tray',
        auto_open_code_editor: true,
        auto_create_editor_aliases: false,
        auto_check_updates: true,
        receive_beta_updates: false,
        skipped_app_update_version: undefined,
        auto_start: true,
        start_in_tray: true,
        close_window_to_tray: true,
        confirm_project_remove: true,
        first_run: true,
        windows_enable_symlinks: false,
        linux_credential_storage: 'automatic',
        language: 'system', // Default to system language detection
    };
}

/** Creates missing preferences through the shared atomic writer. */
export async function ensurePreferencesStorage(): Promise<void> {
    const prefsPath = await getPrefsPath();
    if (!fs.existsSync(prefsPath)) {
        await writePrefsToDisk(prefsPath, await getDefaultPrefs());
    }
}

export async function readPrefsFromDisk(
    prefsPath: string,
    defaultPrefs: UserPreferences,
): Promise<UserPreferences> {
    const snapshot = await readPrefsSnapshotFromDisk(prefsPath, defaultPrefs);
    return snapshot.merged;
}

export async function readPrefsSnapshotFromDisk(
    prefsPath: string,
    defaultPrefs: UserPreferences,
): Promise<UserPreferencesSnapshot> {
    const store = ensurePrefsStore(prefsPath);
    const storedPrefs = await store.read();
    const merged = mergeWithDefaults(defaultPrefs, storedPrefs);
    return {
        stored: clonePrefs(storedPrefs),
        merged: clonePrefs(merged),
    };
}

export async function writePrefsToDisk(
    prefsPath: string,
    prefs: StoredUserPreferences,
): Promise<void> {
    const store = ensurePrefsStore(prefsPath);
    await store.update((current) => {
        const next = clonePrefs(prefs);
        // Whole-preference callers can hold an older settings snapshot.
        if (current.editor_launch_arguments === undefined)
            delete next.editor_launch_arguments;
        else next.editor_launch_arguments = current.editor_launch_arguments;
        if (current.editor_launch_environment === undefined)
            delete next.editor_launch_environment;
        else next.editor_launch_environment = current.editor_launch_environment;
        return next;
    });
}

/** Updates only the global editor environment in the current file.
 * @param prefsPath - Preferences file.
 * @param variables - Validated default environment variables.
 */
export async function updateEditorLaunchEnvironmentOnDisk(
    prefsPath: string,
    variables: EditorLaunchVariable[],
): Promise<void> {
    await ensurePrefsStore(prefsPath).update((current) => ({
        ...current,
        editor_launch_environment: variables,
    }));
}

/** Updates only the global launch arguments in the current file.
 * @param prefsPath - Preferences file.
 * @param arguments_ - Validated default Godot arguments.
 */
export async function updateEditorLaunchArgumentsOnDisk(
    prefsPath: string,
    arguments_: ProjectLaunchArgument[],
): Promise<void> {
    await ensurePrefsStore(prefsPath).update((current) => ({
        ...current,
        editor_launch_arguments: arguments_,
    }));
}

export async function getLoadedPrefs(): Promise<UserPreferences> {
    const prefsPath = await getPrefsPath();
    const defaultPrefs = await getDefaultPrefs();
    return readPrefsFromDisk(prefsPath, defaultPrefs);
}

export async function setAutoCheckUpdates(enabled: boolean): Promise<boolean> {
    // ensure save in prefs
    const prefs = await getUserPreferences();
    await setUserPreferences({ ...prefs, auto_check_updates: enabled });

    if (enabled) {
        startAutoUpdateChecks();
    } else {
        stopAutoUpdateChecks();
    }

    return enabled;
}

/** Clears preference helper state after test operations have completed. */
export async function __resetPrefsCacheForTesting(): Promise<void> {
    prefsStore = null;
    prefsPathCache = null;
    await __resetJsonStoreFactoryForTesting();
}
