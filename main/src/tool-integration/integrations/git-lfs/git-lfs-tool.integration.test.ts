import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApplication } from '@mariodebono/di';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { ToolIntegrationModule } from '../../tool-integration.module.js';
import { ToolIntegrationService } from '../../tool-integration.service.js';
import { ToolProcessExecutor } from '../../tool-process.executor.js';
import { GitLfsModule } from './git-lfs.module.js';

const platformMocks = vi.hoisted(() => ({
    findExecutable: vi.fn(),
}));

vi.mock('../../../utils/platform.utils.js', () => platformMocks);

vi.mock('@mariodebono/di-electron', () => ({
    BridgeController: () => () => undefined,
    createIpcHandleTyped: () => () => () => undefined,
}));

describe('GitLfsToolIntegration', () => {
    it('persists a validated production Git LFS snapshot through the lifecycle', async () => {
        const directory = await fs.mkdtemp(
            path.join(os.tmpdir(), 'launcher-git-lfs-tool-'),
        );
        onTestFinished(() =>
            fs.rm(directory, { recursive: true, force: true }),
        );
        const executablePath = path.join('system', 'bin', 'git-lfs');
        platformMocks.findExecutable.mockResolvedValue(executablePath);

        const application = await createApplication(
            {
                module: GitLfsModule,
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
            vi.spyOn(
                application.get(ToolProcessExecutor),
                'execute',
            ).mockResolvedValue({
                success: true,
                stdout: 'git-lfs/3.7.1 (GitHub; darwin arm64; go 1.24.4)\n',
                stderr: '',
                exitCode: 0,
            });

            await expect(
                application.get(ToolIntegrationService).rescan('git-lfs'),
            ).resolves.toMatchObject({
                metadata: {
                    id: 'git-lfs',
                    displayName: 'Git LFS',
                    order: 200,
                },
                installation: {
                    executablePath,
                    executableArgs: [],
                    version: 'git-lfs/3.7.1 (GitHub; darwin arm64; go 1.24.4)',
                    source: 'detected',
                },
                status: 'available',
            });

            const persisted = JSON.parse(
                await fs.readFile(
                    path.join(directory, 'tool-integrations.json'),
                    'utf-8',
                ),
            );
            expect(
                persisted.tools['git-lfs'].installations[process.platform][
                    process.arch
                ],
            ).toMatchObject({
                installation: {
                    executablePath,
                    executableArgs: [],
                    version: 'git-lfs/3.7.1 (GitHub; darwin arm64; go 1.24.4)',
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
