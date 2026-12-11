import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { expect, it, vi } from 'vitest';
import { GitCredentialSessionService } from '../../../../dist-electron/tool-integration/integrations/git/git-credential-session.service.js';

vi.mock('electron', () => ({
    app: { getAppPath: () => process.cwd(), isPackaged: false },
}));

const execute = promisify(execFile);

it('answers Git prompts with the requested field', async () => {
    const session = await new GitCredentialSessionService().open({
        username: 'test-user',
        password: 'test-password',
    });
    try {
        /** @param {string} prompt Prompt from Git. */
        const ask = (prompt) => execute(session.environment.GIT_ASKPASS, [prompt], {
            env: { ...process.env, ...session.environment },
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
                env: {
                    ...process.env,
                    ...session.environment,
                    GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
                    GIT_CONFIG_NOSYSTEM: '1',
                    GIT_TERMINAL_PROMPT: '0',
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
