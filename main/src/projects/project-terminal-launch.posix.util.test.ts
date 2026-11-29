import { constants } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const files = vi.hoisted(() => ({
    access: vi.fn(),
    mkdtemp: vi.fn(),
    writeFile: vi.fn(),
    rm: vi.fn(),
}));
vi.mock('node:fs/promises', () => files);
vi.mock('electron', () => ({ app: { getPath: () => '/tmp' } }));

import { createPosixTerminalLaunchScript } from './project-terminal-launch.posix.util.js';

describe('POSIX terminal launch script', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        files.access.mockResolvedValue(undefined);
        files.mkdtemp.mockResolvedValue(path.join('/tmp', 'godot-launch-test'));
        files.writeFile.mockResolvedValue(undefined);
    });

    it('creates a private Linux helper without forcing windowed mode', async () => {
        const executable = "/editors/artist's Godot";
        const scriptPath = await createPosixTerminalLaunchScript(
            executable,
            '/project with spaces',
            false,
            'sh',
        );
        expect(scriptPath).toBe(
            path.join('/tmp', 'godot-launch-test', 'launch.sh'),
        );
        expect(files.access).toHaveBeenCalledWith(executable, constants.X_OK);
        const [, contents, options] = files.writeFile.mock.calls[0];
        expect(contents).toContain(
            "'/editors/artist'\\''s Godot' --path '/project with spaces' -e\n",
        );
        expect(contents).toContain('status=$?');
        expect(contents).toContain('Press Return to finish...');
        expect(contents).toContain('IFS= read -r _answer || true');
        expect(contents).toContain('exit "$status"');
        expect(contents).toContain('trap');
        expect(contents).toContain(`_launch_started='${scriptPath}.started'`);
        expect(contents).toContain('rm -f "$0" "$_launch_started"');
        expect(
            contents.indexOf(': > "$_launch_started" || exit 1'),
        ).toBeLessThan(contents.indexOf("'/editors/artist'"));
        expect(options).toMatchObject({ mode: 0o700, flag: 'wx' });
    });

    it('keeps macOS scripts free of Linux startup markers', async () => {
        await createPosixTerminalLaunchScript(
            '/editor',
            '/project',
            false,
            'command',
        );
        const [, contents] = files.writeFile.mock.calls[0];
        expect(contents).not.toContain('_launch_started');
        expect(contents).toContain(
            'trap \'rm -f "$0"; rmdir "$(dirname "$0")"\' EXIT',
        );
    });

    it('keeps literal values and arguments inside their own quoted tokens', async () => {
        await createPosixTerminalLaunchScript(
            '/editor',
            '/project',
            false,
            'sh',
            ['--log-file', 'output & logs'],
            [
                { name: 'TEXT', value: " £ $HOME ' & " },
                { name: 'EMPTY', value: '' },
            ],
        );
        const [settingsPath, data, options] = files.writeFile.mock.calls[0];
        const [, contents] = files.writeFile.mock.calls[1];
        expect(contents).toContain('ELECTRON_RUN_AS_NODE=1');
        expect(contents).toContain('project-terminal-launch-helper.js');
        expect(settingsPath).toBe(
            path.join('/tmp', 'godot-launch-test', 'environment.json'),
        );
        expect(JSON.parse(data)).toEqual({ TEXT: " £ $HOME ' & ", EMPTY: '' });
        expect(options).toMatchObject({ mode: 0o600, flag: 'wx' });
        expect(contents).not.toContain('$HOME');
        expect(contents).toContain(
            "'/editor' --path '/project' -e '--log-file' 'output & logs'\n",
        );
    });

    it('keeps an editor path containing an equals sign distinct from env assignments', async () => {
        await createPosixTerminalLaunchScript(
            '/project=demo/editor',
            '/project=demo',
            false,
            'sh',
            [],
            [{ name: 'EMPTY', value: '' }],
        );
        const [, contents] = files.writeFile.mock.calls[1];
        expect(contents).toContain('ELECTRON_RUN_AS_NODE=1');
        expect(contents).toContain('project-terminal-launch-helper.js');
        expect(contents).toContain(
            "'/project=demo/editor' --path '/project=demo' -e\n",
        );
    });

    it('rejects an unavailable editor before allocating a helper', async () => {
        files.access.mockRejectedValue(new Error('Missing editor'));
        await expect(
            createPosixTerminalLaunchScript(
                '/missing/editor',
                '/project',
                false,
                'sh',
            ),
        ).rejects.toThrow('Missing editor');
        expect(files.mkdtemp).not.toHaveBeenCalled();
    });
});
