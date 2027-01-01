import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { findExecutable } from '../../utils/platform.utils.js';
import type {
    ToolInstallation,
    ToolSettings,
} from '../tool-integration.types.js';
import { ToolProcessExecutor } from '../tool-process.executor.js';
import { GIT_TOOL_VALIDATION_TIMEOUT_MS } from './git/git-tool.constants.js';
import { GitToolIntegration } from './git/git-tool.integration.js';
import { GIT_LFS_TOOL_VALIDATION_TIMEOUT_MS } from './git-lfs/git-lfs-tool.constants.js';
import { GitLfsToolIntegration } from './git-lfs/git-lfs-tool.integration.js';

vi.mock('../../utils/platform.utils.js', () => ({ findExecutable: vi.fn() }));

const defaultSettings: ToolSettings = {
    enabled: true,
    executablePathOverride: null,
    executableArgsOverride: null,
};

describe.each([
    {
        command: 'git',
        Provider: GitToolIntegration,
        timeoutMs: GIT_TOOL_VALIDATION_TIMEOUT_MS,
        valid: [
            'git version 2.51.0\n',
            'git version 2.39.5 (Apple Git-154)\r\n',
            'git version 2.51.0.windows.1\nignored line',
        ],
        invalid: ['', 'version 2.51.0', 'not-git version 2.51.0'],
    },
    {
        command: 'git-lfs',
        Provider: GitLfsToolIntegration,
        timeoutMs: GIT_LFS_TOOL_VALIDATION_TIMEOUT_MS,
        valid: [
            'git-lfs/3.7.1 (GitHub; darwin arm64; go 1.24.4)\n',
            'git-lfs/3.7.1 (GitHub; windows amd64; go 1.24.4)\r\n',
            'git-lfs/3.6.1\nignored line',
        ],
        invalid: ['', 'git lfs 3.7.1', 'git-lfs version 3.7.1'],
    },
])(
    '$command discovery and validation',
    ({ command, Provider, timeoutMs, valid, invalid }) => {
        const executor = new ToolProcessExecutor();
        const execute = vi.fn<ToolProcessExecutor['execute']>();
        executor.execute = execute;
        const integration = new Provider(executor);
        const detected: ToolInstallation = {
            executablePath: path.join('tools', command),
            executableArgs: [],
            version: null,
            source: 'detected',
        };

        beforeEach(() => {
            vi.resetAllMocks();
            vi.mocked(findExecutable).mockResolvedValue(null);
        });

        it('discovers the standard executable from PATH', async () => {
            vi.mocked(findExecutable).mockResolvedValue(
                detected.executablePath,
            );
            await expect(
                integration.detectInstallation(defaultSettings),
            ).resolves.toEqual(detected);
            expect(findExecutable).toHaveBeenCalledExactlyOnceWith(command);
        });

        it('reports a missing executable when PATH discovery finds nothing', async () => {
            await expect(
                integration.detectInstallation(defaultSettings),
            ).resolves.toBeNull();
        });

        it.each([
            { executablePathOverride: path.join('custom', command) },
            { executableArgsOverride: ['--wrapper'] },
        ])('ignores execution overrides %j', async (overrides) => {
            await expect(
                integration.detectInstallation({
                    ...defaultSettings,
                    ...overrides,
                }),
            ).resolves.toBeNull();
            expect(findExecutable).not.toHaveBeenCalled();
        });

        it.each(valid)(
            'validates the exact detected path for %j',
            async (stdout) => {
                execute.mockResolvedValue({
                    success: true,
                    stdout,
                    stderr: '',
                    exitCode: 0,
                });
                await expect(
                    integration.validateInstallation(detected),
                ).resolves.toEqual({
                    ...detected,
                    version: stdout.split(/\r?\n/, 1)[0],
                });
                expect(execute).toHaveBeenCalledExactlyOnceWith(detected, {
                    args: ['--version'],
                    timeoutMs,
                });
            },
        );

        it.each(invalid)(
            'rejects incompatible version output %j',
            async (stdout) => {
                execute.mockResolvedValue({
                    success: true,
                    stdout,
                    stderr: '',
                    exitCode: 0,
                });
                await expect(
                    integration.validateInstallation(detected),
                ).resolves.toBeNull();
            },
        );

        it('rejects command failures', async () => {
            execute.mockResolvedValue({
                success: false,
                reason: 'command-failed',
                stdout: '',
                stderr: 'failed',
                exitCode: 1,
            });
            await expect(
                integration.validateInstallation(detected),
            ).resolves.toBeNull();
        });

        it.each([
            { ...detected, source: 'override' as const },
            { ...detected, executableArgs: ['--wrapper'] },
            { ...detected, executablePath: '  ' },
        ])(
            'rejects non-standard command specifications %j',
            async (candidate) => {
                await expect(
                    integration.validateInstallation(candidate),
                ).resolves.toBeNull();
                expect(execute).not.toHaveBeenCalled();
            },
        );
    },
);
