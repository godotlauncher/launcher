import * as fs from 'node:fs';
import * as path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { Injectable } from '@mariodebono/di';
import type {
    CodeEditorId,
    CreateProjectDestinationInspection,
    CreateProjectGitOptions,
    CreateProjectParentRepositoryConsent,
    CreateProjectResult,
    CreateProjectSource,
    GitLfsTrackingPolicy,
    GitRepositoryInfo,
    GitRepositoryInspection,
    InstalledRelease,
    ProjectDetails,
    ProjectGitLfsRecovery,
    ProjectGitLfsSetupOutcome,
    ProjectGitSetupOutcome,
    RendererType,
} from '@shared/contracts';
import { app } from 'electron';
import logger from 'electron-log';
// biome-ignore lint/style/useImportType: Required for DI constructor metadata
import { CodeEditorIntegrationService } from '../codeEditorIntegration/codeEditorIntegration.service.js';
import { getUserPreferences } from '../commands/userPreferences.js';
import {
    EDITOR_CONFIG_DIRNAME,
    MIN_VERSION,
    PROJECT_RESOURCES_DIRNAME,
    TEMPLATE_DIR_NAME,
} from '../constants.js';
// biome-ignore lint/style/useImportType: Required for DI constructor metadata
import { InstalledEditorService } from '../editor-installs/installed-editor.service.js';
import { t } from '../i18n/index.js';
import { getAssetPath } from '../pathResolver.js';
// biome-ignore lint/style/useImportType: Required for DI constructor metadata
import { GitService } from '../tool-integration/integrations/git/git.service.js';
// biome-ignore lint/style/useImportType: Required for DI constructor metadata
import { GitLfsService } from '../tool-integration/integrations/git-lfs/git-lfs.service.js';
import type { GitLfsConfigurationResult } from '../tool-integration/integrations/git-lfs/git-lfs.types.js';
import {
    createProjectFile,
    DEFAULT_PROJECT_DEFINITION,
    getProjectDefinition,
    SetProjectEditorRelease,
} from '../utils/godot.utils.js';
import { updateEditorSettings } from '../utils/godotProject/editorSettings.utils.js';
import {
    getProjectIconUrlFromParsed,
    parseGodotProjectFile,
} from '../utils/godotProject.utils.js';
import { sanitiseProjectDirectoryName } from '../utils/projectDirectoryName.utils.js';
import { writeProjectLauncherConfig } from '../utils/projectLauncherConfig.utils.js';
import { ipcSendToMainWindowSync } from '../utils.js';
import { ProjectCopyAttempt } from './project-copy.util.js';
// biome-ignore lint/style/useImportType: Required for DI constructor metadata
import { ProjectsStore } from './projects.store.js';

type CreateProjectLocation = {
    projectName: string;
    projectDirectoryName: string;
    projectPath: string;
};

type CreateProjectDestinationValidation = {
    inspection: CreateProjectDestinationInspection;
    projectRootExisted: boolean;
};

/**
 * Resolves the exact directory used by Create Project.
 *
 * @param projectName - Display name entered for the project.
 * @param defaultBasePath - Default projects directory from preferences.
 * @param overwriteProjectPath - Optional path used to choose a different parent directory.
 * @returns The trimmed name, safe directory name, and absolute project path.
 */
function resolveCreateProjectLocation(
    projectName: string,
    defaultBasePath: string,
    overwriteProjectPath?: string,
): CreateProjectLocation {
    const trimmedProjectName = projectName.trim();
    const projectDirectoryName = sanitiseProjectDirectoryName(
        trimmedProjectName.replaceAll(' ', '-'),
    );
    return {
        projectName: trimmedProjectName,
        projectDirectoryName,
        projectPath: overwriteProjectPath
            ? path.resolve(
                  path.dirname(overwriteProjectPath),
                  projectDirectoryName,
              )
            : path.resolve(defaultBasePath, projectDirectoryName),
    };
}

/**
 * Validates whether a Create Project destination can be used without changing it.
 *
 * @param projectPath - Exact final project directory to validate.
 * @param projectName - Trimmed project display name used in localised errors.
 * @returns The destination result and whether the project root existed for recovery.
 */
async function inspectCreateProjectDestination(
    projectPath: string,
    projectName: string,
): Promise<CreateProjectDestinationValidation> {
    let stat: fs.Stats;
    try {
        stat = await fs.promises.lstat(projectPath);
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
            return {
                inspection: { status: 'available' },
                projectRootExisted: false,
            };
        }
        throw error;
    }

    if (!stat.isDirectory()) {
        return {
            inspection: {
                status: 'blocked',
                error: t('createProject:errors.pathNotDirectory'),
            },
            projectRootExisted: true,
        };
    }

    const entries = await fs.promises.readdir(projectPath);
    if (entries.length > 0) {
        return {
            inspection: {
                status: 'blocked',
                error: t('createProject:errors.folderNotEmpty', {
                    name: projectName,
                }),
            },
            projectRootExisted: true,
        };
    }

    return {
        inspection: { status: 'available' },
        projectRootExisted: true,
    };
}

/**
 * Verifies that a project directory is exactly its current repository root.
 *
 * @param gitService - Typed Git command service.
 * @param projectPath - Project directory to inspect.
 * @returns Information about the verified project repository.
 */
async function requireProjectRepositoryRoot(
    gitService: GitService,
    projectPath: string,
): Promise<GitRepositoryInfo> {
    const inspection = await gitService.inspectRepository(projectPath);
    if (
        inspection.status !== 'inside-work-tree' ||
        !inspection.isProjectRoot ||
        inspection.kind !== 'standard'
    ) {
        throw new Error(t('createProject:errors.failedGitInit'));
    }
    return {
        root: inspection.root,
        isProjectRoot: inspection.isProjectRoot,
        kind: inspection.kind,
    };
}

/**
 * Records the directly contained top-level entry created for one project path.
 *
 * @param entries - Attempt-owned top-level entry names.
 * @param projectPath - Exact project root.
 * @param createdPath - File or directory created by the attempt.
 */
function recordCreatedEntry(
    entries: Set<string>,
    projectPath: string,
    createdPath: string,
): void {
    const relativePath = path.relative(projectPath, createdPath);
    if (
        !relativePath ||
        path.isAbsolute(relativePath) ||
        relativePath === '..' ||
        relativePath.startsWith(`..${path.sep}`)
    ) {
        throw new Error('Invalid project recovery target');
    }
    entries.add(relativePath.split(path.sep)[0]);
}

/**
 * Restores a failed project attempt without inspecting or changing its parent.
 *
 * @param projectPath - Exact project root.
 * @param rootExisted - Whether the user supplied an existing empty root.
 * @param entries - Attempt-owned top-level entry names.
 * @returns Whether recovery completed without an error.
 */
async function recoverProjectAttempt(
    projectPath: string,
    rootExisted: boolean,
    entries: ReadonlySet<string>,
): Promise<boolean> {
    try {
        if (!rootExisted) {
            await fs.promises.rm(projectPath, { recursive: true, force: true });
            return true;
        }

        for (const entry of entries) {
            const target = path.resolve(projectPath, entry);
            if (path.dirname(target) !== projectPath) {
                return false;
            }
            await fs.promises.rm(target, { recursive: true, force: true });
        }
        return true;
    } catch {
        return false;
    }
}

/**
 * Maps an internal Git LFS result to the shared project setup contract.
 *
 * @param result - Internal Git LFS configuration result.
 * @param recovery - Recovery state for the failed attempt.
 * @returns Renderer-safe Git LFS setup outcome.
 */
function toGitLfsSetupOutcome(
    result: Exclude<GitLfsConfigurationResult, { status: 'configured' }>,
    recovery: ProjectGitLfsRecovery,
): ProjectGitLfsSetupOutcome {
    return result.status === 'unavailable'
        ? { status: 'unavailable', recovery }
        : { ...result, recovery };
}

/**
 * Selects the translated error for one Git LFS configuration result.
 *
 * @param result - Internal Git LFS configuration result.
 * @returns Localised setup failure message.
 */
function getGitLfsFailureMessage(
    result: Exclude<GitLfsConfigurationResult, { status: 'configured' }>,
): string {
    if (result.status === 'unavailable') {
        return t('createProject:errors.gitLfsUnavailable');
    }
    if (result.stage === 'install') {
        return t('createProject:errors.failedGitLfsInstall');
    }
    if (result.stage === 'track') {
        return t('createProject:errors.failedGitLfsTrack');
    }
    return t('createProject:errors.failedGitLfsVerify');
}

/** Owns the transactional Create Project workflow. */
@Injectable()
export class ProjectCreationService {
    private copyJob?: {
        id: string;
        controller: AbortController;
        canCancel: boolean;
        files: number;
    };

    /** Cancels one active creation while its copy phase is cancellable.
     * @param jobId - Captured renderer job identifier.
     */
    cancelCreateProjectCopy(jobId: string): boolean {
        if (this.copyJob?.id !== jobId || !this.copyJob.canCancel) return false;
        this.copyJob.controller.abort(new Error('cancelled'));
        return true;
    }

    /** Publishes progress without making transport delivery a creation requirement.
     * @param files - Updated copied count, or undefined to retain it.
     * @param canCancel - Whether cancellation is still safe.
     * @param stage - Operation currently running.
     */
    private reportCopy(
        files?: number,
        canCancel = true,
        stage: 'copying' | 'git' | 'configuring' = 'copying',
    ): void {
        if (!this.copyJob) return;
        this.copyJob.canCancel = canCancel;
        if (files !== undefined) this.copyJob.files = files;
        try {
            ipcSendToMainWindowSync('project-copy-progress', {
                jobId: this.copyJob.id,
                files: this.copyJob.files,
                stage,
                canCancel,
            });
        } catch {
            /* A closed renderer does not invalidate filesystem recovery. */
        }
    }

    /** Creates from a template or captured existing-project source.
     * @param projectName - New display name.
     * @param release - Selected editor.
     * @param renderer - Selected renderer.
     * @param codeEditorId - Selected integration.
     * @param withGit - Git choice.
     * @param overwriteProjectPath - Destination choice.
     * @param gitOptions - Git options.
     * @param parentRepositoryConsent - Accepted enclosing repository.
     * @param source - Optional copy request.
     */
    async createProject(
        projectName: string,
        release: InstalledRelease,
        renderer: RendererType[5],
        codeEditorId: CodeEditorId | null,
        withGit: boolean,
        overwriteProjectPath?: string,
        gitOptions?: CreateProjectGitOptions,
        parentRepositoryConsent?: CreateProjectParentRepositoryConsent,
        source?: CreateProjectSource,
    ): Promise<CreateProjectResult> {
        if (!source)
            return this.createProjectAttempt(
                projectName,
                release,
                renderer,
                codeEditorId,
                withGit,
                overwriteProjectPath,
                gitOptions,
                parentRepositoryConsent,
            );
        if (
            this.copyJob ||
            !source.jobId ||
            typeof source.projectPath !== 'string'
        )
            return {
                success: false,
                error: t('createProject:duplicate.errors.busy'),
            };
        this.copyJob = {
            id: source.jobId,
            controller: new AbortController(),
            canCancel: true,
            files: 0,
        };
        this.reportCopy(0);
        try {
            return await this.createProjectAttempt(
                projectName,
                release,
                renderer,
                codeEditorId,
                withGit,
                overwriteProjectPath,
                gitOptions,
                parentRepositoryConsent,
                source,
            );
        } catch {
            return {
                success: false,
                error: t('createProject:duplicate.errors.unsupportedSource'),
            };
        } finally {
            this.copyJob = undefined;
        }
    }

    /**
     * Creates the project creation service.
     *
     * @param codeEditors - Code editor integration facade.
     * @param git - Guarded Git command service.
     * @param gitLfs - Guarded Git LFS service.
     * @param store - Canonical project persistence store.
     * @param installedEditors - Registered editor versions and executable paths.
     */
    constructor(
        private readonly codeEditors: CodeEditorIntegrationService,
        private readonly git: GitService,
        private readonly gitLfs: GitLfsService,
        private readonly store: ProjectsStore,
        private readonly installedEditors: InstalledEditorService,
    ) {}

    /**
     * Inspects the exact planned Create Project path for an enclosing repository.
     *
     * @param projectName - Display name for the new project.
     * @param overwriteProjectPath - Optional path used to choose the project parent directory.
     * @returns The repository inspection for the final sanitised project path.
     */
    async inspectCreateProjectRepository(
        projectName: string,
        overwriteProjectPath?: string,
    ): Promise<GitRepositoryInspection> {
        const { projects_location: projectDir } = await getUserPreferences();
        const { projectPath } = resolveCreateProjectLocation(
            projectName,
            projectDir,
            overwriteProjectPath,
        );
        return this.git.inspectRepository(projectPath);
    }

    /**
     * Inspects whether the exact planned Create Project directory can be used.
     *
     * @param projectName - Display name for the new project.
     * @param overwriteProjectPath - Optional path used to choose the project parent directory.
     * @returns Whether the final sanitised project path is available.
     */
    async inspectCreateProjectDestination(
        projectName: string,
        overwriteProjectPath?: string,
    ): Promise<CreateProjectDestinationInspection> {
        try {
            const { projects_location: projectDir } =
                await getUserPreferences();
            const location = resolveCreateProjectLocation(
                projectName,
                projectDir,
                overwriteProjectPath,
            );
            const { inspection } = await inspectCreateProjectDestination(
                location.projectPath,
                location.projectName,
            );
            return inspection;
        } catch {
            return {
                status: 'blocked',
                error: t('createProject:destination.checkFailed'),
            };
        }
    }

    /**
     * Creates a project and configures its selected editor integrations.
     *
     * @param projectName - Display name for the new project.
     * @param release - Editor release that determines new project defaults. Copies retain their source editor and settings.
     * @param renderer - Renderer selected for the project.
     * @param codeEditorId - Optional code editor integration to apply.
     * @param withGit - Whether to initialise Git when it is available.
     * @param overwriteProjectPath - Optional path used to choose the project parent directory.
     * @param gitOptions - Optional initial commit, identity, and Git LFS setup choice.
     * @param parentRepositoryConsent - Exact parent repository accepted for this submission.
     * @param source - Optional source copy request.
     * @returns The project creation result.
     */
    private async createProjectAttempt(
        projectName: string,
        release: InstalledRelease,
        renderer: RendererType[5],
        codeEditorId: CodeEditorId | null,
        withGit: boolean,
        overwriteProjectPath?: string,
        gitOptions?: CreateProjectGitOptions,
        parentRepositoryConsent?: CreateProjectParentRepositoryConsent,
        source?: CreateProjectSource,
    ): Promise<CreateProjectResult> {
        let original: ProjectDetails | undefined;
        if (source) {
            original = (await this.store.list()).find(
                (project) => project.path === source.projectPath,
            );
            if (!original)
                return {
                    success: false,
                    error: t(
                        'createProject:duplicate.errors.unsupportedSource',
                    ),
                };
            const sourceRelease = original.release;
            const matchingEditor = (
                await this.installedEditors.getInstalledEditors()
            ).find(
                (candidate) =>
                    candidate.version === sourceRelease.version &&
                    candidate.mono === sourceRelease.mono &&
                    (candidate.source ?? 'official') ===
                        (sourceRelease.source ?? 'official') &&
                    candidate.valid !== false &&
                    Boolean(candidate.editor_path),
            );
            if (!matchingEditor)
                return {
                    success: false,
                    error: t(
                        'createProject:duplicate.matchingEditorUnavailable',
                    ),
                };
            release = matchingEditor;
            renderer = original.renderer as RendererType[5];
        }
        let gitSetup: ProjectGitSetupOutcome = { status: 'not-requested' };
        let gitLfsSetup: ProjectGitLfsSetupOutcome = {
            status: 'not-requested',
        };
        let gitLfsRequested = gitOptions?.gitLfs !== undefined;
        let requestedGitLfsPolicy = gitOptions?.gitLfs?.trackingPolicy;
        let validatedGitLfsPolicy: GitLfsTrackingPolicy | null = null;
        if (codeEditorId) {
            try {
                await this.codeEditors.assertIntegrationSelectable(
                    codeEditorId,
                );
            } catch (error) {
                return {
                    success: false,
                    error:
                        error instanceof Error ? error.message : String(error),
                };
            }
        }

        if (gitLfsRequested && !withGit) {
            return {
                success: false,
                error: t('createProject:errors.gitLfsRequiresGit'),
                gitLfsSetup: {
                    status: 'failed',
                    stage: 'verify',
                    recovery: 'not-required',
                },
            };
        }

        if (withGit && !(await this.git.exists())) {
            if (gitLfsRequested) {
                return {
                    success: false,
                    error: t('createProject:errors.gitLfsRequiresGit'),
                    gitSetup: { status: 'git-unavailable' },
                    gitLfsSetup: {
                        status: 'failed',
                        stage: 'verify',
                        recovery: 'not-required',
                    },
                };
            }
            logger.warn(
                'Create Project with Git, but Git is not installed. Setting withGit to false',
            );
            withGit = false;
            gitSetup = { status: 'git-unavailable' };
        }

        const { projects_location: projectDir, install_location: installDir } =
            await getUserPreferences();
        logger.info(overwriteProjectPath);
        const location = resolveCreateProjectLocation(
            projectName,
            projectDir,
            overwriteProjectPath,
        );
        projectName = location.projectName;
        const { projectDirectoryName, projectPath } = location;
        const destinationValidation = await inspectCreateProjectDestination(
            projectPath,
            projectName,
        );
        const { inspection: destinationInspection, projectRootExisted } =
            destinationValidation;
        if (destinationInspection.status === 'blocked') {
            return {
                success: false,
                error: destinationInspection.error,
            };
        }
        const repositoryInspection =
            await this.git.inspectRepository(projectPath);
        const enclosingRepository =
            repositoryInspection.status === 'inside-work-tree' &&
            !repositoryInspection.isProjectRoot
                ? repositoryInspection
                : null;
        if (parentRepositoryConsent) {
            if (
                !enclosingRepository ||
                enclosingRepository.root !== parentRepositoryConsent.root
            ) {
                return {
                    success: false,
                    error: t(
                        'createProject:errors.parentRepositoryContextChanged',
                    ),
                };
            }
            gitSetup = {
                status: 'existing-repository',
                root: enclosingRepository.root,
                isProjectRoot: false,
                kind: enclosingRepository.kind,
            };
            gitOptions = undefined;
            gitLfsRequested = false;
            requestedGitLfsPolicy = undefined;
        } else if (enclosingRepository) {
            return {
                success: false,
                parentRepositoryConfirmation: enclosingRepository,
            };
        }

        if (gitLfsRequested) {
            if (!this.gitLfs.supportsTrackingPolicy(requestedGitLfsPolicy)) {
                return {
                    success: false,
                    error: t('createProject:errors.failedGitLfsVerify'),
                    gitLfsSetup: {
                        status: 'failed',
                        stage: 'verify',
                        recovery: 'not-required',
                    },
                };
            }
            validatedGitLfsPolicy = requestedGitLfsPolicy;
            if (!(await this.gitLfs.isAvailable())) {
                return {
                    success: false,
                    error: t('createProject:errors.gitLfsUnavailable'),
                    gitLfsSetup: {
                        status: 'unavailable',
                        recovery: 'not-required',
                    },
                };
            }
            const inspection = await this.git.inspectRepository(projectPath);
            if (inspection.status === 'inside-work-tree') {
                return {
                    success: false,
                    error: t('createProject:errors.gitLfsExistingRepository'),
                    gitSetup: {
                        status: 'existing-repository',
                        root: inspection.root,
                        isProjectRoot: inspection.isProjectRoot,
                        kind: inspection.kind,
                    },
                    gitLfsSetup: {
                        status: 'failed',
                        stage: 'verify',
                        recovery: 'not-required',
                    },
                };
            }
            if (inspection.status !== 'not-a-repository') {
                return {
                    success: false,
                    error: t('createProject:errors.failedGitLfsVerify'),
                    gitLfsSetup: {
                        status: 'failed',
                        stage: 'verify',
                        recovery: 'not-required',
                    },
                };
            }
        }

        // get the editor version, make sure it's a number and greater than the minimum version
        const version = release.version_number;
        if (!version || Number.isNaN(version) || version < MIN_VERSION) {
            return {
                success: false,
                error: t('createProject:errors.invalidEditorVersion', {
                    version: version.toString(),
                }),
            };
        }

        const assetsDir = getAssetPath();
        const templatesDir = path.resolve(assetsDir, TEMPLATE_DIR_NAME);
        const projectResDir = path.resolve(
            assetsDir,
            PROJECT_RESOURCES_DIRNAME,
        );

        // get the project definition
        const config = getProjectDefinition(
            version,
            DEFAULT_PROJECT_DEFINITION,
        );

        if (!config) {
            return {
                success: false,
                error: t('createProject:errors.failedProjectDefinition', {
                    version: version.toString(),
                }),
            };
        }

        const createdEntries = new Set<string>();
        let copyAttempt: ProjectCopyAttempt | undefined;
        const projectEditorPath = path.resolve(
            installDir,
            EDITOR_CONFIG_DIRNAME,
            projectDirectoryName,
        );
        if (source) {
            const projects = await this.store.list();
            if (
                !original ||
                projects.some(
                    (project) =>
                        project.name.trim().toLowerCase() ===
                        projectName.toLowerCase(),
                ) ||
                projectRootExisted
            )
                return {
                    success: false,
                    error: t(
                        'createProject:duplicate.errors.destinationConflict',
                    ),
                };
            const job = this.copyJob;
            if (!job)
                return {
                    success: false,
                    error: t('createProject:duplicate.errors.busy'),
                };
            copyAttempt = new ProjectCopyAttempt(
                original,
                source,
                job.controller.signal,
                (files) => this.reportCopy(files),
            );
        }
        let retainedCopyPaths: string[] = [];
        /** Restores only unchanged paths owned by this creation attempt. */
        const recover = async (): Promise<boolean> => {
            if (!copyAttempt)
                return recoverProjectAttempt(
                    projectPath,
                    projectRootExisted,
                    createdEntries,
                );
            retainedCopyPaths = await copyAttempt.cleanup();
            return retainedCopyPaths.length === 0;
        };

        try {
            // create project file
            let projectFile: string;

            try {
                if (copyAttempt) {
                    await copyAttempt.prepare(
                        projectPath,
                        projectEditorPath,
                        projectName,
                    );
                    const latest = (await this.store.list()).find(
                        ({ path }) => path === original?.path,
                    );
                    if (
                        !latest ||
                        latest.editor_settings_file !==
                            original?.editor_settings_file ||
                        !isDeepStrictEqual(
                            latest.codeEditorLspAssignment,
                            original?.codeEditorLspAssignment,
                        )
                    )
                        throw new Error('sourceChanged');
                    projectFile = copyAttempt.projectFile;
                } else
                    projectFile = await createProjectFile(
                        templatesDir,
                        config.configVersion,
                        release,
                        projectName,
                        renderer,
                    );
            } catch (e) {
                if (copyAttempt) throw e;
                return {
                    success: false,
                    error: t('createProject:errors.failedCreateFile', {
                        error: String(e),
                    }),
                };
            }
            const parsedProjectFile = parseGodotProjectFile(projectFile);

            if (copyAttempt) await copyAttempt.install(projectPath);
            else await fs.promises.mkdir(projectPath, { recursive: true });
            // write project file
            recordCreatedEntry(
                createdEntries,
                projectPath,
                path.resolve(projectPath, config.projectFilename),
            );
            if (!copyAttempt)
                await fs.promises.writeFile(
                    path.resolve(projectPath, config.projectFilename),
                    projectFile,
                );

            // move resources
            for (const resource of copyAttempt ? [] : config.resources) {
                const src = path.resolve(projectResDir, resource.src);
                const dst = path.resolve(projectPath, resource.dst);
                const dstDir = path.dirname(
                    path.resolve(projectPath, resource.dst),
                );

                if (!fs.existsSync(src)) {
                    logger.error('Resource not found', src);
                    continue;
                }
                if (!fs.existsSync(dstDir)) {
                    await fs.promises.mkdir(dstDir, { recursive: true });
                }

                recordCreatedEntry(createdEntries, projectPath, dst);
                await fs.promises.copyFile(src, dst);
            }

            recordCreatedEntry(
                createdEntries,
                projectPath,
                path.resolve(projectPath, '.godotlauncher'),
            );
            await writeProjectLauncherConfig(projectPath, {
                release,
                projectName,
                launcherVersion: app.getVersion(),
            });

            recordCreatedEntry(
                createdEntries,
                projectPath,
                path.resolve(projectPath, '.gitignore'),
            );
            if (
                !copyAttempt ||
                !fs.existsSync(path.resolve(projectPath, '.gitignore'))
            )
                await fs.promises.copyFile(
                    path.resolve(projectResDir, 'default_gitignore'),
                    path.resolve(projectPath, '.gitignore'),
                );
            recordCreatedEntry(
                createdEntries,
                projectPath,
                path.resolve(projectPath, '.gitattributes'),
            );
            if (
                !copyAttempt ||
                !fs.existsSync(path.resolve(projectPath, '.gitattributes'))
            )
                await fs.promises.copyFile(
                    path.resolve(projectResDir, 'default-gitattributes'),
                    path.resolve(projectPath, '.gitattributes'),
                );

            if (copyAttempt) {
                for (const filename of [
                    '.godotlauncher',
                    '.gitignore',
                    '.gitattributes',
                ])
                    await copyAttempt.record(path.join(projectPath, filename));
                copyAttempt.signal.throwIfAborted();
                this.reportCopy(
                    undefined,
                    false,
                    withGit && !parentRepositoryConsent ? 'git' : 'configuring',
                );
            }

            // Initialize only when the project is not already covered by a work tree.
            if (withGit) {
                let inspection =
                    enclosingRepository ??
                    (await this.git.inspectRepository(projectPath));
                if (inspection.status === 'inspection-failed') {
                    throw new Error(t('createProject:errors.failedGitInit'));
                }
                if (inspection.status === 'git-unavailable') {
                    withGit = false;
                    gitSetup = { status: 'git-unavailable' };
                } else if (inspection.status === 'inside-work-tree') {
                    gitSetup = {
                        status: 'existing-repository',
                        root: inspection.root,
                        isProjectRoot: inspection.isProjectRoot,
                        kind: inspection.kind,
                    };
                } else {
                    recordCreatedEntry(
                        createdEntries,
                        projectPath,
                        path.resolve(projectPath, '.git'),
                    );
                    if (!(await this.git.init(projectPath))) {
                        inspection =
                            await this.git.inspectRepository(projectPath);
                        if (inspection.status === 'inside-work-tree') {
                            gitSetup = {
                                status: 'existing-repository',
                                root: inspection.root,
                                isProjectRoot: inspection.isProjectRoot,
                                kind: inspection.kind,
                            };
                        } else {
                            throw new Error(
                                t('createProject:errors.failedGitInit'),
                            );
                        }
                    } else {
                        const repository = await requireProjectRepositoryRoot(
                            this.git,
                            projectPath,
                        );
                        gitSetup = {
                            status: 'initialized',
                            ...repository,
                        };
                    }
                }

                if (gitLfsRequested && gitSetup.status !== 'initialized') {
                    const recovered = await recover();
                    return {
                        success: false,
                        projectPath: recovered ? undefined : projectPath,
                        error: recovered
                            ? t('createProject:errors.gitLfsExistingRepository')
                            : t('createProject:errors.failedProjectRecovery', {
                                  path: projectPath,
                              }),
                        gitSetup,
                        gitLfsSetup: {
                            status: 'failed',
                            stage: 'verify',
                            recovery: recovered ? 'completed' : 'failed',
                        },
                    };
                }

                if (gitSetup.status === 'initialized') {
                    if (validatedGitLfsPolicy) {
                        const lfsResult =
                            await this.gitLfs.configureProjectRepository(
                                projectPath,
                                validatedGitLfsPolicy,
                            );
                        if (lfsResult.status !== 'configured') {
                            const recovered = await recover();
                            const recovery = recovered ? 'completed' : 'failed';
                            return {
                                success: false,
                                projectPath: recovered
                                    ? undefined
                                    : projectPath,
                                error: recovered
                                    ? getGitLfsFailureMessage(lfsResult)
                                    : t(
                                          'createProject:errors.failedProjectRecovery',
                                          { path: projectPath },
                                      ),
                                gitSetup,
                                gitLfsSetup: toGitLfsSetupOutcome(
                                    lfsResult,
                                    recovery,
                                ),
                            };
                        }
                        gitLfsSetup = lfsResult;
                    }
                    if (!(await this.git.renameBranch(projectPath))) {
                        throw new Error(
                            t('createProject:errors.failedGitBranch'),
                        );
                    }

                    const resolvedGitOptions = gitOptions ?? {
                        initialCommit: 'create',
                    };
                    if (resolvedGitOptions.initialCommit === 'create') {
                        if (resolvedGitOptions.identity) {
                            const name =
                                resolvedGitOptions.identity.name.trim();
                            const email =
                                resolvedGitOptions.identity.email.trim();
                            const { scope } = resolvedGitOptions.identity;
                            if (
                                !name ||
                                !email ||
                                (scope !== 'repository' && scope !== 'global')
                            ) {
                                throw new Error(
                                    t(
                                        'createProject:errors.invalidGitIdentity',
                                    ),
                                );
                            }
                            await requireProjectRepositoryRoot(
                                this.git,
                                projectPath,
                            );
                            if (
                                !(await this.git.setIdentity(
                                    name,
                                    email,
                                    scope,
                                    projectPath,
                                ))
                            ) {
                                throw new Error(
                                    t('createProject:errors.failedGitIdentity'),
                                );
                            }
                        }

                        if (!(await this.git.addAndCommit(projectPath))) {
                            throw new Error(
                                t('createProject:errors.failedGitCommit'),
                            );
                        }
                    }
                }
            }

            if (copyAttempt) this.reportCopy(undefined, false, 'configuring');

            // Configure the editor only after all requested repository setup succeeds.
            if (copyAttempt) {
                if (gitSetup.status === 'initialized') {
                    await copyAttempt.record(path.join(projectPath, '.git'));
                    await copyAttempt.record(
                        path.join(projectPath, '.gitattributes'),
                    );
                }
                await fs.promises.mkdir(path.dirname(projectEditorPath), {
                    recursive: true,
                });
                await fs.promises.mkdir(projectEditorPath);
                await copyAttempt.record(projectEditorPath);
            }
            const launch_path = await SetProjectEditorRelease(
                projectEditorPath,
                release,
            );

            let editorSettingsPath = path.resolve(
                path.dirname(launch_path),
                'editor_data',
                config.editorConfigFilename(release.version_number),
            );

            if (copyAttempt?.sourceSettings !== undefined) {
                await fs.promises.mkdir(path.dirname(editorSettingsPath), {
                    recursive: true,
                });
                await fs.promises.writeFile(
                    editorSettingsPath,
                    copyAttempt.sourceSettings,
                    { flag: 'wx' },
                );
                await updateEditorSettings(editorSettingsPath, {
                    textEditor: { enabled: false, execPath: '', execFlags: '' },
                    dotnet: null,
                });
            }
            if (copyAttempt) await copyAttempt.record(projectEditorPath);
            if (codeEditorId) {
                const applied = await this.codeEditors.applyToProject(
                    codeEditorId,
                    {
                        projectPath,
                        godotLaunchPath: launch_path,
                        godotVersion: release.version_number,
                        mono: release.mono,
                        editorSettingsFile: editorSettingsPath,
                        editorSettingsFilename: config.editorConfigFilename(
                            release.version_number,
                        ),
                        editorSettingsFormat: config.editorConfigFormat,
                    },
                );
                editorSettingsPath = applied.editorSettingsFile;
            }

            if (copyAttempt) {
                // Keep the copied workspace snapshot: integration may merge files that another process also edits.
                await copyAttempt.record(projectEditorPath);
            }
            // setup the editor location for settings
            const result: CreateProjectResult = {
                success: true,
                projectPath,
                gitSetup,
                gitLfsSetup,
                projectDetails: {
                    name: projectName,
                    version: release.version,
                    version_number: release.version_number,
                    icon_path: getProjectIconUrlFromParsed(
                        projectPath,
                        parsedProjectFile,
                    ),
                    added_at: new Date(),
                    last_opened: null,
                    is_new: true,
                    launch_path: launch_path,
                    editor_settings_path: path.dirname(editorSettingsPath),
                    editor_settings_file: editorSettingsPath,
                    path: projectPath,
                    release,
                    renderer,
                    config_version: config.configVersion,
                    codeEditorId,
                    withGit,
                    valid: true,
                },
            };

            // add project to list
            const projectDetails = result.projectDetails;
            if (!projectDetails) {
                throw new Error('Missing project details after creation');
            }
            await this.store.put(projectDetails);
            if (copyAttempt)
                result.recoveryPaths = await copyAttempt.cleanup(true);
            return result;
        } catch (error) {
            const recovered = await recover();
            if (copyAttempt) {
                const reason =
                    error instanceof Error
                        ? error.message
                        : 'unsupportedSource';
                const keys = [
                    'cancelled',
                    'destinationConflict',
                    'overlappingPaths',
                    'unsupportedSource',
                    'unresolvedLfs',
                    'sourceChanged',
                    'settingsUnreadable',
                    'savePathUnsupported',
                ];
                return {
                    success: false,
                    projectPath: recovered ? undefined : projectPath,
                    error: recovered
                        ? t(
                              `createProject:duplicate.errors.${keys.includes(reason) ? reason : 'failed'}`,
                          ) +
                          (error instanceof Error &&
                          typeof error.cause === 'string'
                              ? ` (${error.cause})`
                              : '')
                        : t('createProject:duplicate.errors.recovery', {
                              paths: retainedCopyPaths.join(', '),
                          }),
                };
            }
            if (gitLfsRequested && gitLfsSetup.status === 'not-requested') {
                return {
                    success: false,
                    projectPath: recovered ? undefined : projectPath,
                    error: recovered
                        ? (error as Error).message
                        : t('createProject:errors.failedProjectRecovery', {
                              path: projectPath,
                          }),
                    gitSetup,
                    gitLfsSetup: {
                        status: 'failed',
                        stage: 'verify',
                        recovery: recovered ? 'completed' : 'failed',
                    },
                };
            }
            return {
                success: false,
                error: (error as Error).message,
            };
        }
    }
}
