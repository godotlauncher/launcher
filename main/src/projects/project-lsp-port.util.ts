import { existsSync } from 'node:fs';
import { lstat, realpath } from 'node:fs/promises';
import { createServer } from 'node:net';
import path from 'node:path';
import { t } from '../i18n/index.js';

/** Checks whether Godot can find the self-contained profile beside its executable.
 * @param launchPath - Project's Godot executable path.
 */
export async function usesLinkedGodotOnLinux(
    launchPath: string,
): Promise<boolean> {
    if (process.platform !== 'linux' || !launchPath) return false;
    try {
        return (await lstat(launchPath)).isSymbolicLink();
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
        throw error;
    }
}

/** Finds the settings directory used by a linked Linux Godot executable.
 * @param launchPath - Project's Godot executable link.
 * @param projectPath - Directory Godot opens.
 * @param environment - Environment Godot will launch with.
 */
export async function linkedGodotSettingsDirectory(
    launchPath: string,
    projectPath: string,
    environment: NodeJS.ProcessEnv,
): Promise<string> {
    const executableDirectory = path.dirname(await realpath(launchPath));
    if (
        existsSync(path.join(executableDirectory, '._sc_')) ||
        existsSync(path.join(executableDirectory, '_sc_'))
    ) {
        return path.join(executableDirectory, 'editor_data');
    }
    const xdg = environment.XDG_CONFIG_HOME;
    const config =
        xdg && path.isAbsolute(xdg)
            ? xdg
            : environment.HOME
              ? path.resolve(projectPath, environment.HOME, '.config')
              : projectPath;
    return path.join(config, 'godot');
}

/** Tries to bind a local port, releasing the socket before returning.
 * @param port - Requested port, or zero to let the OS choose.
 * @param host - Address Godot will bind to.
 */
export function probeProjectLspPort(
    port: number,
    host = '127.0.0.1',
): Promise<number | null> {
    return new Promise((resolve, reject) => {
        const server = createServer();
        server.once('error', (error: NodeJS.ErrnoException) => {
            if (error.code === 'EADDRINUSE') {
                resolve(null);
            } else if (error.code === 'EACCES') {
                reject(
                    new Error(
                        t('projects:messages.lspLaunch.portPermissionDenied', {
                            port,
                        }),
                        { cause: error },
                    ),
                );
            } else reject(error);
        });
        server.listen({ port, host, exclusive: true }, () => {
            const address = server.address();
            server.close((error) => {
                if (error) return reject(error);
                resolve(
                    address && typeof address === 'object'
                        ? address.port
                        : null,
                );
            });
        });
    });
}

/** Finds an OS-selected port outside the ports assigned to other projects.
 * @param reserved - Ports already assigned to other projects.
 * @param host - Address Godot will bind to.
 */
export async function selectProjectLspPort(
    reserved: Set<number>,
    host?: string,
): Promise<number> {
    for (let attempt = 0; attempt < 32; attempt += 1) {
        const port = await probeProjectLspPort(0, host);
        if (
            port !== null &&
            ![6005, 6006, 6007, 6008].includes(port) &&
            !reserved.has(port)
        ) {
            return port;
        }
    }
    throw new Error('No free GDScript language server port was found.');
}
