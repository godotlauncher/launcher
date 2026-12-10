import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type {
    InstalledRelease,
    LaunchPath,
    ProjectDetails,
} from '@shared/contracts';
import logger from 'electron-log';
import { EDITOR_CONFIG_DIRNAME } from '../constants.js';
import { linkedGodotSettingsDirectory } from '../projects/project-lsp-port.util.js';
import { findLatestEditorSettingsFile } from './godotProject/editorSettings.utils.js';
import { getReleaseBaseVersion } from './projectLauncherConfig.utils.js';

/**
 * Removes a project's editor targets, including links to a deleted install.
 *
 * @param project - Project whose editor targets should be removed.
 */
export async function removeProjectEditorLinux(
    project: ProjectDetails,
): Promise<void> {
    if (!project.launch_path) {
        logger.debug('Skipping Linux project editor removal: missing path');
        return;
    }

    await fs.promises.rm(project.launch_path, { force: true });
    if (project.release.mono) {
        const sharpDir = path.resolve(
            path.dirname(project.launch_path),
            'GodotSharp',
        );
        await fs.promises.rm(sharpDir, { force: true });
    }
}

/** Places a regular executable beside the project's self-contained marker.
 * @param source - Registered editor executable, possibly a symlink.
 * @param destination - New project executable.
 */
async function linkOrCopyEditor(source: string, destination: string) {
    const executable = await fs.promises.realpath(source);
    try {
        await fs.promises.link(executable, destination);
    } catch {
        await fs.promises.copyFile(
            executable,
            destination,
            fs.constants.COPYFILE_EXCL,
        );
    }
}

/** Checks whether two paths refer to the same file, including a dangling symlink.
 * @param first - First path to inspect.
 * @param second - Second path to inspect.
 */
async function sameFile(first: string, second: string) {
    if (first === second) return true;
    try {
        const firstFile = await fs.promises.lstat(first, { bigint: true });
        const secondFile = await fs.promises.lstat(second, { bigint: true });
        return (
            firstFile.dev === secondFile.dev && firstFile.ino === secondFile.ino
        );
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
        throw error;
    }
}

/** Replaces an executable only after its new file is ready.
 * @param source - Installed editor executable.
 * @param entry - Project executable to replace.
 * @param beforeReplace - Optional work that still needs the old entry in place.
 */
async function replaceEditor(
    source: string,
    entry: string,
    beforeReplace?: () => Promise<void>,
) {
    const replacement = path.join(
        path.dirname(entry),
        `.editor-repair-${randomUUID()}`,
    );
    try {
        await linkOrCopyEditor(source, replacement);
        await beforeReplace?.();
        await fs.promises.rename(replacement, entry);
    } finally {
        await fs.promises.rm(replacement, { force: true });
    }
}

/** Copies the linked editor's preferences only into an empty project profile.
 * @param project - Project being repaired.
 * @param environment - Environment used to launch Godot.
 */
async function copyPreviousSettings(
    project: ProjectDetails,
    environment: NodeJS.ProcessEnv,
) {
    const local = path.join(path.dirname(project.launch_path), 'editor_data');
    await fs.promises.mkdir(local, { recursive: true });
    const files = await fs.promises.readdir(local);
    if (files.some((name) => /^editor_settings(?:-[\d.]+)?\.tres$/.test(name)))
        return;
    const minor = /^4\.(\d+)/.exec(getReleaseBaseVersion(project.release))?.[1];
    if (minor === undefined) return;
    const shared = await linkedGodotSettingsDirectory(
        project.release.editor_path,
        project.path,
        environment,
    );
    try {
        const file = await findLatestEditorSettingsFile(shared, Number(minor));
        if (!file) return;
        if (!(await fs.promises.lstat(local)).isDirectory())
            throw new Error(
                'Cannot copy editor settings into a linked directory',
            );
        await fs.promises.copyFile(
            file,
            path.join(local, path.basename(file)),
            fs.constants.COPYFILE_EXCL,
        );
    } catch (error) {
        const { code } = error as NodeJS.ErrnoException;
        if (code !== 'ENOENT' && code !== 'EEXIST') throw error;
    }
}

/** Replaces a launcher-created Linux symlink before launching its editor.
 * @param project - Stored project with a linked executable.
 * @param environment - Environment used to launch Godot.
 */
export async function repairLinkedLinuxEditor(
    project: ProjectDetails,
    environment: NodeJS.ProcessEnv,
) {
    const entry = project.launch_path;
    const source = project.release.editor_path;
    const directory = path.dirname(entry);
    if (
        path.basename(path.dirname(directory)) !== EDITOR_CONFIG_DIRNAME ||
        path.basename(entry) !== path.basename(source) ||
        !fs.existsSync(path.join(directory, '._sc_'))
    )
        return;

    const target = await fs.promises.readlink(entry);
    if (target !== source) {
        // The old hard-link fast path could also link the registered symlink itself.
        if (!(await sameFile(source, entry))) return;
        // A directory alias can also expose the installed symlink at this path.
        if (
            (await fs.promises.realpath(directory)) ===
            (await fs.promises.realpath(path.dirname(source)))
        )
            return;
    }

    await replaceEditor(source, entry, async () => {
        await copyPreviousSettings(project, environment);
        if ((await fs.promises.readlink(entry)) !== target)
            throw new Error('Project editor link changed during repair');
    });
}

/** Sets up a project's Linux editor and its .NET companion when needed.
 * @param projectEditorPath - Project's self-contained editor directory.
 * @param release - Editor to assign.
 * @param previousRelease - Previous editor to remove.
 */
export async function setProjectEditorReleaseLinux(
    projectEditorPath: string,
    release: InstalledRelease,
    previousRelease?: InstalledRelease,
): Promise<LaunchPath> {
    const baseFileName = path.basename(release.editor_path);
    const srcBinPath = path.resolve(release.editor_path);
    const dstBinPath = path.resolve(projectEditorPath, baseFileName);
    const previous = previousRelease?.editor_path;
    const previousBinPath =
        previous && path.resolve(projectEditorPath, path.basename(previous));
    if (previousBinPath && (await sameFile(previousBinPath, dstBinPath))) {
        await replaceEditor(srcBinPath, previousBinPath);
        if (previousBinPath !== dstBinPath)
            await fs.promises.rename(previousBinPath, dstBinPath);
    } else {
        if (
            !fs.existsSync(dstBinPath) &&
            (previousBinPath || fs.existsSync(srcBinPath))
        ) {
            await linkOrCopyEditor(srcBinPath, dstBinPath);
        }
        if (previousBinPath)
            await fs.promises.rm(previousBinPath, { force: true });
    }

    const dstSharpDir = path.resolve(projectEditorPath, 'GodotSharp');
    if (previous && previousRelease.mono && fs.existsSync(dstSharpDir))
        await fs.promises.unlink(dstSharpDir);
    if (release.mono) {
        const srcSharpDir = path.resolve(release.install_path, 'GodotSharp');

        if (!fs.existsSync(dstSharpDir)) {
            if (fs.existsSync(srcSharpDir)) {
                await fs.promises.symlink(srcSharpDir, dstSharpDir, 'dir');
            }
        }
    }

    return dstBinPath;
}
