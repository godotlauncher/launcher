import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { beforeEach, expect, it, vi } from 'vitest';
import { gitEnvironment } from './git-environment.mjs';
import { GitCredentialSessionService } from '../../../../dist-electron/tool-integration/integrations/git/git-credential-session.service.js';

vi.mock('electron', () => ({
    app: { getAppPath: () => process.cwd(), isPackaged: false },
}));

const execute = promisify(execFile);
let home;

beforeEach(async () => {
    home = await mkdtemp(path.join(tmpdir(), 'godot-launcher-git-session-'));
    return () => rm(home, { recursive: true, force: true });
});

it('answers Git prompts with the requested field', async () => {
    const session = await new GitCredentialSessionService().open({
        username: 'test-user',
        password: 'test-password',
    });
    try {
        /** @param {string} prompt Prompt from Git. */
        const ask = (prompt) => execute(session.environment.GIT_ASKPASS, [prompt], {
            cwd: home,
            env: { ...gitEnvironment(home), ...session.environment },
            windowsHide: true,
            timeout: 5_000,
        });
        expect((await ask('Username:')).stdout).toBe('test-user\n');
        expect((await ask("Password for 'https://github.com/team/username.git': ")).stdout)
            .toBe('test-password\n');
        await expect(ask('Account:')).rejects.toMatchObject({ code: 1, stdout: '' });
    } finally {
        await session.close();
    }
});

it('provides credentials only for the repository selected by the session', async () => {
    const session = await new GitCredentialSessionService().openBound(
        { username: 'test-user', password: 'test-password' },
        'https://github.com/team/game.git',
    );
    try {
        /** @param {string} repository Repository name in the test organisation. */
        const fill = (repository) => {
            const result = execute('git', [
                '-c', 'credential.helper=',
                '-c', `credential.helper=${session.helper}`,
                '-c', 'credential.useHttpPath=true',
                'credential', 'fill',
            ], {
                cwd: home,
                windowsHide: true,
                env: {
                    ...gitEnvironment(home),
                    ...session.environment,
                    GIT_ASKPASS: '',
                    SSH_ASKPASS: '',
                },
                timeout: 5_000,
            });
            result.child.stdin.end(`url=https://github.com/team/${repository}.git\n\n`);
            return result;
        };
        const { stdout } = await fill('game');
        expect(stdout).toMatch(/^username=test-user$/m);
        expect(stdout).toMatch(/^password=test-password$/m);
        await expect(fill('other')).rejects.toMatchObject({ stdout: '' });
    } finally {
        await session.close();
    }
});
