import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Injectable } from '@mariodebono/di';
// biome-ignore lint/style/useImportType: Required for DI constructor metadata
import { ConfigService } from '@mariodebono/di-config';
import type {
    AutomaticAliasChangeItem,
    AutomaticAliasChangeRequest,
    AutomaticCommandLineAliasResult,
    EditorRemovalOutcome,
    EditorRemovalSelection,
    InstalledRelease,
    RegisterCustomEngineResult,
    RemovedReleaseResult,
    RemoveEditorsResult,
    SelectedAliasChangeRequest,
} from '@shared/contracts';
import logger from 'electron-log';
import { getUserPreferences } from '../commands/userPreferences.js';
import type { AppConfig } from '../config/index.js';
import { t } from '../i18n/index.js';
import { getExternalProcessEnvironment } from '../utils/child-process-environment.util.js';
import { parseCustomEngineManifest } from '../utils/customEngineManifest.utils.js';
import { suggestAutomaticAlias } from './command-line-alias.util.js';
// biome-ignore lint/style/useImportType: Required for DI constructor metadata
import { CommandLineGodotService } from './command-line-godot.service.js';
// biome-ignore lint/style/useImportType: Required for DI constructor metadata
import { EditorProjectRepairAdapter } from './editor-project-repair.adapter.js';
// biome-ignore lint/style/useImportType: Required for DI constructor metadata
import {
    getInstalledEditorIdentity,
    hasSameInstalledEditorIdentity,
    InstalledEditorStore,
} from './installed-editor.store.js';

const VALIDATION_PATH_CHECK_TIMEOUT_MS = 1500;

/** Owns registered editor persistence and lifecycle operations. */
@Injectable()
export class InstalledEditorService {
    private readonly activeOfficialInstalls = new Set<string>();
    private readonly activeRemovals = new Set<string>();
    private readonly activeCustomRegistrations = new Set<string>();
    private readonly activeCommandLineSelections = new Set<string>();

    /**
     * Reserves an editor identity until an official install has finished.
     *
     * @param release - Version and flavour being installed.
     * @returns A callback that releases the reservation after cleanup.
     */
    reserveOfficialInstall(
        release: Pick<InstalledRelease, 'version' | 'mono'>,
    ): () => void {
        const identity = getInstalledEditorIdentity(release);
        if (
            this.activeRemovals.has(identity) ||
            this.activeCommandLineSelections.has(identity) ||
            this.activeCustomRegistrations.has(identity)
        ) {
            throw new Error(t('installs:selection.errors.busy'));
        }
        this.activeOfficialInstalls.add(identity);
        return () => this.activeOfficialInstalls.delete(identity);
    }

    /**
     * Creates the installed-editor service.
     *
     * @param store - Atomic installed-editor persistence.
     * @param configService - Runtime application configuration.
     * @param projectRepair - Temporary project repair boundary.
     * @param commandLine - Per-user command-line registration service.
     */
    constructor(
        private readonly store: InstalledEditorStore,
        private readonly configService: ConfigService<AppConfig>,
        private readonly projectRepair: EditorProjectRepairAdapter,
        private readonly commandLine: CommandLineGodotService,
    ) {}

    /** Gets the selected default independently of editor health. */
    getCommandLineGodot() {
        return this.commandLine.getState();
    }

    /**
     * Selects only registered editors, reserving their identity during setup.
     * @param identity - Version/flavour to select, or null to clear the command.
     */
    async setCommandLineGodot(
        identity: Pick<InstalledRelease, 'version' | 'mono'> | null,
    ) {
        if (identity === null) return this.commandLine.setDefault(null);
        const key = getInstalledEditorIdentity(identity);
        if (
            this.activeRemovals.has(key) ||
            this.activeOfficialInstalls.has(key) ||
            this.activeCustomRegistrations.has(key) ||
            this.activeCommandLineSelections.has(key)
        ) {
            throw new Error(t('installs:selection.errors.busy'));
        }
        this.activeCommandLineSelections.add(key);
        try {
            const release = (await this.store.list()).find((candidate) =>
                hasSameInstalledEditorIdentity(candidate, identity),
            );
            if (!release)
                throw new Error('The selected editor is no longer registered.');
            return await this.commandLine.setDefault(release);
        } finally {
            this.activeCommandLineSelections.delete(key);
        }
    }

    /**
     * Previews changes against authoritative editors without reserving or changing them.
     * @param request - Requested automation preference and existing-command choice.
     */
    previewAutomaticAliasChange(request: AutomaticAliasChangeRequest) {
        return this.commandLine.previewAutomaticAliasChange(
            request,
            () => this.store.list(),
            (item) => this.aliasChangeUnavailable(item),
        );
    }

    /**
     * Applies a reviewed batch while reserving every affected editor identity.
     * @param token - Opaque preview issued by the command service.
     */
    commitAutomaticAliasChange(token: string) {
        return this.commandLine.commitAutomaticAliasChange(
            token,
            () => this.store.list(),
            (items) => this.reserveAliasChange(items),
            (item) => this.aliasChangeUnavailable(item),
        );
    }

    /** Reviews commands for selected editor snapshots only.
     * @param request - Explicit selection and command action.
     */
    previewSelectedAliasChange(request: SelectedAliasChangeRequest) {
        return this.commandLine.previewSelectedAliasChange(
            request,
            () => this.store.list(),
            (item) => this.aliasChangeUnavailable(item),
        );
    }
    /** Reserves selected editors throughout the reviewed command operation.
     * @param token - Single-use reviewed snapshot identity.
     */
    commitSelectedAliasChange(token: string) {
        return this.commandLine.commitSelectedAliasChange(
            token,
            () => this.store.list(),
            (items) => this.reserveAliasChange(items),
            (item) => this.aliasChangeUnavailable(item),
        );
    }

    /**
     * Explains a lifecycle reservation while leaving it untouched.
     * @param item - Editor identity proposed for a command change.
     */
    private aliasChangeUnavailable(
        item: AutomaticAliasChangeItem,
    ): string | undefined {
        const key = getInstalledEditorIdentity(item);
        return this.activeRemovals.has(key) ||
            this.activeOfficialInstalls.has(key) ||
            this.activeCustomRegistrations.has(key) ||
            this.activeCommandLineSelections.has(key)
            ? t('installs:selection.errors.busy')
            : undefined;
    }

    /**
     * Acquires all batch identities before its preference or files change.
     * @param items - Reviewed actions, including skipped commands.
     */
    private reserveAliasChange(items: AutomaticAliasChangeItem[]): () => void {
        const keys = [
            ...new Set(
                items
                    .filter((item) => item.action !== 'skip')
                    .map(getInstalledEditorIdentity),
            ),
        ];
        if (
            keys.some(
                (key) =>
                    this.activeRemovals.has(key) ||
                    this.activeOfficialInstalls.has(key) ||
                    this.activeCustomRegistrations.has(key) ||
                    this.activeCommandLineSelections.has(key),
            )
        )
            throw new Error(t('installs:selection.errors.busy'));
        for (const key of keys) this.activeCommandLineSelections.add(key);
        return () => {
            for (const key of keys)
                this.activeCommandLineSelections.delete(key);
        };
    }

    /** Gets verified aliases and any reserved unfinished operations. */
    async getCommandLineAliases() {
        return this.commandLine.getAliases(() => this.store.list());
    }

    /**
     * Checks a name against the authoritative installation and command registry.
     * @param identity - Registered editor identity.
     * @param name - Literal draft name.
     */
    async checkCommandLineAlias(
        identity: Pick<InstalledRelease, 'version' | 'mono'>,
        name: string,
    ) {
        const release = (await this.store.list()).find((candidate) =>
            hasSameInstalledEditorIdentity(candidate, identity),
        );
        if (!release)
            throw new Error('The selected editor is no longer registered.');
        return this.commandLine.checkAlias(release, name);
    }

    /**
     * Handles a recovery action for an existing named command.
     * @param release - Registered editor identity.
     * @param id - Registration shown to the user.
     * @param action - Requested recovery action.
     */
    recoverCommandLineAlias(
        release: Pick<InstalledRelease, 'version' | 'mono'>,
        id: string,
        action: 'reveal' | 'forget',
    ) {
        return this.withAliasEditor(release, (current) =>
            this.commandLine.recoverAlias(current, id, action),
        );
    }

    /**
     * Reserves an installation before applying its alias operation.
     * @param identity - Registered editor identity.
     * @param name - Literal new command or null for removal.
     */
    async setCommandLineAlias(
        identity: Pick<InstalledRelease, 'version' | 'mono'>,
        name: string | null,
    ) {
        return this.withAliasEditor(identity, (release) =>
            this.commandLine.setAlias(release, name, () => this.store.list()),
        );
    }

    /**
     * Reserves the editor for a single alias action.
     * @param identity - Target editor identity.
     * @param apply - Action using the current registration.
     */
    private async withAliasEditor<T>(
        identity: Pick<InstalledRelease, 'version' | 'mono'>,
        apply: (release: InstalledRelease) => Promise<T>,
    ): Promise<T> {
        const key = getInstalledEditorIdentity(identity);
        if (
            this.activeRemovals.has(key) ||
            this.activeOfficialInstalls.has(key) ||
            this.activeCustomRegistrations.has(key) ||
            this.activeCommandLineSelections.has(key)
        )
            throw new Error(t('installs:selection.errors.busy'));
        this.activeCommandLineSelections.add(key);
        try {
            const installed = await this.store.list();
            const release = installed.find((candidate) =>
                hasSameInstalledEditorIdentity(candidate, identity),
            );
            if (!release)
                throw new Error('The selected editor is no longer registered.');
            return await apply(release);
        } finally {
            this.activeCommandLineSelections.delete(key);
        }
    }

    /**
     * Attempts an opted-in command without failing a completed editor registration.
     * @param release - Newly registered editor held by the caller's lifecycle reservation.
     */
    async tryAutomaticAlias(
        release: InstalledRelease,
    ): Promise<AutomaticCommandLineAliasResult | undefined> {
        const name = suggestAutomaticAlias(release.version, release.mono);
        try {
            if (
                (await getUserPreferences()).auto_create_editor_aliases !== true
            )
                return undefined;
            const result = await this.commandLine.createAutomaticAlias(
                release,
                name,
            );
            return result
                ? { name, pathChanged: result.pathChanged }
                : undefined;
        } catch (error) {
            return {
                name,
                pathChanged: false,
                error: error instanceof Error ? error.message : String(error),
            };
        }
    }

    /** Gets every registered installed editor. */
    getInstalledEditors(): Promise<InstalledRelease[]> {
        return this.store.list();
    }

    /**
     * Persists one installed editor, replacing the same identity.
     *
     * @param release - Installed editor to persist.
     */
    async addInstalledEditor(
        release: InstalledRelease,
    ): Promise<InstalledRelease[]> {
        const previous = (await this.store.list()).find((candidate) =>
            hasSameInstalledEditorIdentity(candidate, release),
        );
        return this.commandLine.updateRegisteredEditor(
            release,
            () => this.store.put(release),
            previous,
        );
    }

    /** Revalidates registered editor executable paths and persists the result. */
    async revalidateInstalledEditors(): Promise<InstalledRelease[]> {
        logger.info('Checking and updating releases');
        const releases = await this.store.list();
        return this.store.replace(await this.validateEditorPaths(releases));
    }

    /**
     * Quickly refreshes installed-editor paths for focus handling.
     *
     * @returns Updated releases when validity changed, otherwise null.
     */
    async refreshInstalledEditorHealth(): Promise<InstalledRelease[] | null> {
        const releases = await this.store.list();
        const validated = await this.validateEditorPaths(releases);
        const changed = validated.some(
            (release, index) => release.valid !== releases[index]?.valid,
        );
        if (!changed) {
            return null;
        }

        return this.store.replace(validated);
    }

    /**
     * Registers a custom editor manifest.
     *
     * @param manifestPath - Path to the custom editor manifest.
     * @param options - Optional duplicate replacement behaviour.
     */
    async registerCustomEditor(
        manifestPath: string,
        options: { replaceExisting?: boolean } = {},
    ): Promise<RegisterCustomEngineResult> {
        let registrationIdentity: string | undefined;
        try {
            logger.info(`Registering custom editor manifest '${manifestPath}'`);
            const release = await parseCustomEngineManifest(manifestPath);
            const identity = getInstalledEditorIdentity(release);
            if (
                this.activeOfficialInstalls.has(identity) ||
                this.activeCommandLineSelections.has(identity) ||
                this.activeRemovals.has(identity) ||
                this.activeCustomRegistrations.has(identity)
            ) {
                return {
                    success: false,
                    error: t('installs:selection.errors.busy'),
                };
            }
            this.activeCustomRegistrations.add(identity);
            registrationIdentity = identity;
            const installed = await this.store.list();
            const duplicate = installed.find((candidate) =>
                hasSameInstalledEditorIdentity(candidate, release),
            );

            if (duplicate && !options.replaceExisting) {
                return {
                    success: false,
                    duplicate,
                    error: `A release with version "${release.version}" is already registered.`,
                };
            }

            const releases = await this.commandLine.updateRegisteredEditor(
                release,
                () => this.store.put(release),
                duplicate,
            );
            await this.projectRepair.revalidateProjects();
            const commandLineAlias = !duplicate
                ? await this.tryAutomaticAlias(release)
                : undefined;
            return { success: true, release, releases, commandLineAlias };
        } catch (error) {
            return {
                success: false,
                error: (error as Error).message,
            };
        } finally {
            if (registrationIdentity) {
                this.activeCustomRegistrations.delete(registrationIdentity);
            }
        }
    }

    /**
     * Removes one registered editor and its managed files when applicable.
     *
     * @param release - Registered editor to remove.
     */
    async removeEditor(
        release: InstalledRelease,
    ): Promise<RemovedReleaseResult> {
        const identity = getInstalledEditorIdentity(release);
        if (
            this.activeOfficialInstalls.has(identity) ||
            this.activeCommandLineSelections.has(identity) ||
            this.activeRemovals.has(identity) ||
            this.activeCustomRegistrations.has(identity)
        ) {
            return {
                success: false,
                error: t('installs:selection.errors.busy'),
                version: release.version,
                mono: release.mono,
                releases: await this.store.list(),
            };
        }
        this.activeRemovals.add(identity);
        try {
            const releases = await this.store.list();
            const registered = releases.find((candidate) =>
                hasSameInstalledEditorIdentity(candidate, release),
            );
            if (
                !registered ||
                registered.editor_path !== release.editor_path ||
                registered.install_path !== release.install_path ||
                registered.source !== release.source ||
                registered.managed_by_launcher !==
                    release.managed_by_launcher ||
                registered.console_path !== release.console_path
            )
                return {
                    success: false,
                    error: t('installs:selection.errors.changed'),
                    version: release.version,
                    mono: release.mono,
                    releases,
                };
            return await this.removeReservedEditor(registered);
        } finally {
            this.activeRemovals.delete(identity);
        }
    }

    /**
     * Deletes one editor while its identity is reserved by the caller.
     *
     * @param release - Validated editor record whose removal is reserved.
     * @returns The completed removal or failure and current registrations.
     */
    private async removeReservedEditor(
        release: InstalledRelease,
    ): Promise<RemovedReleaseResult> {
        try {
            logger.info(`Removing release '${release.version}'`);

            const releases = await this.commandLine.withEditorRemoval(
                release,
                async () => {
                    if (
                        release.source !== 'custom' &&
                        release.managed_by_launcher !== false &&
                        fs.existsSync(release.install_path)
                    ) {
                        await fs.promises.rm(release.install_path, {
                            recursive: true,
                            force: true,
                        });
                    }
                    return this.store.remove(release);
                },
            );
            try {
                await this.projectRepair.removeEditorFromProjects(release);
            } catch (error) {
                logger.warn(
                    'Could not remove project editor files after editor removal',
                    error,
                );
            }
            try {
                await this.projectRepair.revalidateProjects();
            } catch (error) {
                logger.warn(
                    'Could not revalidate projects after editor removal',
                    error,
                );
            }
            return {
                success: true,
                version: release.version,
                mono: release.mono,
                releases,
            };
        } catch (error) {
            return {
                success: false,
                error: (error as Error).message,
                version: release.version,
                mono: release.mono,
                releases: await this.store.list(),
            };
        }
    }

    /**
     * Removes each current registered editor independently and preserves failures.
     *
     * @param selections - Editor snapshots and their unused-only restrictions.
     * @param isInstallPending - Optional queued and active install check.
     * @returns Per-editor outcomes and the remaining registered editors.
     */
    async removeEditors(
        selections: EditorRemovalSelection[],
        isInstallPending?: (release: InstalledRelease) => boolean,
    ): Promise<RemoveEditorsResult> {
        const outcomes: EditorRemovalOutcome[] = [];
        const seen = new Set<string>();
        for (const selection of selections) {
            const identity = getInstalledEditorIdentity(selection.release);
            if (seen.has(identity)) continue;
            seen.add(identity);
            if (
                this.activeOfficialInstalls.has(identity) ||
                this.activeCommandLineSelections.has(identity) ||
                this.activeRemovals.has(identity) ||
                this.activeCustomRegistrations.has(identity) ||
                isInstallPending?.(selection.release)
            ) {
                outcomes.push({
                    release: selection.release,
                    status: 'skipped',
                    error: t('installs:selection.errors.busy'),
                });
                continue;
            }
            this.activeRemovals.add(identity);
            try {
                const registered = (await this.store.list()).find((candidate) =>
                    hasSameInstalledEditorIdentity(
                        candidate,
                        selection.release,
                    ),
                );
                if (
                    !registered ||
                    registered.editor_path !== selection.release.editor_path ||
                    registered.install_path !==
                        selection.release.install_path ||
                    registered.console_path !==
                        selection.release.console_path ||
                    registered.source !== selection.release.source ||
                    registered.managed_by_launcher !==
                        selection.release.managed_by_launcher
                ) {
                    outcomes.push({
                        release: selection.release,
                        status: 'skipped',
                        error: t('installs:selection.errors.changed'),
                    });
                    continue;
                }
                if (
                    selection.onlyUnused &&
                    (registered.source === 'custom' ||
                        registered.managed_by_launcher === false ||
                        (
                            await this.projectRepair.getProjectsUsingEditor(
                                registered,
                            )
                        ).length > 0)
                ) {
                    outcomes.push({
                        release: registered,
                        status: 'skipped',
                        error: t('installs:selection.errors.used'),
                    });
                    continue;
                }
                if (isInstallPending?.(registered)) {
                    outcomes.push({
                        release: registered,
                        status: 'skipped',
                        error: t('installs:selection.errors.busy'),
                    });
                    continue;
                }
                const result = await this.removeReservedEditor(registered);
                outcomes.push({
                    release: registered,
                    status: result.success ? 'removed' : 'failed',
                    ...(result.error ? { error: result.error } : {}),
                });
            } catch (error) {
                outcomes.push({
                    release: selection.release,
                    status: 'failed',
                    error:
                        error instanceof Error ? error.message : String(error),
                });
            } finally {
                this.activeRemovals.delete(identity);
            }
        }
        return { outcomes, releases: await this.store.list() };
    }

    /**
     * Opens the Godot project manager for one registered editor.
     *
     * @param release - Registered editor to launch.
     */
    openProjectManager(release: InstalledRelease): void {
        const launchPath =
            os.platform() === 'darwin'
                ? path.resolve(
                      release.editor_path,
                      'Contents',
                      'MacOS',
                      'Godot',
                  )
                : release.editor_path;
        const editor = spawn(launchPath, ['-p'], {
            env: getExternalProcessEnvironment(),
            detached: true,
            stdio: 'ignore',
        });
        editor.unref();
    }

    /** Checks one path with the existing bounded validation time. */
    private async pathExistsForValidation(
        pathToCheck: string,
    ): Promise<boolean> {
        let timeout: NodeJS.Timeout | undefined;
        const exists = fs.promises
            .access(pathToCheck)
            .then(() => true)
            .catch(() => false);
        const timedOut = new Promise<boolean>((resolve) => {
            timeout = setTimeout(
                () => resolve(false),
                VALIDATION_PATH_CHECK_TIMEOUT_MS,
            );
        });

        try {
            return await Promise.race([exists, timedOut]);
        } finally {
            clearTimeout(timeout);
        }
    }

    /**
     * Validates editor paths in parallel without mutating stored snapshots.
     *
     * @param releases - Installed editors to validate.
     * @returns Copies containing current path validity.
     */
    private validateEditorPaths(
        releases: InstalledRelease[],
    ): Promise<InstalledRelease[]> {
        return Promise.all(
            releases.map(async (release) => {
                const valid = this.configService.get('e2eFixtures')
                    ? true
                    : await this.pathExistsForValidation(release.editor_path);
                if (!valid) {
                    logger.warn(
                        `Release '${release.version}' has an invalid path`,
                    );
                }
                return { ...release, valid };
            }),
        );
    }
}
