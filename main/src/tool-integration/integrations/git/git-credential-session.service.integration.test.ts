import { promises as fs } from 'node:fs';
import net from 'node:net';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import {
    createBoundGitCredentialRequest,
    createGitCredentialRequest,
    parseGitCredentialResponse,
} from './git-credential-protocol.util.js';

const windowsHelper = 'C:\\launcher\\godot-launcher-git-askpass.exe';
vi.mock('electron', () => ({
    app: { getAppPath: () => '/workspace/launcher', isPackaged: false },
}));
vi.mock('./git-askpass-executable.util.js', () => ({
    resolveWindowsGitAskPassExecutable: async () => windowsHelper,
}));

import { GitCredentialSessionService } from './git-credential-session.service.js';

describe('GitCredentialSessionService', () => {
    it('keeps credentials out of the process environment', async () => {
        const service = new GitCredentialSessionService();
        const session = await service.open({
            username: 'x-access-token',
            password: 'secret-token',
        });
        onTestFinished(() => session.close());

        expect(JSON.stringify(session.environment)).not.toContain(
            'secret-token',
        );
        expect(session.environment).toMatchObject({
            GIT_ASKPASS_REQUIRE: 'force',
        });
        if (process.platform === 'win32') {
            expect(session.environment.GIT_ASKPASS).toBe(windowsHelper);
        } else {
            expect(session.environment.GIT_ASKPASS).toMatch(/askpass\.sh$/u);
        }
        await expect(
            requestCredential(session.environment, 'username'),
        ).resolves.toBe('x-access-token');
        await expect(
            requestCredential(session.environment, 'password'),
        ).resolves.toBe('secret-token');

        const launcherPath = session.environment.GIT_ASKPASS as string;
        await session.close();
        await session.close();
        if (process.platform !== 'win32') {
            await expect(fs.access(launcherPath)).rejects.toMatchObject({
                code: 'ENOENT',
            });
        }
    });

    it('rejects a request with the wrong session reference', async () => {
        const service = new GitCredentialSessionService();
        const session = await service.open({
            username: 'user',
            password: 'secret',
        });
        onTestFinished(() => session.close());

        await expect(
            requestCredential(
                {
                    ...session.environment,
                    GODOT_LAUNCHER_GIT_CREDENTIAL_SESSION: 'B'.repeat(43),
                },
                'password',
            ),
        ).rejects.toThrow('Git credential response is invalid');
        await session.close();
    });

    it('binds a structured helper session to one exact destination', async () => {
        const service = new GitCredentialSessionService();
        const session = await service.openBound(
            { username: 'x-access-token', password: 'secret-token' },
            'https://github.com/godotlauncher/my-game.git',
        );
        onTestFinished(() => session.close());

        expect(session.environment.GIT_ASKPASS).toBeUndefined();
        expect(session.environment.GIT_ASKPASS_REQUIRE).toBeUndefined();
        expect(session.helper).toMatch(/^!exec /u);
        expect(JSON.stringify(session.environment)).not.toContain(
            'secret-token',
        );
        await expect(
            requestBoundCredential(session.environment, 'password', {
                protocol: 'https',
                host: 'github.com',
                path: 'godotlauncher/my-game.git',
            }),
        ).resolves.toBe('secret-token');
        await session.close();
    });

    it.each([
        {
            protocol: 'http',
            host: 'github.com',
            path: 'godotlauncher/my-game.git',
        },
        {
            protocol: 'https',
            host: 'attacker.example',
            path: 'godotlauncher/my-game.git',
        },
        {
            protocol: 'https',
            host: 'github.com',
            path: 'attacker/my-game.git',
        },
    ])('rejects a bound request for another destination', async (target) => {
        const service = new GitCredentialSessionService();
        const session = await service.openBound(
            { username: 'user', password: 'secret' },
            'https://github.com/godotlauncher/my-game.git',
        );
        onTestFinished(() => session.close());

        await expect(
            requestBoundCredential(session.environment, 'password', target),
        ).rejects.toThrow('Git credential response is invalid');
        await session.close();
    });

    it('rejects an unbound request sent to a bound session', async () => {
        const service = new GitCredentialSessionService();
        const session = await service.openBound(
            { username: 'user', password: 'secret' },
            'https://github.com/godotlauncher/my-game.git',
        );
        onTestFinished(() => session.close());

        await expect(
            requestCredential(session.environment, 'password'),
        ).rejects.toThrow('Git credential response is invalid');
        await session.close();
    });

    it('rejects a bound request with the wrong session reference', async () => {
        const service = new GitCredentialSessionService();
        const session = await service.openBound(
            { username: 'user', password: 'secret' },
            'https://github.com/godotlauncher/my-game.git',
        );
        onTestFinished(() => session.close());

        await expect(
            requestBoundCredential(
                {
                    ...session.environment,
                    GODOT_LAUNCHER_GIT_CREDENTIAL_SESSION: 'B'.repeat(43),
                },
                'password',
                {
                    protocol: 'https',
                    host: 'github.com',
                    path: 'godotlauncher/my-game.git',
                },
            ),
        ).rejects.toThrow('Git credential response is invalid');
        await session.close();
    });

    it('accepts a valid request delivered in separate TCP chunks', async () => {
        const service = new GitCredentialSessionService();
        const session = await service.open({
            username: 'user',
            password: 'secret',
        });
        onTestFinished(() => session.close());

        await expect(
            requestCredential(session.environment, 'password', true),
        ).resolves.toBe('secret');
        await session.close();
    });

    it('closes a client that sends only a partial request', async () => {
        const service = new GitCredentialSessionService();
        const session = await service.open({
            username: 'user',
            password: 'secret',
        });
        onTestFinished(() => session.close());
        const socket = net.createConnection({
            host: '127.0.0.1',
            port: Number(
                session.environment.GODOT_LAUNCHER_GIT_CREDENTIAL_PORT,
            ),
        });
        await new Promise<void>((resolve, reject) => {
            socket.once('connect', resolve);
            socket.once('error', reject);
        });
        socket.write(Buffer.from('GLAP'));
        const closed = new Promise<void>((resolve) =>
            socket.once('close', () => resolve()),
        );

        await session.close();
        await closed;
    });
});

/**
 * Requests one field from a test-owned credential session.
 *
 * @param environment - Opaque credential session environment.
 * @param kind - Credential field requested by the test client.
 * @param splitRequest - Whether to split the request across TCP writes.
 * @returns The credential returned by the test server.
 */
function requestCredential(
    environment: NodeJS.ProcessEnv,
    kind: 'username' | 'password',
    splitRequest = false,
): Promise<string> {
    return new Promise((resolve, reject) => {
        const chunks: Buffer[] = [];
        const socket = net.createConnection(
            {
                host: '127.0.0.1',
                port: Number(environment.GODOT_LAUNCHER_GIT_CREDENTIAL_PORT),
            },
            () => {
                const request = createGitCredentialRequest(
                    environment.GODOT_LAUNCHER_GIT_CREDENTIAL_SESSION ?? '',
                    kind,
                );
                if (splitRequest) {
                    socket.write(request.subarray(0, 10));
                    socket.end(request.subarray(10));
                    return;
                }
                socket.end(request);
            },
        );
        socket.on('data', (chunk: Buffer) => chunks.push(chunk));
        socket.once('end', () => {
            try {
                resolve(parseGitCredentialResponse(Buffer.concat(chunks)));
            } catch (error) {
                reject(error);
            }
        });
        socket.once('error', reject);
    });
}

/**
 * Requests one field for an exact structured destination.
 *
 * @param environment - Opaque bound credential session environment.
 * @param kind - Credential field requested by the test client.
 * @param target - Structured destination supplied by Git.
 * @returns The credential returned by the test server.
 */
function requestBoundCredential(
    environment: NodeJS.ProcessEnv,
    kind: 'username' | 'password',
    target: { protocol: string; host: string; path: string },
): Promise<string> {
    return new Promise((resolve, reject) => {
        const chunks: Buffer[] = [];
        const socket = net.createConnection(
            {
                host: '127.0.0.1',
                port: Number(environment.GODOT_LAUNCHER_GIT_CREDENTIAL_PORT),
            },
            () =>
                socket.end(
                    createBoundGitCredentialRequest(
                        environment.GODOT_LAUNCHER_GIT_CREDENTIAL_SESSION ?? '',
                        kind,
                        target,
                    ),
                ),
        );
        socket.on('data', (chunk: Buffer) => chunks.push(chunk));
        socket.once('end', () => {
            try {
                resolve(parseGitCredentialResponse(Buffer.concat(chunks)));
            } catch (error) {
                reject(error);
            }
        });
        socket.once('error', reject);
    });
}
