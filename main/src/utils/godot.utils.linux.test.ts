import * as path from 'node:path';
import type { InstalledRelease, ProjectDetails } from '@shared/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
    removeProjectEditorLinux,
    repairLinkedLinuxEditor,
    setProjectEditorReleaseLinux,
} from './godot.utils.linux.js';

const fsMocks = vi.hoisted(() => ({
    existsSync: vi.fn(),
    promises: {
        mkdir: vi.fn(),
        lstat: vi.fn(),
        realpath: vi.fn(async (file: string) => file),
        readdir: vi.fn(),
        readlink: vi.fn(),
        rename: vi.fn(),
        copyFile: vi.fn(),
        link: vi.fn(),
        symlink: vi.fn(),
        unlink: vi.fn(),
        rm: vi.fn(),
    },
}));

vi.mock('node:fs', () => ({
    constants: { COPYFILE_EXCL: 1 },
    existsSync: fsMocks.existsSync,
    promises: fsMocks.promises,
    default: {
        existsSync: fsMocks.existsSync,
        promises: fsMocks.promises,
    },
}));

vi.mock('../projects/project-lsp-port.util.js', () => ({
    linkedGodotSettingsDirectory: async () => path.resolve('shared'),
}));

vi.mock('electron-log', () => ({
    default: {
        debug: vi.fn(),
    },
}));

describe('godot.utils.linux', () => {
    const missingRelease: InstalledRelease = {
        version: '4.6-missing',
        base_version: '4.6',
        flavor: 'gdscript',
        version_number: 4.6,
        install_path: '',
        editor_path: '',
        platform: 'linux',
        arch: 'x64',
        mono: false,
        prerelease: true,
        config_version: 5,
        published_at: null,
        valid: false,
        source: 'custom',
    };

    beforeEach(() => {
        vi.clearAllMocks();
        fsMocks.existsSync.mockReturnValue(false);
        fsMocks.promises.copyFile.mockResolvedValue(undefined);
        fsMocks.promises.link.mockResolvedValue(undefined);
        fsMocks.promises.symlink.mockResolvedValue(undefined);
        fsMocks.promises.unlink.mockResolvedValue(undefined);
        fsMocks.promises.rm.mockResolvedValue(undefined);
    });

    const directory = path.resolve('.editor_config', 'Demo');
    const source = path.resolve('installed', 'Godot');
    const entry = path.join(directory, 'Godot');
    const project = {
        launch_path: entry,
        release: { ...missingRelease, editor_path: source },
    } as ProjectDetails;

    it('copies the resolved executable when the hard link fails', async () => {
        const executable = path.resolve('actual', 'Godot');
        fsMocks.existsSync.mockImplementation((file) => file === source);
        fsMocks.promises.realpath.mockResolvedValueOnce(executable);
        fsMocks.promises.link.mockRejectedValueOnce(new Error('cross-device'));
        await setProjectEditorReleaseLinux(directory, project.release);
        expect(fsMocks.promises.link).toHaveBeenCalledWith(executable, entry);
        expect(fsMocks.promises.copyFile).toHaveBeenCalledWith(
            executable,
            entry,
            1,
        );
        expect(fsMocks.promises.symlink).not.toHaveBeenCalled();
    });

    it.each([false, true])(
        'repairs a legacy link and preserves settings (local settings present: %s)',
        async (hasSettings) => {
            const filename = 'editor_settings-4.5.tres';
            fsMocks.existsSync.mockImplementation(
                (file) => file === path.join(directory, '._sc_'),
            );
            fsMocks.promises.readlink.mockResolvedValue(source);
            fsMocks.promises.lstat.mockResolvedValue({
                isDirectory: () => !hasSettings,
            });
            fsMocks.promises.readdir
                .mockResolvedValue(['editor_settings-4.7.tres', filename])
                .mockResolvedValueOnce(hasSettings ? [filename] : []);
            await repairLinkedLinuxEditor(project, {});
            if (hasSettings)
                expect(fsMocks.promises.copyFile).not.toHaveBeenCalled();
            else
                expect(fsMocks.promises.copyFile).toHaveBeenCalledWith(
                    path.resolve('shared', filename),
                    path.join(directory, 'editor_data', filename),
                    1,
                );
            const [[, replacement]] = fsMocks.promises.link.mock.calls;
            expect(replacement).not.toBe(entry);
            expect(fsMocks.promises.rename).toHaveBeenCalledWith(
                replacement,
                entry,
            );
        },
    );

    it('keeps the original link if preparing the replacement fails', async () => {
        fsMocks.existsSync.mockReturnValue(true);
        fsMocks.promises.readlink.mockResolvedValue(source);
        fsMocks.promises.link.mockRejectedValueOnce(new Error('cross-device'));
        fsMocks.promises.copyFile.mockRejectedValueOnce(new Error('disk full'));
        await expect(repairLinkedLinuxEditor(project, {})).rejects.toThrow(
            'disk full',
        );
        expect(fsMocks.promises.rename).not.toHaveBeenCalled();
        expect(fsMocks.promises.rm).not.toHaveBeenCalledWith(
            entry,
            expect.anything(),
        );
    });

    it.each(['Godot', 'OtherGodot'])(
        'keeps the previous editor when copying the new %s executable fails',
        async (name) => {
            const next = {
                ...project.release,
                editor_path: path.resolve('next', name),
            };
            fsMocks.existsSync.mockImplementation(
                (file) => file === entry || file === next.editor_path,
            );
            fsMocks.promises.lstat.mockRejectedValue(
                Object.assign(new Error('missing'), { code: 'ENOENT' }),
            );
            fsMocks.promises.link.mockRejectedValueOnce(
                new Error('cross-device'),
            );
            fsMocks.promises.copyFile.mockRejectedValueOnce(
                new Error('disk full'),
            );
            await expect(
                setProjectEditorReleaseLinux(directory, next, project.release),
            ).rejects.toThrow('disk full');
            expect(fsMocks.promises.rename).not.toHaveBeenCalled();
            expect(fsMocks.promises.rm).not.toHaveBeenCalledWith(
                entry,
                expect.anything(),
            );
        },
    );

    it('replaces the editor when its new name differs only in case on the same volume entry', async () => {
        const next = {
            ...project.release,
            editor_path: path.resolve('next', 'godot'),
        };
        fsMocks.promises.lstat.mockResolvedValue({ dev: 1n, ino: 2n });
        await setProjectEditorReleaseLinux(directory, next, project.release);
        expect(fsMocks.promises.link).toHaveBeenCalledWith(
            next.editor_path,
            expect.any(String),
        );
        expect(fsMocks.promises.rename).toHaveBeenLastCalledWith(
            entry,
            path.join(directory, 'godot'),
        );
        expect(fsMocks.promises.rm).not.toHaveBeenCalledWith(
            entry,
            expect.anything(),
        );
    });

    it('leaves the registered executable alone when the profile points to its installation', async () => {
        fsMocks.existsSync.mockReturnValue(true);
        fsMocks.promises.readlink.mockResolvedValue('actual-godot');
        fsMocks.promises.lstat.mockResolvedValue({ dev: 1n, ino: 2n });
        fsMocks.promises.realpath.mockResolvedValueOnce(path.dirname(source));
        await repairLinkedLinuxEditor(project, {});
        expect(fsMocks.promises.link).not.toHaveBeenCalled();
        expect(fsMocks.promises.rename).not.toHaveBeenCalled();
    });

    it('skips removing a project with no launch path', async () => {
        await removeProjectEditorLinux({
            launch_path: '',
            release: missingRelease,
        } as ProjectDetails);

        expect(fsMocks.existsSync).not.toHaveBeenCalled();
        expect(fsMocks.promises.unlink).not.toHaveBeenCalled();
        expect(fsMocks.promises.rm).not.toHaveBeenCalled();
    });

    it('removes dangling project editor and .NET links after their installation is deleted', async () => {
        const launchPath =
            '/home/demo/Godot/Editors/.editor_config/CozyBuilder/Godot';
        fsMocks.existsSync.mockReturnValue(false);

        await removeProjectEditorLinux({
            launch_path: launchPath,
            release: { ...missingRelease, mono: true },
        } as ProjectDetails);

        expect(fsMocks.promises.rm).toHaveBeenCalledWith(launchPath, {
            force: true,
        });
        expect(fsMocks.promises.rm).toHaveBeenCalledWith(
            '/home/demo/Godot/Editors/.editor_config/CozyBuilder/GodotSharp',
            { force: true },
        );
    });

    it('does not unlink the project editor directory for a missing previous release', async () => {
        await setProjectEditorReleaseLinux(
            '/home/demo/Godot/Editors/.editor_config/CozyBuilder',
            {
                ...missingRelease,
                version: '4.6-stable',
                editor_path: '/opt/godot/Godot',
                valid: true,
            },
            missingRelease,
        );

        expect(fsMocks.promises.unlink).not.toHaveBeenCalled();
        expect(fsMocks.promises.rm).not.toHaveBeenCalled();
    });
});
