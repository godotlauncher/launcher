import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { OnModuleDestroy } from '@mariodebono/di';
import { Injectable } from '@mariodebono/di';
import type {
    CancelRemoteProjectImportResult,
    GitIdentity,
    InitialiseRemoteProjectSubmodulesResult,
    RemoteProjectImportFailureReason,
    RemoteProjectImportProgressStage,
    RemoteProjectImportRequest,
    RemoteProjectImportResult,
    RemoteProjectSubmoduleActivity,
    ResolveRemoteProjectCloneAction,
    ResolveRemoteProjectCloneResult,
    SetRemoteProjectGitIdentityResult,
} from '@shared/contracts';
import logger from 'electron-log';
// biome-ignore lint/style/useImportType: Required for DI constructor metadata
import { RepositoryHostingService } from '../app-integrations/repository-hosting.service.js';
// biome-ignore lint/style/useImportType: Required for DI constructor metadata
import { GitService } from '../tool-integration/integrations/git/git.service.js';
// biome-ignore lint/style/useImportType: Required for DI constructor metadata
import { GitCloneService } from '../tool-integration/integrations/git/git-clone.service.js';
import type { GitCloneResult } from '../tool-integration/integrations/git/git-clone.types.js';
import { GitIdentitySchema } from '../tool-integration/integrations/git/git-identity.schema.js';
// biome-ignore lint/style/useImportType: Required for DI constructor metadata
import { GitSubmoduleService } from '../tool-integration/integrations/git/git-submodule.service.js';
import type { GitSubmoduleActivity } from '../tool-integration/integrations/git/git-submodule.types.js';
// biome-ignore lint/style/useImportType: Required for DI constructor metadata
import { PublicGitSourceService } from '../tool-integration/integrations/git/public-git-source.service.js';
import { sanitiseProjectDirectoryName } from '../utils/projectDirectoryName.utils.js';
// biome-ignore lint/style/useImportType: Required for DI constructor metadata
import { ProjectDiscoveryService } from './project-discovery.service.js';
// biome-ignore lint/style/useImportType: Required for DI constructor metadata
import { ProjectRemoteImportProgressService } from './project-remote-import-progress.service.js';

type ActiveRemoteImport = {
    id: string;
    controller: AbortController;
    stage: RemoteProjectImportProgressStage;
};

type PreparedDestination = {
    finalPath: string;
    temporaryPath: string;
    supportPath: string;
    createdParents: CreatedParent[];
};

type CreatedParent = {
    path: string;
    canonicalPath: string;
    device: bigint;
    inode: bigint;
};

type RecoverableClone = {
    path: string;
    device: number | bigint;
    inode: number | bigint;
    createdParents: CreatedParent[];
};

class RemoteImportFailure extends Error {
    /**
     * Creates one safe clone transaction failure.
     *
     * @param reason - Renderer-safe failure classification.
     */
    constructor(readonly reason: RemoteProjectImportFailureReason) {
        super(`Remote project import failed: ${reason}`);
        this.name = 'RemoteImportFailure';
    }
}

@Injectable()
export class ProjectRemoteImportService implements OnModuleDestroy {
    private active: ActiveRemoteImport | null = null;
    private deletingClone = false;
    private readonly recoverableClones = new Map<string, RecoverableClone>();

    /**
     * Creates the remote clone transaction service.
     *
     * @param git - Guarded short Git command service.
     * @param cloneService - Cancellable streaming Git clone service.
     * @param submodules - Validated anonymous public submodule service.
     * @param publicSources - Anonymous public source policy.
     * @param repositoryHosting - Connected repository selection boundary.
     * @param discovery - Bounded cloned-repository project discovery.
     * @param progress - Renderer progress publisher.
     */
    constructor(
        private readonly git: GitService,
        private readonly cloneService: GitCloneService,
        private readonly submodules: GitSubmoduleService,
        private readonly publicSources: PublicGitSourceService,
        private readonly repositoryHosting: RepositoryHostingService,
        private readonly discovery: ProjectDiscoveryService,
        private readonly progress: ProjectRemoteImportProgressService,
    ) {}

    /** Cancels an active clone during application shutdown. */
    onModuleDestroy(): void {
        this.active?.controller.abort('shutdown');
        this.active = null;
        this.recoverableClones.clear();
    }

    /**
     * Clones a remote repository and discovers its Godot projects.
     *
     * @param request - Renderer-safe source and destination request.
     * @returns The completed clone path or a typed failure.
     */
    async importRemoteProject(
        request: RemoteProjectImportRequest,
    ): Promise<RemoteProjectImportResult> {
        if (this.active || this.deletingClone) {
            return { ok: false, jobId: null, reason: 'already-running' };
        }
        if (!isValidRequest(request)) {
            return { ok: false, jobId: null, reason: 'invalid-request' };
        }

        this.recoverableClones.clear();
        const job: ActiveRemoteImport = {
            id: randomUUID(),
            controller: new AbortController(),
            stage: 'preparing',
        };
        this.active = job;
        logger.info('Remote project import started', {
            event: 'remote_project_import_started',
            jobId: job.id,
            source: request.source,
        });
        this.publish(job, 'preparing', false);
        const createdParents: CreatedParent[] = [];
        let result: RemoteProjectImportResult;
        try {
            result = await this.run(job, request, createdParents);
        } catch (error) {
            result = {
                ok: false,
                jobId: job.id,
                reason: job.controller.signal.aborted
                    ? 'cancelled'
                    : error instanceof RemoteImportFailure
                      ? error.reason
                      : 'clone-failed',
            };
        } finally {
            await removeCreatedParents(createdParents);
        }
        if (result.ok) {
            logger.info('Remote project import completed', {
                event: 'remote_project_import_completed',
                jobId: job.id,
                projectCount: result.projects.length,
                source: request.source,
            });
        } else {
            logger.warn('Remote project import failed', {
                event: 'remote_project_import_failed',
                jobId: job.id,
                reason: result.reason,
                source: request.source,
            });
        }
        this.publish(
            job,
            result.ok
                ? 'complete'
                : result.reason === 'cancelled'
                  ? 'cancelled'
                  : 'error',
            false,
            undefined,
            result,
        );
        if (this.active === job) {
            this.active = null;
        }
        return result;
    }

    /**
     * Cancels the active clone job when it is still cancellable.
     *
     * @param jobId - Exact process-local clone job ID.
     * @returns The cancellation state.
     */
    async cancelRemoteProjectImport(
        jobId: string,
    ): Promise<CancelRemoteProjectImportResult> {
        const job = this.active;
        if (!job || job.id !== jobId) {
            return { jobId, status: 'not-found' };
        }
        if (
            job.stage !== 'cloning' &&
            job.stage !== 'discovering-projects' &&
            job.stage !== 'validating-submodules' &&
            job.stage !== 'initialising-submodules' &&
            job.stage !== 'cancelling'
        ) {
            return { jobId, status: 'not-cancellable' };
        }
        if (job.stage !== 'cancelling') {
            this.publish(job, 'cancelling', false);
            job.controller.abort('cancelled');
        }
        return { jobId, status: 'cancelling' };
    }

    /**
     * Keeps or deletes the exact final clone created by one import job.
     *
     * @param jobId - Exact process-local clone job ID.
     * @param action - Whether to retain the clone or delete it.
     * @returns The guarded clone resolution result.
     */
    async resolveRemoteProjectClone(
        jobId: string,
        action: ResolveRemoteProjectCloneAction,
    ): Promise<ResolveRemoteProjectCloneResult> {
        if (this.active?.id === jobId || this.deletingClone) {
            return { jobId, status: 'busy' };
        }
        const clone = this.recoverableClones.get(jobId);
        if (!clone || (action !== 'keep' && action !== 'delete')) {
            return { jobId, status: 'not-found' };
        }
        if (action === 'keep') {
            this.recoverableClones.delete(jobId);
            return { jobId, status: 'kept' };
        }

        this.deletingClone = true;
        try {
            let current: Awaited<ReturnType<typeof fs.lstat>>;
            try {
                current = await fs.lstat(clone.path);
            } catch {
                this.recoverableClones.delete(jobId);
                return { jobId, status: 'not-found' };
            }
            if (
                !current.isDirectory() ||
                current.isSymbolicLink() ||
                current.dev !== clone.device ||
                current.ino !== clone.inode
            ) {
                this.recoverableClones.delete(jobId);
                return { jobId, status: 'changed' };
            }
            try {
                await fs.rm(clone.path, { recursive: true, force: true });
            } catch {
                return { jobId, status: 'delete-failed' };
            }
            this.recoverableClones.delete(jobId);
            await removeCreatedParents(clone.createdParents);
            return { jobId, status: 'deleted' };
        } finally {
            this.deletingClone = false;
        }
    }

    /**
     * Sets repository-scoped Git identity for an unchanged final clone.
     *
     * @param jobId - Exact import job that owns the completed clone.
     * @param identity - Complete Git identity supplied by the renderer.
     * @returns A renderer-safe configuration result.
     */
    async setRemoteProjectGitIdentity(
        jobId: string,
        identity: GitIdentity,
    ): Promise<SetRemoteProjectGitIdentityResult> {
        if (this.active?.id === jobId) {
            return { jobId, status: 'busy' };
        }
        const parsed = GitIdentitySchema.safeParse(identity);
        if (!parsed.success) {
            return { jobId, status: 'invalid-identity' };
        }

        const clone = this.recoverableClones.get(jobId);
        if (!clone) {
            return { jobId, status: 'not-found' };
        }
        let current: Awaited<ReturnType<typeof fs.lstat>>;
        try {
            current = await fs.lstat(clone.path);
        } catch {
            return { jobId, status: 'changed' };
        }
        if (
            !current.isDirectory() ||
            current.isSymbolicLink() ||
            current.dev !== clone.device ||
            current.ino !== clone.inode
        ) {
            return { jobId, status: 'changed' };
        }

        const inspection = await this.git.inspectRepository(clone.path);
        if (inspection.status === 'git-unavailable') {
            return { jobId, status: 'git-unavailable' };
        }
        if (
            inspection.status !== 'inside-work-tree' ||
            !inspection.isProjectRoot ||
            inspection.kind !== 'standard'
        ) {
            return { jobId, status: 'repository-unavailable' };
        }

        const configured = await this.git.setIdentity(
            parsed.data.name,
            parsed.data.email,
            'repository',
            clone.path,
        );
        return { jobId, status: configured ? 'configured' : 'update-failed' };
    }
    /**
     * Initialises public HTTPS submodules for one exact retained clone.
     *
     * @param jobId - Exact import job that owns the completed clone.
     * @returns Rescanned projects or a safe terminal failure.
     */
    async initialiseRemoteProjectSubmodules(
        jobId: string,
    ): Promise<InitialiseRemoteProjectSubmodulesResult> {
        if (this.active) {
            return { ok: false, jobId, reason: 'already-running' };
        }
        const clone = await this.getUnchangedRecoverableClone(jobId);
        if (!clone) {
            return { ok: false, jobId, reason: 'not-found' };
        }

        const job: ActiveRemoteImport = {
            id: jobId,
            controller: new AbortController(),
            stage: 'validating-submodules',
        };
        this.active = job;
        const supportPath = path.join(
            path.dirname(clone.path),
            `.${path.basename(clone.path)}.submodules-${randomUUID()}`,
        );
        logger.info('Remote project submodule initialisation started', {
            event: 'remote_project_submodules_started',
            jobId,
        });
        try {
            if (!(await this.git.exists())) {
                return { ok: false, jobId, reason: 'git-unavailable' };
            }
            await fs.mkdir(supportPath, { mode: 0o700 });
            this.publish(job, 'validating-submodules', true);
            const result = await this.submodules.initialise({
                repositoryPath: clone.path,
                supportDirectory: supportPath,
                signal: job.controller.signal,
                onActivity: (activity) =>
                    this.publishSubmoduleActivity(job, activity),
            });
            if (!result.ok) {
                this.publish(
                    job,
                    'initialising-submodules',
                    false,
                    undefined,
                    undefined,
                    { type: 'stopped', path: result.path },
                );
                logger.warn('Remote project submodule initialisation failed', {
                    event: 'remote_project_submodules_failed',
                    jobId,
                    reason: result.reason,
                });
                return { ok: false, jobId, reason: result.reason };
            }

            this.publish(
                job,
                'discovering-projects',
                true,
                undefined,
                undefined,
                { type: 'scanning-projects' },
            );
            const discovery = await this.discovery.discover(
                clone.path,
                job.controller.signal,
            );
            if (!discovery.ok) {
                this.publish(
                    job,
                    'discovering-projects',
                    false,
                    undefined,
                    undefined,
                    { type: 'stopped' },
                );
                return { ok: false, jobId, reason: discovery.reason };
            }
            this.publish(
                job,
                'discovering-projects',
                false,
                undefined,
                undefined,
                {
                    type: 'complete',
                    projectCount: discovery.projects.length,
                },
            );
            logger.info('Remote project submodule initialisation completed', {
                event: 'remote_project_submodules_completed',
                initialisedCount: result.initialisedCount,
                jobId,
                projectCount: discovery.projects.length,
            });
            return { ok: true, jobId, projects: discovery.projects };
        } catch {
            const reason = job.controller.signal.aborted
                ? 'cancelled'
                : 'submodule-unavailable';
            logger.warn('Remote project submodule initialisation failed', {
                event: 'remote_project_submodules_failed',
                jobId,
                reason,
            });
            return { ok: false, jobId, reason };
        } finally {
            await fs
                .rm(supportPath, { recursive: true, force: true })
                .catch(() => undefined);
            if (this.active === job) {
                this.active = null;
            }
        }
    }

    /**
     * Runs one complete temporary-sibling clone transaction.
     *
     * @param job - Active clone job.
     * @param request - Validated renderer request.
     * @param createdParents - Parent directories created by this attempt.
     * @returns The clone transaction result.
     */
    private async run(
        job: ActiveRemoteImport,
        request: RemoteProjectImportRequest,
        createdParents: CreatedParent[],
    ): Promise<RemoteProjectImportResult> {
        if (!(await this.git.exists())) {
            return { ok: false, jobId: job.id, reason: 'git-unavailable' };
        }
        this.publish(job, 'validating-destination', false);
        const destination = await this.prepareDestination(
            request,
            createdParents,
        );
        this.publish(job, 'validating-source', false);

        if (request.source === 'public-git-url') {
            const inspected = await this.publicSources.inspect(request.url);
            if (!inspected.ok) {
                return {
                    ok: false,
                    jobId: job.id,
                    reason: inspected.reason,
                };
            }
            return this.clonePreparedSource(job, destination, {
                source: 'public',
                canonicalUrl: inspected.source.canonicalUrl,
                approvedAddresses: inspected.source.approvedAddresses,
            });
        }

        const access = await this.repositoryHosting.withRepositoryCloneAccess(
            request.providerId,
            request.repositoryRef,
            (selection) =>
                this.clonePreparedSource(job, destination, {
                    source: 'connected',
                    canonicalUrl: selection.canonicalUrl,
                    credential: selection.credential,
                }),
        );
        return access.ok
            ? access.value
            : { ok: false, jobId: job.id, reason: access.reason };
    }

    /**
     * Validates and reserves attempt-owned sibling paths.
     *
     * @param request - Validated renderer source request.
     * @param createdParents - Parent directories created by this attempt.
     * @returns Canonical final, temporary and support paths.
     */
    private async prepareDestination(
        request: RemoteProjectImportRequest,
        createdParents: CreatedParent[],
    ): Promise<PreparedDestination> {
        if (
            !request.parentDirectory ||
            !isValidDirectoryName(request.directoryName)
        ) {
            throw new RemoteImportFailure('destination-invalid');
        }
        let parentPath: string;
        try {
            parentPath = await prepareParentDirectory(
                request.parentDirectory,
                createdParents,
            );
        } catch {
            throw new RemoteImportFailure('destination-invalid');
        }
        const finalPath = path.resolve(parentPath, request.directoryName);
        if (
            path.dirname(finalPath) !== parentPath ||
            finalPath === path.parse(finalPath).root
        ) {
            throw new RemoteImportFailure('destination-invalid');
        }
        const entries = await fs.readdir(parentPath);
        if (
            entries.some(
                (entry) =>
                    entry.toLowerCase() === request.directoryName.toLowerCase(),
            )
        ) {
            throw new RemoteImportFailure('destination-conflict');
        }
        const inspection = await this.git.inspectRepository(finalPath);
        if (inspection.status === 'git-unavailable') {
            throw new RemoteImportFailure('git-unavailable');
        }
        if (
            inspection.status !== 'not-a-repository' &&
            inspection.status !== 'inside-work-tree'
        ) {
            throw new RemoteImportFailure('destination-invalid');
        }

        const attemptId = randomUUID();
        const temporaryPath = path.join(
            parentPath,
            `.${request.directoryName}.clone-${attemptId}`,
        );
        const supportPath = path.join(
            parentPath,
            `.${request.directoryName}.support-${attemptId}`,
        );
        return { finalPath, temporaryPath, supportPath, createdParents };
    }

    /**
     * Clones, validates and atomically finalises one prepared source.
     *
     * @param job - Active clone job.
     * @param destination - Attempt-owned destination paths.
     * @param source - Revalidated public or connected source.
     * @returns Final clone result.
     */
    private async clonePreparedSource(
        job: ActiveRemoteImport,
        destination: PreparedDestination,
        source:
            | {
                  source: 'public';
                  canonicalUrl: string;
                  approvedAddresses: string[];
              }
            | {
                  source: 'connected';
                  canonicalUrl: string;
                  credential: { username: string; password: string };
              },
    ): Promise<RemoteProjectImportResult> {
        try {
            await fs.mkdir(destination.supportPath, { mode: 0o700 });
            this.publish(job, 'cloning', true, 0);
            const cloneResult = await this.cloneService.clone({
                ...source,
                destinationPath: destination.temporaryPath,
                supportDirectory: destination.supportPath,
                signal: job.controller.signal,
                onProgress: (percent) =>
                    this.publish(job, 'cloning', true, percent),
            });
            if (!cloneResult.ok) {
                return this.cloneFailure(job.id, cloneResult);
            }
            if (job.controller.signal.aborted) {
                return { ok: false, jobId: job.id, reason: 'cancelled' };
            }
            this.publish(job, 'finalising', false);
            if (await pathExists(destination.finalPath)) {
                return {
                    ok: false,
                    jobId: job.id,
                    reason: 'destination-conflict',
                };
            }
            let cloneIdentity: Awaited<ReturnType<typeof fs.lstat>>;
            try {
                cloneIdentity = await fs.lstat(destination.temporaryPath);
                if (
                    !cloneIdentity.isDirectory() ||
                    cloneIdentity.isSymbolicLink()
                ) {
                    throw new Error('Clone destination is not a directory');
                }
                await fs.rename(
                    destination.temporaryPath,
                    destination.finalPath,
                );
            } catch {
                return {
                    ok: false,
                    jobId: job.id,
                    reason: 'finalise-failed',
                };
            }
            this.rememberRecoverableClone(
                job.id,
                destination.finalPath,
                cloneIdentity,
                destination.createdParents.splice(0),
            );
            await fs
                .rm(destination.supportPath, { recursive: true, force: true })
                .catch(() => undefined);
            this.publish(job, 'discovering-projects', true);
            const discovery = await this.discovery.discover(
                destination.finalPath,
                job.controller.signal,
            );
            if (!discovery.ok) {
                return {
                    ok: false,
                    jobId: job.id,
                    reason: discovery.reason,
                    repositoryPath: destination.finalPath,
                };
            }
            return {
                ok: true,
                jobId: job.id,
                repositoryPath: destination.finalPath,
                projects: discovery.projects,
                hasSubmodules: await this.submodules.hasSubmodules(
                    destination.finalPath,
                ),
            };
        } finally {
            await this.cleanupIncomplete(destination);
        }
    }

    /** Converts a Git clone terminal state to a remote import failure. */
    private cloneFailure(
        jobId: string,
        result: Extract<GitCloneResult, { ok: false }>,
    ): RemoteProjectImportResult {
        return { ok: false, jobId, reason: result.reason };
    }

    /**
     * Removes only attempt-owned incomplete clone and support paths.
     * @param destination - Attempt-owned destination paths.
     */
    private async cleanupIncomplete(
        destination: PreparedDestination,
    ): Promise<void> {
        await Promise.allSettled([
            fs.rm(destination.temporaryPath, { recursive: true, force: true }),
            fs.rm(destination.supportPath, { recursive: true, force: true }),
        ]);
    }

    /**
     * Records the filesystem identity of one finalised clone for guarded UX cleanup.
     *
     * @param jobId - Exact import job that created the clone.
     * @param repositoryPath - Canonical final clone destination.
     * @param identity - Filesystem identity captured before the atomic rename.
     * @param createdParents - Parent directories to prune after explicit deletion.
     */
    private rememberRecoverableClone(
        jobId: string,
        repositoryPath: string,
        identity: Awaited<ReturnType<typeof fs.lstat>>,
        createdParents: CreatedParent[],
    ): void {
        this.recoverableClones.set(jobId, {
            path: repositoryPath,
            device: identity.dev,
            inode: identity.ino,
            createdParents,
        });
    }

    /**
     * Returns one retained clone only while its filesystem identity is unchanged.
     *
     * @param jobId - Exact import job that owns the clone.
     * @returns The unchanged clone capability, or null.
     */
    private async getUnchangedRecoverableClone(
        jobId: string,
    ): Promise<RecoverableClone | null> {
        const clone = this.recoverableClones.get(jobId);
        if (!clone) return null;
        try {
            const current = await fs.lstat(clone.path);
            return current.isDirectory() &&
                !current.isSymbolicLink() &&
                current.dev === clone.device &&
                current.ino === clone.inode
                ? clone
                : null;
        } catch {
            return null;
        }
    }

    /**
     * Publishes one renderer-safe submodule activity entry.
     *
     * @param job - Active submodule job.
     * @param activity - Sanitised Git activity entry.
     */
    private publishSubmoduleActivity(
        job: ActiveRemoteImport,
        activity: GitSubmoduleActivity,
    ): void {
        if (job.controller.signal.aborted) return;
        this.publish(
            job,
            activity.type === 'validating'
                ? 'validating-submodules'
                : 'initialising-submodules',
            true,
            undefined,
            undefined,
            activity,
        );
    }

    /** Publishes and records one complete job progress snapshot. */
    private publish(
        job: ActiveRemoteImport,
        stage: RemoteProjectImportProgressStage,
        canCancel: boolean,
        percent?: number,
        result?: RemoteProjectImportResult,
        activity?: RemoteProjectSubmoduleActivity,
    ): void {
        job.stage = stage;
        this.progress.publish({
            jobId: job.id,
            stage,
            canCancel,
            percent,
            activity,
            result,
        });
    }
}

/**
 * Resolves an existing parent and creates each missing directory separately.
 * @param directory - Absolute path selected for the clone's parent.
 * @param createdParents - Records successful creations from shallowest to deepest.
 * @returns The resolved destination parent path.
 */
async function prepareParentDirectory(
    directory: string,
    createdParents: CreatedParent[],
): Promise<string> {
    const resolved = await fs
        .realpath(directory)
        .catch((error: NodeJS.ErrnoException) => {
            if (error.code !== 'ENOENT') throw error;
            return null;
        });
    if (resolved !== null) {
        if (!(await fs.stat(resolved)).isDirectory()) {
            throw new Error('Parent is not a directory');
        }
        return resolved;
    }

    const parent = path.dirname(directory);
    if (parent === directory)
        throw new Error('Destination root is unavailable');
    const resolvedParent = await prepareParentDirectory(parent, createdParents);
    const name = path.basename(directory);
    if (name === '.' || name === '..')
        return path.resolve(resolvedParent, name);
    const child = path.join(resolvedParent, name);
    let created = true;
    try {
        await fs.mkdir(child);
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
        created = false;
    }
    const current = await fs.lstat(child, { bigint: true });
    const resolvedChild = await fs.realpath(child);
    if (
        !current.isDirectory() ||
        path.dirname(resolvedChild) !== resolvedParent
    )
        throw new Error('Parent is not a directory');
    if (created && current.ino !== 0n) {
        createdParents.push({
            path: child,
            canonicalPath: resolvedChild,
            device: current.dev,
            inode: current.ino,
        });
    }
    return resolvedChild;
}

/**
 * Prunes unchanged, empty directories, stopping at the first unsafe path.
 * @param parents - Attempt-owned parents from shallowest to deepest.
 */
async function removeCreatedParents(parents: CreatedParent[]): Promise<void> {
    for (const parent of parents.toReversed()) {
        try {
            if ((await fs.realpath(parent.path)) !== parent.canonicalPath)
                return;
            const current = await fs.lstat(parent.path, { bigint: true });
            if (
                !current.isDirectory() ||
                current.dev !== parent.device ||
                current.ino !== parent.inode
            )
                return;
            await fs.rmdir(parent.path);
        } catch {
            return;
        }
    }
}

/**
 * Validates the renderer request discriminant and bounded fields.
 *
 * @param request - Untrusted renderer import request.
 * @returns Whether every request field is valid and bounded.
 */
function isValidRequest(request: RemoteProjectImportRequest): boolean {
    if (
        !request ||
        typeof request.parentDirectory !== 'string' ||
        typeof request.directoryName !== 'string'
    ) {
        return false;
    }
    return request.source === 'public-git-url'
        ? typeof request.url === 'string' && request.url.length <= 2_048
        : request.source === 'connected-repository' &&
              typeof request.providerId === 'string' &&
              request.providerId.length <= 128 &&
              typeof request.repositoryRef === 'string' &&
              request.repositoryRef.length <= 128;
}

/**
 * Validates a single sanitised child directory name.
 *
 * @param value - Requested destination directory name.
 * @returns Whether the value is one safe child name.
 */
function isValidDirectoryName(value: string): boolean {
    return (
        value.length > 0 &&
        value.length <= 255 &&
        value !== '.' &&
        value !== '..' &&
        path.basename(value) === value &&
        !value.includes('/') &&
        !value.includes('\\') &&
        sanitiseProjectDirectoryName(value) === value
    );
}

/**
 * Returns whether a path currently exists without following it.
 *
 * @param value - Exact path to inspect.
 * @returns Whether the path exists or cannot be safely classified as absent.
 */
async function pathExists(value: string): Promise<boolean> {
    try {
        await fs.lstat(value);
        return true;
    } catch (error) {
        return !(
            error instanceof Error &&
            'code' in error &&
            error.code === 'ENOENT'
        );
    }
}
