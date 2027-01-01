import * as fs from 'node:fs';
import * as path from 'node:path';

import type { ElectronAppService } from '@mariodebono/di-electron';
import type { ShellFolderTarget } from '@shared/contracts';
import logger from 'electron-log/main.js';
import { getCurrentAppConfig } from '../config/index.js';

/** Opens a path or named launcher folder, falling back to its nearest existing parent.
 * @param electronApp - Native path opener.
 * @param target - File system path or named launcher folder.
 */
export async function openShellFolder(
    electronApp: Pick<ElectronAppService, 'openPath'>,
    target: ShellFolderTarget,
): Promise<void> {
    let pathToOpen: string;
    if (typeof target === 'string') {
        pathToOpen = path.resolve(target);
    } else if (target.launcherFolder === 'logs') {
        pathToOpen = path.dirname(logger.transports.file.getFile().path);
    } else {
        pathToOpen = getCurrentAppConfig().paths.configDir;
    }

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

/** Opens the file picker at the resolved starting path.
 * @param electronApp - Native dialog service.
 * @param defaultPath - Starting path.
 * @param title - Dialog title.
 * @param filters - File types to display.
 * @param properties - Selection options.
 */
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

/** Opens the directory picker, falling back to an existing parent if creation fails.
 * @param electronApp - Native dialog service.
 * @param defaultPath - Preferred starting directory.
 * @param title - Dialog title.
 * @param filters - File types to display.
 * @param properties - Selection options.
 */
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
