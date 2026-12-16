import * as fs from 'node:fs';
import * as path from 'node:path';

import type { ElectronAppService } from '@mariodebono/di-electron';

export async function openShellFolder(
    electronApp: Pick<ElectronAppService, 'openPath'>,
    pathToOpen: string,
): Promise<void> {
    // make sure the path is resolved
    pathToOpen = path.resolve(pathToOpen);

    // check if the path exists and keep eating away the parts until we find an existing path
    while (!fs.existsSync(pathToOpen)) {
        const parentPath = path.dirname(pathToOpen);
        if (parentPath === pathToOpen) {
            // reached root and nothing exists
            break;
        }
        pathToOpen = parentPath;
    }

    await electronApp.openPath(pathToOpen);
}

export async function openFileDialog(
    electronApp: Pick<ElectronAppService, 'showOpenDialog'>,
    defaultPath: string,
    title: string = 'Select File',
    filters: Electron.FileFilter[] = [
        { name: 'Any File', extensions: ['*.*'] },
    ],
    properties: Electron.OpenDialogOptions['properties'] = ['openFile'],
): Promise<Electron.OpenDialogReturnValue> {
    return await electronApp.showOpenDialog({
        defaultPath: path.resolve(defaultPath),
        filters,
        title,
        properties,
    });
}

export async function openDirectoryDialog(
    electronApp: Pick<ElectronAppService, 'showOpenDialog'>,
    defaultPath: string,
    title: string = 'Select Folder',
    filters: Electron.FileFilter[] = [],
    properties: Electron.OpenDialogOptions['properties'] = [
        'openDirectory',
        'createDirectory',
        'promptToCreate',
    ],
): Promise<Electron.OpenDialogReturnValue> {
    defaultPath = path.resolve(defaultPath + path.sep);

    if (!fs.existsSync(defaultPath)) {
        try {
            await fs.promises.mkdir(defaultPath, { recursive: true });
        } catch {
            let existingParent = path.dirname(defaultPath);
            while (!fs.existsSync(existingParent)) {
                const parentPath = path.dirname(existingParent);
                if (parentPath === existingParent) {
                    break;
                }
                existingParent = parentPath;
            }
            defaultPath = existingParent;
        }
    }

    return await electronApp.showOpenDialog({
        defaultPath,
        filters,
        title,
        properties,
    });
}
