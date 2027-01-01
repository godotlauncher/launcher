import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AtomicJsonFileAdapter } from './atomic-json-file.adapter.js';

const files = vi.hoisted(() => ({
    mkdir: vi.fn(),
    readdir: vi.fn(),
    open: vi.fn(),
    lstat: vi.fn(),
    rename: vi.fn(),
    unlink: vi.fn(),
}));
vi.mock('node:fs', () => ({ promises: files }));

describe('atomic JSON replacement permissions', () => {
    const adapter = new AtomicJsonFileAdapter();
    const target = path.resolve('workspace', 'settings.json');
    const metadata = {
        isFile: () => true,
        ino: 1,
        mode: 0o100640,
        uid: 42,
        gid: 43,
    };
    const handle = {
        writeFile: vi.fn(),
        stat: vi.fn(),
        chmod: vi.fn(),
        sync: vi.fn(),
        close: vi.fn(),
    };

    beforeEach(() => {
        vi.resetAllMocks();
        files.readdir.mockResolvedValue([]);
        files.open.mockResolvedValue(handle);
        files.lstat.mockResolvedValue(metadata);
        files.unlink.mockResolvedValue(undefined);
        handle.close.mockResolvedValue(undefined);
        handle.stat.mockResolvedValue({ uid: metadata.uid, gid: metadata.gid });
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it.each(['linux', 'darwin'] as const)(
        'preserves existing permissions on %s',
        async (platform) => {
            vi.spyOn(process, 'platform', 'get').mockReturnValue(platform);
            await adapter.write(target, '{}', { preserveMode: true });

            const temporary = files.open.mock.calls[0][0];
            expect(files.open).toHaveBeenCalledWith(temporary, 'wx', 0o600);
            expect(handle.chmod).toHaveBeenCalledWith(0o640);
            expect(files.rename).toHaveBeenCalledWith(temporary, target);
        },
    );

    it('avoids POSIX permission operations on Windows', async () => {
        vi.spyOn(process, 'platform', 'get').mockReturnValue('win32');
        await adapter.write(target, '{}', { preserveMode: true });

        expect(files.lstat).not.toHaveBeenCalled();
        expect(handle.chmod).not.toHaveBeenCalled();
        expect(files.rename).toHaveBeenCalledWith(
            files.open.mock.calls[0][0],
            target,
        );
    });

    it('rejects a replaced POSIX target even when its permissions match', async () => {
        vi.spyOn(process, 'platform', 'get').mockReturnValue('linux');
        await expect(
            adapter.write(target, '{}', {
                preserveMode: true,
                beforeReplace: async () => {
                    files.lstat.mockResolvedValue({ ...metadata, ino: 2 });
                },
            }),
        ).rejects.toThrow('File changed during replacement');

        expect(files.rename).not.toHaveBeenCalled();
        expect(files.unlink).toHaveBeenCalledExactlyOnceWith(
            files.open.mock.calls[0][0],
        );
    });
});
