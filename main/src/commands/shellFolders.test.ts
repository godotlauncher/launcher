import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
    openDirectoryDialog,
    openFileDialog,
    openShellFolder,
} from './shellFolders.js';

const fsMocks = vi.hoisted(() => ({
    existsSync: vi.fn(),
    mkdir: vi.fn(),
}));

const electronApp = { showOpenDialog: vi.fn(), openPath: vi.fn() };

vi.mock('electron-log/main.js', () => ({
    default: {
        transports: {
            file: {
                getFile: () => ({
                    path: path.resolve('active-logs', 'main.log'),
                }),
            },
        },
    },
}));

vi.mock('../config/index.js', () => ({
    getCurrentAppConfig: () => ({
        paths: { configDir: path.resolve('active-config') },
    }),
}));

vi.mock('node:fs', () => ({
    existsSync: fsMocks.existsSync,
    promises: {
        mkdir: fsMocks.mkdir,
    },
}));

describe('shellFolders dialog helpers', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        electronApp.showOpenDialog.mockResolvedValue({
            canceled: true,
            filePaths: [],
        });
        fsMocks.existsSync.mockReturnValue(true);
        fsMocks.mkdir.mockResolvedValue(undefined);
    });

    it('opens the directory containing the active log file', async () => {
        await openShellFolder(electronApp, { launcherFolder: 'logs' });
        expect(electronApp.openPath).toHaveBeenCalledWith(
            path.resolve('active-logs'),
        );
    });

    it('opens the active configuration directory', async () => {
        await openShellFolder(electronApp, { launcherFolder: 'config' });
        expect(electronApp.openPath).toHaveBeenCalledWith(
            path.resolve('active-config'),
        );
    });

    it('opens an existing path unchanged', async () => {
        const folder = path.resolve('projects', 'sample');
        await openShellFolder(electronApp, folder);
        expect(electronApp.openPath).toHaveBeenCalledWith(folder);
    });

    it('opens the nearest existing parent of a missing path', async () => {
        const parent = path.resolve('projects');
        fsMocks.existsSync.mockImplementation(
            (candidate) => candidate === parent,
        );
        await openShellFolder(
            electronApp,
            path.join(parent, 'missing', 'file'),
        );
        expect(electronApp.openPath).toHaveBeenCalledWith(parent);
    });

    it('opens file dialogs through the app service', async () => {
        await openFileDialog(electronApp, '/tmp', 'Select File', [
            { name: 'JSON', extensions: ['json'] },
        ]);

        expect(electronApp.showOpenDialog).toHaveBeenCalledWith({
            defaultPath: path.resolve('/tmp'),
            filters: [{ name: 'JSON', extensions: ['json'] }],
            title: 'Select File',
            properties: ['openFile'],
        });
    });

    it('opens directory dialogs through the app service', async () => {
        await openDirectoryDialog(electronApp, '/tmp', 'Select Folder');

        expect(electronApp.showOpenDialog).toHaveBeenCalledWith({
            defaultPath: path.resolve('/tmp'),
            filters: [],
            title: 'Select Folder',
            properties: ['openDirectory', 'createDirectory', 'promptToCreate'],
        });
    });

    it('falls back to an existing parent when the preferred folder cannot be created', async () => {
        const preferredPath = path.resolve('/Users/docs/Godot/Projects');
        const fallbackPath = path.resolve('/Users');
        fsMocks.existsSync.mockImplementation(
            (candidate) => candidate === fallbackPath,
        );
        fsMocks.mkdir.mockRejectedValueOnce(new Error('permission denied'));

        await openDirectoryDialog(electronApp, preferredPath, 'Select Folder');

        expect(fsMocks.mkdir).toHaveBeenCalledWith(preferredPath, {
            recursive: true,
        });
        expect(electronApp.showOpenDialog).toHaveBeenCalledWith({
            defaultPath: fallbackPath,
            filters: [],
            title: 'Select Folder',
            properties: ['openDirectory', 'createDirectory', 'promptToCreate'],
        });
    });
});
