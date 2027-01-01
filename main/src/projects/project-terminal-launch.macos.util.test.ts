import { constants } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const processMocks = vi.hoisted(() => ({
    execFile: vi.fn(),
}));
const fileMocks = vi.hoisted(() => ({
    access: vi.fn(),
    mkdtemp: vi.fn(),
    rm: vi.fn(),
    writeFile: vi.fn(),
}));

vi.mock('node:child_process', () => ({ execFile: processMocks.execFile }));
vi.mock('node:fs/promises', () => fileMocks);
vi.mock('electron', () => ({
    app: { getPath: vi.fn(() => '/tmp') },
}));

import {
    createMacOSTerminalLaunchScript,
    openMacOSTerminalLaunchScript,
} from './project-terminal-launch.macos.util.js';
import { removePosixTerminalLaunchScript } from './project-terminal-launch.posix.util.js';

describe('macOS terminal launch script', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        processMocks.execFile.mockImplementation(
            (_command, _args, _options, callback) => {
                callback(
                    null,
                    JSON.stringify({ CFBundleExecutable: 'Custom Godot' }),
                    '',
                );
            },
        );
        fileMocks.access.mockResolvedValue(undefined);
        fileMocks.mkdtemp.mockResolvedValue('/tmp/godot-launch-123456');
        fileMocks.writeFile.mockResolvedValue(undefined);
        fileMocks.rm.mockResolvedValue(undefined);
    });

    it('uses the bundle executable and quotes paths with spaces and apostrophes', async () => {
        const scriptPath = await createMacOSTerminalLaunchScript(
            "/editors/Mario's Godot.app",
            "/projects/artist's demo",
            true,
        );

        expect(processMocks.execFile).toHaveBeenCalledWith(
            '/usr/bin/plutil',
            [
                '-convert',
                'json',
                '-o',
                '-',
                path.join(
                    "/editors/Mario's Godot.app",
                    'Contents',
                    'Info.plist',
                ),
            ],
            expect.objectContaining({ encoding: 'utf8' }),
            expect.any(Function),
        );
        const executable = path.join(
            "/editors/Mario's Godot.app",
            'Contents',
            'MacOS',
            'Custom Godot',
        );
        expect(fileMocks.access).toHaveBeenCalledWith(
            executable,
            constants.X_OK,
        );
        expect(scriptPath).toBe(
            path.join('/tmp/godot-launch-123456', 'launch.command'),
        );
        const [writtenPath, script, options] =
            fileMocks.writeFile.mock.calls[0];
        expect(writtenPath).toBe(scriptPath);
        expect(script).toContain(
            `'${executable.replaceAll("'", "'\\''")}' --path '/projects/artist'\\''s demo' -e -w`,
        );
        expect(script).toContain('IFS= read -r _answer || true');
        expect(options).toEqual(
            expect.objectContaining({ mode: 0o700, flag: 'wx' }),
        );
    });

    it('rejects invalid executable names before creating a script', async () => {
        processMocks.execFile.mockImplementation(
            (_command, _args, _options, callback) => {
                callback(
                    null,
                    JSON.stringify({ CFBundleExecutable: '../Godot' }),
                    '',
                );
            },
        );

        await expect(
            createMacOSTerminalLaunchScript(
                '/editors/Godot.app',
                '/game',
                false,
            ),
        ).rejects.toThrow('no valid executable name');
        expect(fileMocks.mkdtemp).not.toHaveBeenCalled();
    });

    it('cleans the private directory if writing fails', async () => {
        fileMocks.writeFile.mockRejectedValue(new Error('Disk full'));

        await expect(
            createMacOSTerminalLaunchScript(
                '/editors/Godot.app',
                '/game',
                false,
            ),
        ).rejects.toThrow('Disk full');
        expect(fileMocks.rm).toHaveBeenCalledWith('/tmp/godot-launch-123456', {
            recursive: true,
            force: true,
        });
    });

    it('removes an unused script directory when Terminal cannot start', async () => {
        await removePosixTerminalLaunchScript(
            '/tmp/godot-launch-123456/launch.command',
        );
        expect(fileMocks.rm).toHaveBeenCalledWith('/tmp/godot-launch-123456', {
            recursive: true,
            force: true,
        });
    });

    it('waits for open to finish dispatching the script to Terminal', async () => {
        processMocks.execFile.mockImplementation(() => undefined);
        let settled = false;
        const dispatch = openMacOSTerminalLaunchScript(
            '/tmp/launch.command',
        ).then(() => {
            settled = true;
        });
        await Promise.resolve();
        expect(settled).toBe(false);
        expect(processMocks.execFile).toHaveBeenCalledWith(
            '/usr/bin/open',
            [
                '-a',
                '/System/Applications/Utilities/Terminal.app',
                '/tmp/launch.command',
            ],
            { timeout: 5000 },
            expect.any(Function),
        );

        processMocks.execFile.mock.calls[0][3](null, '', '');
        await expect(dispatch).resolves.toBeUndefined();
    });

    it.each([
        Object.assign(new Error('open exited with code 1'), { code: 1 }),
        Object.assign(new Error('open was killed'), { signal: 'SIGTERM' }),
        Object.assign(new Error('open could not start'), { code: 'ENOENT' }),
    ])('rejects failed open dispatch: %s', async (error) => {
        processMocks.execFile.mockImplementation(
            (_command, _args, _options, callback) => {
                callback(error, '', '');
            },
        );
        await expect(
            openMacOSTerminalLaunchScript('/tmp/launch.command'),
        ).rejects.toBe(error);
    });

    it('rejects a synchronous dispatch error', async () => {
        const error = new Error('Cannot spawn open');
        processMocks.execFile.mockImplementation(() => {
            throw error;
        });
        await expect(
            openMacOSTerminalLaunchScript('/tmp/launch.command'),
        ).rejects.toBe(error);
    });
});
