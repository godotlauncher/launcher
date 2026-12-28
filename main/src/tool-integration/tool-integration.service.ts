import { Injectable } from '@mariodebono/di';
// biome-ignore lint/style/useImportType: Required for DI constructor metadata
import { ToolInstallationCache } from './tool-installation.cache.js';
// biome-ignore lint/style/useImportType: Required for DI constructor metadata
import { ToolIntegrationRegistry } from './tool-integration.registry.js';
// biome-ignore lint/style/useImportType: Required for DI constructor metadata
import { ToolIntegrationStore } from './tool-integration.store.js';
import type {
    ToolExecutionRequest,
    ToolExecutionResult,
    ToolExecutionSession,
    ToolId,
    ToolInstallation,
    ToolSettings,
    ToolStreamingExecutionRequest,
    ToolStreamingExecutionResult,
    ToolSummary,
    UpdateToolSettings,
} from './tool-integration.types.js';
// biome-ignore lint/style/useImportType: Required for DI constructor metadata
import { ToolProcessExecutor } from './tool-process.executor.js';
import { getToolVersionStatus } from './tool-requirement.util.js';
// biome-ignore lint/style/useImportType: Required for DI constructor metadata
import { ToolStreamingProcessExecutor } from './tool-streaming-process.executor.js';

@Injectable()
export class ToolIntegrationService {
    /**
     * Creates the consumer-facing tool lifecycle facade.
     *
     * @param registry - Registry of statically compiled tool providers.
     * @param settingsStore - Store for per-tool settings and snapshots.
     * @param installationCache - Cache for discovery and revalidation.
     * @param processExecutor - Main-process command execution boundary.
     * @param streamingProcessExecutor - Long-running process execution boundary.
     */
    constructor(
        private readonly registry: ToolIntegrationRegistry,
        private readonly settingsStore: ToolIntegrationStore,
        private readonly installationCache: ToolInstallationCache,
        private readonly processExecutor: ToolProcessExecutor,
        private readonly streamingProcessExecutor: ToolStreamingProcessExecutor,
    ) {}

    /**
     * Lists current summaries without triggering installation scans.
     *
     * @returns Registered tool summaries in deterministic order.
     */
    async list(): Promise<ToolSummary[]> {
        return Promise.all(
            this.registry
                .list()
                .map((integration) => this.get(integration.metadata.id)),
        );
    }

    /**
     * Reads one current tool summary without scanning.
     *
     * @param toolId - Stable tool ID to read.
     * @returns Current tool settings and installation snapshot.
     */
    async get(toolId: ToolId): Promise<ToolSummary> {
        return this.resolveSummary(toolId, 'getSnapshot');
    }

    /**
     * Refreshes one tool when its current state is stale.
     *
     * @param toolId - Stable tool ID to refresh.
     * @returns Refreshed tool summary.
     */
    async refresh(toolId: ToolId): Promise<ToolSummary> {
        return this.resolveSummary(toolId, 'refresh');
    }

    /**
     * Refreshes every registered tool while respecting cached freshness.
     *
     * @returns Refreshed summaries in deterministic registry order.
     */
    async refreshAll(): Promise<ToolSummary[]> {
        return Promise.all(
            this.registry
                .list()
                .map((integration) => this.refresh(integration.metadata.id)),
        );
    }

    /**
     * Forces discovery for one tool regardless of cached state.
     *
     * @param toolId - Stable tool ID to rescan.
     * @returns Newly detected tool summary.
     */
    async rescan(toolId: ToolId): Promise<ToolSummary> {
        return this.resolveSummary(toolId, 'rescan');
    }

    /**
     * Forces discovery for every registered tool.
     *
     * @returns Newly detected summaries in deterministic order.
     */
    async rescanAll(): Promise<ToolSummary[]> {
        return Promise.all(
            this.registry
                .list()
                .map((integration) => this.rescan(integration.metadata.id)),
        );
    }

    /**
     * Reads normalized settings for one registered tool.
     *
     * @param toolId - Stable tool ID whose settings should be read.
     * @returns Current tool settings.
     */
    getSettings(toolId: ToolId): Promise<ToolSettings> {
        this.registry.get(toolId);
        return this.settingsStore.get(toolId);
    }

    /**
     * Validates and stores settings that affect tool execution.
     *
     * @param toolId - Stable tool ID whose settings should be updated.
     * @param update - Partial settings update.
     * @returns Summary resolved from the updated settings.
     */
    async updateSettings(
        toolId: ToolId,
        update: UpdateToolSettings,
    ): Promise<ToolSummary> {
        const integration = this.registry.get(toolId);
        const current = await this.settingsStore.get(toolId);
        const next = this.settingsStore.normalize({ ...current, ...update });

        if (
            toolId === 'terminal' &&
            (next.executablePathOverride !== null ||
                next.executableArgsOverride !== null)
        ) {
            throw new Error('Terminal does not support executable overrides');
        }

        if (
            next.enabled &&
            (next.executablePathOverride || next.executableArgsOverride)
        ) {
            const detected = await integration.detectInstallation(next);
            const validated = detected
                ? await integration.validateInstallation(detected)
                : null;
            if (!validated) {
                throw new Error(`Invalid tool execution override: ${toolId}`);
            }
        }

        const settings = await this.settingsStore.update(toolId, update);
        this.installationCache.invalidate(toolId);
        return this.resolveSummary(toolId, 'rescan', settings);
    }

    /**
     * Checks a tool before work that has side effects outside the process boundary.
     * @param toolId - Registered tool required for the operation.
     */
    async isAvailable(toolId: ToolId): Promise<boolean> {
        return 'installation' in (await this.resolveForExecution(toolId));
    }

    /**
     * Revalidates and executes one tool through its exact command specification.
     *
     * @param toolId - Stable tool ID to execute.
     * @param request - Operation-specific arguments and process options.
     * @returns Structured execution output or availability failure.
     */
    async execute(
        toolId: ToolId,
        request: ToolExecutionRequest,
    ): Promise<ToolExecutionResult> {
        const execute = await this.createExecutionSession(toolId);
        return execute(request);
    }

    /**
     * Creates a process execution session from one freshly validated tool.
     *
     * The returned function reuses the exact validated installation for a
     * bounded compound operation. Command failures still report through the
     * normal structured result.
     *
     * @param toolId - Stable tool ID to validate for the session.
     * @returns An execution function bound to the validated installation.
     */
    async createExecutionSession(
        toolId: ToolId,
    ): Promise<ToolExecutionSession> {
        const result = await this.resolveForExecution(toolId);
        if ('reason' in result) {
            const unavailable = this.createUnavailableResult(result.reason);
            return async () => unavailable;
        }
        const { installation } = result;
        return (sessionRequest) =>
            this.processExecutor.execute(installation, sessionRequest);
    }

    /**
     * Revalidates and streams one long-running tool operation.
     *
     * @param toolId - Stable tool ID to execute.
     * @param request - Complete streaming process request.
     * @returns The terminal process state without buffered output.
     */
    async executeStreaming(
        toolId: ToolId,
        request: ToolStreamingExecutionRequest,
    ): Promise<ToolStreamingExecutionResult> {
        const result = await this.resolveForExecution(toolId);
        if ('reason' in result) {
            return { success: false, reason: result.reason, exitCode: null };
        }
        return this.streamingProcessExecutor.execute(
            result.installation,
            request,
        );
    }

    /**
     * Revalidates the selected executable before ordinary and streaming commands.
     * An unsupported installation is visible in Settings only.
     * @param toolId - Registered tool to execute.
     */
    private async resolveForExecution(
        toolId: ToolId,
    ): Promise<
        | { installation: ToolInstallation }
        | { reason: 'disabled' | 'invalid' | 'unavailable' }
    > {
        const { status, installation } = await this.resolveSummary(
            toolId,
            'requireAvailable',
        );
        if (status === 'available' && installation) return { installation };
        return {
            reason:
                status === 'disabled' || status === 'invalid'
                    ? status
                    : 'unavailable',
        };
    }

    /**
     * Derives availability from each cached or fresh resolution without storing
     * the version policy or its result.
     * @param toolId - Registered tool.
     * @param mode - Cache operation for this request.
     * @param current - Settings already read when applying an update.
     */
    private async resolveSummary(
        toolId: ToolId,
        mode: 'getSnapshot' | 'refresh' | 'rescan' | 'requireAvailable',
        current?: ToolSettings,
    ): Promise<ToolSummary> {
        const integration = this.registry.get(toolId);
        const settings = current ?? (await this.settingsStore.get(toolId));
        const resolution = settings.enabled
            ? await this.installationCache[mode](toolId, settings)
            : {
                  installation: null,
                  status: 'disabled' as const,
                  checkedAt: null,
              };
        const requirement = integration.versionRequirement;
        const summary = {
            metadata: integration.metadata,
            settings,
            ...resolution,
        };
        if (!requirement || summary.status !== 'available') return summary;
        return {
            ...summary,
            status: getToolVersionStatus(
                requirement,
                summary.installation?.version ?? null,
            ),
            minimumVersion: requirement.minimumVersion,
        };
    }

    /**
     * Creates a structured failure before a child process is started.
     *
     * @param reason - Availability reason that prevented execution.
     * @returns Empty execution failure result.
     */
    private createUnavailableResult(
        reason: 'disabled' | 'invalid' | 'unavailable',
    ): ToolExecutionResult {
        return {
            success: false,
            reason,
            stdout: '',
            stderr: '',
            exitCode: null,
        };
    }
}
