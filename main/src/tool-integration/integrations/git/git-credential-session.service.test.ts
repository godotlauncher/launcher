import { promises as fs } from 'node:fs';
import path from 'node:path';
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    onTestFinished,
    vi,
} from 'vitest';

vi.mock('node:fs', () => ({
    promises: { mkdtemp: vi.fn(), writeFile: vi.fn(), rm: vi.fn() },
}));
vi.mock('node:os', () => ({ default: { tmpdir: () => '/tmp' } }));
vi.mock('node:net', () => ({
    default: {
        createServer: vi.fn(() => ({
            once: vi.fn(),
            removeListener: vi.fn(),
            listen: (_options: unknown, ready: () => void) => ready(),
            address: () => ({ port: 4321 }),
            close: (closed: () => void) => closed(),
        })),
    },
}));

const mocks = vi.hoisted(() => ({
    getAppPath: vi.fn(() => '/workspace/launcher'),
    resolveWindowsExecutable: vi.fn(
        async () => 'C:\\launcher\\godot-launcher-git-askpass.exe',
    ),
}));

vi.mock('electron', () => ({
    app: {
        getAppPath: mocks.getAppPath,
        isPackaged: false,
    },
}));

vi.mock('./git-askpass-executable.util.js', () => ({
    resolveWindowsGitAskPassExecutable: mocks.resolveWindowsExecutable,
}));

import { GitCredentialSessionService } from './git-credential-session.service.js';

describe('GitCredentialSessionService', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('rejects invalid credentials before opening resources', async () => {
        const service = new GitCredentialSessionService();

        await expect(
            service.open({ username: 'user', password: 'secret\nvalue' }),
        ).rejects.toThrow('Git credential is invalid');
        await expect(
            service.open({ username: 'user', password: '€'.repeat(2_731) }),
        ).rejects.toThrow('Git credential is invalid');
        await expect(
            service.openBound(
                { username: 'user', password: 'secret' },
                'http://github.com/owner/repository.git',
            ),
        ).rejects.toThrow('Git credential target is invalid');
    });

    it('creates a rejecting POSIX session without a credential endpoint', async () => {
        const service = new GitCredentialSessionService();
        vi.spyOn(process, 'platform', 'get').mockReturnValue('linux');
        const directory = path.resolve('temporary', 'askpass');
        vi.mocked(fs.mkdtemp).mockResolvedValue(directory);
        const session = await service.openRejecting();
        onTestFinished(() => session.close());

        expect(session.environment).toMatchObject({
            GIT_ASKPASS_REQUIRE: 'force',
        });
        expect(session.environment.GIT_ASKPASS).toMatch(/askpass\.sh$/u);
        expect(
            session.environment.GODOT_LAUNCHER_GIT_CREDENTIAL_PORT,
        ).toBeUndefined();
        await session.close();
        expect(fs.rm).toHaveBeenCalledWith(directory, {
            recursive: true,
            force: true,
        });
    });

    it('uses the verified native executable for an installed Windows runtime', async () => {
        vi.spyOn(process, 'platform', 'get').mockReturnValue('win32');
        mocks.getAppPath.mockReturnValueOnce(
            'C:\\launcher\\resources\\app.asar',
        );
        const service = new GitCredentialSessionService();

        const session = await service.openRejecting();
        onTestFinished(() => session.close());

        expect(session.environment.GIT_ASKPASS).toBe(
            'C:\\launcher\\godot-launcher-git-askpass.exe',
        );
        expect(mocks.resolveWindowsExecutable).toHaveBeenCalledWith(
            expect.objectContaining({
                appPath: 'C:\\launcher\\resources\\app.asar',
                isPackaged: true,
            }),
        );
        await session.close();
    });

    it('quotes the verified Windows executable as a bound helper', async () => {
        vi.spyOn(process, 'platform', 'get').mockReturnValue('win32');
        mocks.resolveWindowsExecutable.mockResolvedValueOnce(
            'C:\\Program Files\\Godot Launcher\\godot-launcher-git-askpass.exe',
        );
        const service = new GitCredentialSessionService();

        const session = await service.openBound(
            { username: 'user', password: 'secret' },
            'https://github.com/godotlauncher/my-game.git',
        );
        onTestFinished(() => session.close());

        expect(session.helper).toBe(
            "!exec 'C:/Program Files/Godot Launcher/godot-launcher-git-askpass.exe'",
        );
        expect(session.environment.GIT_ASKPASS).toBeUndefined();
        await session.close();
    });
});
