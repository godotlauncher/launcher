import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApplication } from '@mariodebono/di';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { ToolIntegrationModule } from '../../tool-integration.module.js';
import { ToolIntegrationService } from '../../tool-integration.service.js';
import type { ToolExecutionResult } from '../../tool-integration.types.js';
import { mapToolIntegrationSummary } from '../../tool-integration-summary.mapper.js';
import { ToolProcessExecutor } from '../../tool-process.executor.js';
import { GitModule } from './git.module.js';
import { GitService } from './git.service.js';

const platformMocks = vi.hoisted(() => ({
    findExecutable: vi.fn(),
}));

vi.mock('../../../utils/platform.utils.js', () => platformMocks);

vi.mock('@mariodebono/di-electron', () => ({
    BridgeController: () => () => undefined,
    createIpcHandleTyped: () => () => () => undefined,
}));

describe('GitToolIntegration', () => {
    it('persists a validated production Git snapshot through the lifecycle', async () => {
        const directory = await fs.mkdtemp(
            path.join(os.tmpdir(), 'launcher-git-tool-'),
        );
        onTestFinished(() =>
            fs.rm(directory, { recursive: true, force: true }),
        );
        const executablePath = path.join('system', 'bin', 'git');
        platformMocks.findExecutable.mockResolvedValue(executablePath);

        const application = await createApplication(
            {
                module: GitModule,
                imports: [
                    ToolIntegrationModule.forRoot({
                        directory,
                        fileName: 'tool-integrations.json',
                    }),
                ],
            },
            { logger: false },
        );

        try {
            const executor = vi
                .spyOn(application.get(ToolProcessExecutor), 'execute')
                .mockResolvedValue(success('git version 2.39.1.windows.1\n'));
            const tools = application.get(ToolIntegrationService);
            const git = application.get(GitService);
            const oldGit = await tools.rescan('git');
            expect(mapToolIntegrationSummary(oldGit)).toMatchObject({
                status: 'outdated',
                version: 'git version 2.39.1.windows.1',
                minimumVersion: '2.46.0',
                executablePath,
            });
            await expect(tools.get('git')).resolves.toMatchObject({
                status: 'outdated',
            });
            await expect(tools.refresh('git')).resolves.toMatchObject({
                status: 'outdated',
            });
            await expect(git.exists()).resolves.toBe(false);
            await expect(git.inspectRepository(directory)).resolves.toEqual({
                status: 'git-unavailable',
            });
            await expect(
                tools.executeStreaming('git', {
                    args: ['clone'],
                    env: {},
                    signal: new AbortController().signal,
                    timeoutMs: 5000,
                }),
            ).resolves.toMatchObject({ success: false, reason: 'unavailable' });
            expect(
                executor.mock.calls.every(
                    ([, request]) => request.args[0] === '--version',
                ),
            ).toBe(true);
            const upgradedPath = path.join('new', 'bin', 'git');
            platformMocks.findExecutable.mockResolvedValue(upgradedPath);
            executor.mockImplementation(async (installation) =>
                success(
                    installation.executablePath === upgradedPath
                        ? 'git version 2.51.0\n'
                        : 'git version 2.39.1.windows.1\n',
                ),
            );
            await expect(git.exists()).resolves.toBe(false);
            await expect(git.exists({ rescan: true })).resolves.toBe(true);
            await expect(tools.get('git')).resolves.toMatchObject({
                metadata: { id: 'git', displayName: 'Git', order: 100 },
                minimumVersion: '2.46.0',
                installation: {
                    executablePath: upgradedPath,
                    executableArgs: [],
                    version: 'git version 2.51.0',
                    source: 'detected',
                },
                status: 'available',
            });

            await expect(git.exists()).resolves.toBe(true);
            const persisted = JSON.parse(
                await fs.readFile(
                    path.join(directory, 'tool-integrations.json'),
                    'utf-8',
                ),
            );
            expect(JSON.stringify(persisted)).not.toContain('minimumVersion');
            expect(
                persisted.tools.git.installations[process.platform][
                    process.arch
                ],
            ).toMatchObject({
                installation: {
                    executablePath: upgradedPath,
                    executableArgs: [],
                    version: 'git version 2.51.0',
                    source: 'detected',
                },
                settingsFingerprint:
                    '{"executablePathOverride":null,"executableArgsOverride":null}',
            });
        } finally {
            vi.restoreAllMocks();
            await application.destroyAsync();
        }
    });
});

/**
 * Creates one successful tool execution result.
 *
 * @param stdout - Standard output returned by the command.
 * @returns A successful structured process result.
 */
function success(stdout: string): ToolExecutionResult {
    return {
        success: true,
        stdout,
        stderr: '',
        exitCode: 0,
    };
}
