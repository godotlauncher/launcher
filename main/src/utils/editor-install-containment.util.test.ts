import * as path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
    type EditorInstallValidationError,
    validateExtractedEditor,
} from './editor-install-containment.util.js';

const root = path.resolve('managed-install');
const editorPath = path.join(root, 'Godot');
const files = vi.hoisted(() => ({
    lstat: vi.fn(),
    realpath: vi.fn(),
    stat: vi.fn(),
}));
vi.mock('node:fs', () => ({ promises: files }));

describe('managed editor containment', () => {
    beforeEach(() => {
        files.lstat.mockResolvedValue({
            isDirectory: () => true,
            isSymbolicLink: () => false,
        });
        files.realpath.mockImplementation(async (file) => file);
        files.stat.mockResolvedValue({ isFile: () => true, mode: 0o100755 });
    });

    it('accepts a regular executable inside the managed root', async () => {
        await expect(
            validateExtractedEditor(root, editorPath, 'linux'),
        ).resolves.toBeUndefined();
    });

    it('rejects an editor symlink that resolves outside the managed root', async () => {
        files.realpath.mockImplementation(async (file) =>
            file === editorPath ? path.resolve('outside-editor') : file,
        );

        await expect(
            validateExtractedEditor(root, path.join(root, 'Godot'), 'linux'),
        ).rejects.toMatchObject<Partial<EditorInstallValidationError>>({
            reason: 'outside-install-root',
        });
    });

    it('rejects a non-executable Linux editor', async () => {
        files.stat.mockResolvedValue({ isFile: () => true, mode: 0o100644 });

        await expect(
            validateExtractedEditor(root, editorPath, 'linux'),
        ).rejects.toMatchObject<Partial<EditorInstallValidationError>>({
            reason: 'invalid-editor',
        });
    });
});
