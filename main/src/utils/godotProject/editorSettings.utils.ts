import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import { isIP } from 'node:net';
import { networkInterfaces } from 'node:os';
import * as path from 'node:path';
import type {
    ProjectDebugPortRole,
    ProjectLaunchArgument,
} from '@shared/contracts';
import mustache from 'mustache';
import { isProjectLspPort } from '#launch/project-lsp-port.util';

import { EDITOR_SETTINGS_TEMPLATE_FILENAME } from '../../constants.js';
import { parseGodotProjectFile } from './projectFile.utils.js';

type GodotEditorLaunchConfiguration = {
    execPath: string;
    execFlags: string;
};

type GodotDotNetEditorSettings = {
    externalEditorId: number;
    customLaunchConfiguration?: GodotEditorLaunchConfiguration;
};

export type GodotCodeEditorSettingsUpdate = {
    textEditor: {
        enabled: boolean;
        execPath?: string;
        execFlags?: string;
    };
    dotnet?: GodotDotNetEditorSettings | null;
};

export type CreateNewEditorSettingsOptions = {
    templatePath: string;
    launchPath: string;
    editorConfigFilename: string;
    editorConfigFormat: number;
    codeEditorSettings: GodotCodeEditorSettingsUpdate;
};

const GODOT_DOTNET_DISABLED_EDITOR_ID = 0;
const editorPortKeys: Record<'lsp' | ProjectDebugPortRole, string> = {
    lsp: 'network/language_server/remote_port',
    debugAdapter: 'network/debug_adapter/remote_port',
    remoteDebugger: 'network/debug/remote_port',
};

/** Reads project editor overrides. Godot skips external override files in editor mode.
 * @param projectDir - The project folder Godot will open.
 * @param allowMissingProject - Whether to use editor settings alone if the project file is gone.
 */
async function readProjectSettings(
    projectDir: string,
    allowMissingProject = false,
) {
    const filename = path.join(projectDir, 'project.godot');
    const content = await fs.promises
        .readFile(filename, 'utf8')
        .catch((error: NodeJS.ErrnoException) => {
            if (
                allowMissingProject &&
                error.code === 'ENOENT' &&
                error.path === filename
            )
                return '';
            throw error;
        });
    const settings = new Map<string, string>();
    for (const [section, entries] of parseGodotProjectFile(content)) {
        for (const [key, value] of entries) {
            const name = key.replace(/^"(.*)"$/, '$1');
            settings.set(
                section === 'ROOT' ? name : `${section}/${name}`,
                value,
            );
        }
    }
    return settings;
}

/** Reads a Godot settings file if it exists.
 * @param filename - Path to the settings file.
 */
async function readOptionalSettingsFile(filename: string) {
    try {
        if (!(await fs.promises.stat(filename)).isFile()) return '';
        return await fs.promises.readFile(filename, 'utf8');
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        return '';
    }
}

/** Finds the newest settings file Godot can load from a directory.
 * @param directory - Godot's editor configuration directory.
 * @param minor - Minor version of the editor being launched.
 */
export async function findLatestEditorSettingsFile(
    directory: string,
    minor: number,
): Promise<string | undefined> {
    const files = await fs.promises
        .readdir(directory)
        .catch((error: NodeJS.ErrnoException) => {
            if (error.code !== 'ENOENT') throw error;
            return [];
        });
    const candidates = files
        .flatMap((name) => {
            if (name === 'editor_settings-4.tres') return [{ name, minor: 2 }];
            const match = /^editor_settings-4\.(\d+)\.tres$/.exec(name);
            const version = Number(match?.[1]);
            return version >= 3 && version <= minor
                ? [{ name, minor: version }]
                : [];
        })
        .sort((first, second) => second.minor - first.minor);
    const file = candidates[0];
    return file && path.join(directory, file.name);
}

/** Gets the project override for an editor setting, if present.
 * @param settings - Effective Godot project settings.
 * @param key - Godot editor setting path.
 */
function readProjectEditorOverride(settings: Map<string, string>, key: string) {
    const value = settings.get(`editor_overrides/${key}`);
    return value !== undefined && !/^null(?:\s*;.*)?$/.test(value)
        ? value
        : undefined;
}

/** Gets the Godot 4 minor version from an installed release.
 * @param version - Release tag or base version.
 */
function editorMinorVersion(version: string): number {
    const minor = /^v?4\.(\d+)(?=[.-]|$)/i.exec(version)?.[1];
    return minor === undefined ? Infinity : Number(minor);
}

/** Checks for project overrides that would take precedence over managed ports.
 * @param projectDir - The project folder Godot will open.
 * @param ports - Ports Launcher intends to write to editor settings.
 * @param version - Release tag or base version.
 */
export async function hasConflictingProjectPortOverride(
    projectDir: string,
    ports: Partial<Record<'lsp' | ProjectDebugPortRole, number>>,
    version: string,
): Promise<boolean> {
    const minor = editorMinorVersion(version);
    if (minor < 5) return false;
    const settings = await readProjectSettings(projectDir);
    return Object.entries(editorPortKeys).some(([role, key]) => {
        const port = ports[role as keyof typeof editorPortKeys];
        const value = readProjectEditorOverride(settings, key);
        if (port === undefined || value === undefined) return false;
        const configured = /^(\d+)(?:\s*;.*)?$/.exec(value)?.[1];
        return Number(configured) !== port;
    });
}

/** Resolves the Godot ports the external code editor connects to.
 * @param projectDir - The project folder Godot will open.
 * @param filename - The project's Godot editor settings file.
 * @param arguments_ - The editor's effective launch arguments.
 * @param version - Release tag or base version.
 * @param settingsDirectory - Actual Godot config directory when launching a linked executable.
 */
export async function readEffectiveEditorPorts(
    projectDir: string,
    filename: string,
    arguments_: ProjectLaunchArgument[],
    version: string,
    settingsDirectory?: string,
): Promise<{ lsp: number; debugAdapter: number; lspHost?: string }> {
    const minor = editorMinorVersion(version);
    const settings =
        minor >= 5 ? await readProjectSettings(projectDir) : undefined;
    const directory = settingsDirectory ?? (filename && path.dirname(filename));
    let editorSettings =
        filename && !settingsDirectory
            ? await readOptionalSettingsFile(filename)
            : '';
    if (!editorSettings && directory) {
        const file = await findLatestEditorSettingsFile(directory, minor);
        if (file) editorSettings = await readOptionalSettingsFile(file);
    }
    /** Reads a command line, project, editor or built-in port in precedence order.
     * @param role - Godot service the code editor will connect to.
     * @param option - Command-line option that overrides the port.
     * @param firstMinor - First Godot 4 minor release supporting the flag.
     * @param fallback - Built-in Godot 4 port.
     */
    function port(
        role: 'lsp' | 'debugAdapter',
        option: string,
        firstMinor: number,
        fallback: number,
    ) {
        const key = editorPortKeys[role];
        const argument =
            minor >= firstMinor &&
            arguments_.findLast((row) => row.option === option);
        const override = settings && readProjectEditorOverride(settings, key);
        const effective = argument
            ? Number(argument.value)
            : override !== undefined
              ? Number(/^(\d+)(?:\s*;.*)?$/.exec(override)?.[1])
              : (readEditorPort(editorSettings, key) ?? fallback);
        if (!isProjectLspPort(effective))
            throw new Error('Invalid Godot editor port');
        return effective;
    }
    const { lsp: bindHost } = resolveEditorPortHosts(
        editorSettings,
        settings,
        minor,
        false,
    );
    if (!bindHost) throw new Error('Invalid Godot language server host');
    const lspHost =
        bindHost === '0.0.0.0'
            ? '127.0.0.1'
            : bindHost === '::'
              ? '::1'
              : bindHost;
    return {
        lsp: port('lsp', '--lsp-port', 2, 6005),
        debugAdapter: port('debugAdapter', '--dap-port', 3, 6006),
        ...(lspHost !== '127.0.0.1' ? { lspHost } : {}),
    };
}

/** Matches one top-level editor setting assignment.
 * @param key - Godot editor setting path.
 */
function editorSettingPattern(key: string): RegExp {
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(
        `^[ \\t]*(?:${escaped}|"${escaped}")[ \\t]*=[ \\t]*([^\\r\\n]*)`,
        'm',
    );
}

/** Reads the bind addresses Godot uses after normalising its editor settings.
 * @param filename - The project's existing editor settings file.
 * @param projectDir - Project folder containing any editor overrides.
 * @param version - Release tag or base version.
 * @param includeRemoteDebugger - Whether preflight also checks the game debugger.
 * @param allowMissingProject - Whether removal can use editor settings alone.
 */
export async function readEditorPortHosts(
    filename: string,
    projectDir: string,
    version: string,
    includeRemoteDebugger: boolean,
    allowMissingProject = false,
): Promise<{ lsp: string; remoteDebugger: string }> {
    const content = await fs.promises.readFile(filename, 'utf-8');
    const minor = editorMinorVersion(version);
    const overrides =
        minor >= 5
            ? await readProjectSettings(projectDir, allowMissingProject)
            : undefined;
    return resolveEditorPortHosts(
        content,
        overrides,
        minor,
        includeRemoteDebugger,
    );
}

/** Resolves effective editor bind addresses from the loaded settings.
 * @param content - Godot editor settings text.
 * @param overrides - Project settings, when supported.
 * @param minor - Godot 4 minor version.
 * @param includeRemoteDebugger - Whether to resolve the game debugger address.
 */
function resolveEditorPortHosts(
    content: string,
    overrides: Map<string, string> | undefined,
    minor: number,
    includeRemoteDebugger: boolean,
) {
    const debugKey = 'network/debug/remote_host';
    const lspKey = 'network/language_server/remote_host';
    /** Reads one valid Godot bind address.
     * @param value - Raw Godot setting.
     */
    const parseHost = (value: string): string | undefined => {
        const host = /^"([^"\\]+)"\s*(?:;.*)?$/.exec(value)?.[1];
        if (host === '*') return '::';
        if (host && !host.includes('%') && isIP(host) === 6)
            return new URL(`http://[${host}]/`).hostname.slice(1, -1);
        if (host && isIP(host) === 4) return host;
        return undefined;
    };
    const configured = parseHost(
        editorSettingPattern(debugKey).exec(content)?.[1] ?? '',
    );
    const sharedHost =
        configured &&
        !configured.startsWith('fe80:') &&
        !configured.startsWith('169.254.') &&
        Object.values(networkInterfaces()).some((addresses) =>
            addresses?.some(
                ({ address }) =>
                    parseHost(JSON.stringify(address)) === configured,
            ),
        )
            ? configured
            : '127.0.0.1';
    /** Applies a project host override after Godot's startup normalisation.
     * @param key - Editor setting path.
     * @param fallback - Address Godot uses without the override.
     */
    const effectiveHost = (key: string, fallback: string): string => {
        const override = overrides && readProjectEditorOverride(overrides, key);
        const host = override === undefined ? fallback : parseHost(override);
        if (!host) throw new Error('Invalid Godot debugger host');
        return host;
    };
    const savedLsp = editorSettingPattern(lspKey).exec(content)?.[1];
    const lspHost =
        minor >= 7
            ? sharedHost
            : savedLsp === undefined
              ? '127.0.0.1'
              : (parseHost(savedLsp) ?? '');
    return {
        lsp: effectiveHost(lspKey, lspHost),
        remoteDebugger: includeRemoteDebugger
            ? effectiveHost(debugKey, sharedHost)
            : '127.0.0.1',
    };
}

/** Replaces a setting while preserving the rest of the editor settings file.
 * @param content - Current editor settings text.
 * @param key - Godot editor setting path.
 * @param value - Serialised value, or undefined to remove the setting.
 */
function setEditorSetting(
    content: string,
    key: string,
    value?: string,
): string {
    const pattern = editorSettingPattern(key);
    if (pattern.test(content)) {
        return value === undefined
            ? content.replace(
                  new RegExp(`${pattern.source}(?:\\r?\\n)?`, 'm'),
                  '',
              )
            : content.replace(pattern, () => `${key} = ${value}`);
    }
    if (value === undefined) return content;
    const section = /(^\[resource\][ \t]*)(\r?\n|$)/m;
    const line = `${key} = ${value}`;
    return section.test(content)
        ? content.replace(
              section,
              (_match, heading, newline) =>
                  `${heading}${newline || '\n'}${line}${newline || '\n'}`,
          )
        : `${content.trimEnd()}\n${line}\n`;
}

/** Replaces an editor settings file without exposing a partial write.
 * @param filename - Editor settings file to replace.
 * @param content - Complete editor settings text.
 * @param original - Previously read contents to check before replacing the file.
 */
async function writeEditorSettings(
    filename: string,
    content: string,
    original: string,
): Promise<void> {
    if (content === original) return;
    const tmpPath = `${filename}.${randomUUID()}.tmp`;
    const { mode } = await fs.promises.stat(filename);
    try {
        await fs.promises.writeFile(tmpPath, content, {
            encoding: 'utf-8',
            flag: 'wx',
            mode: mode & 0o777,
        });
        if ((await fs.promises.readFile(filename, 'utf-8')) !== original) {
            throw new Error('Godot editor settings changed while updating');
        }
        await fs.promises.rename(tmpPath, filename);
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
            await fs.promises.unlink(tmpPath).catch(() => undefined);
        }
        throw error;
    }
}

export type GodotEditorPortEdit = {
    role: keyof typeof editorPortKeys;
    port: number | null;
    expected?: number | null;
    requireMatch?: boolean;
};

/** Applies the requested port edits together, preserving values that no longer belong to Launcher.
 * @param filename - The project's editor settings file.
 * @param edits - Desired values and their optional preconditions.
 */
export async function updateGodotEditorPorts(
    filename: string,
    edits: GodotEditorPortEdit[],
) {
    const content = await readEditorSettingsForPortEdit(
        filename,
        edits.every(
            ({ expected, requireMatch }) =>
                expected !== undefined && !requireMatch,
        ),
    );
    const previous: Partial<
        Record<GodotEditorPortEdit['role'], number | null>
    > = {};
    if (content === undefined) return { previous };
    const undo: GodotEditorPortEdit[] = [];
    let updated = content;
    for (const { role, port, expected, requireMatch } of edits) {
        const key = editorPortKeys[role];
        const old = readEditorPort(content, key);
        previous[role] = old;
        if (expected !== undefined && old !== expected) {
            if (requireMatch)
                throw new Error('Godot editor ports changed during launch');
            continue;
        }
        if (old === port) continue;
        updated = setEditorSetting(updated, key, port?.toString());
        undo.push({ role, port: old, expected: port });
    }
    if (!undo.length) return { previous };
    await writeEditorSettings(filename, updated, content);
    return {
        previous,
        rollback: async (): Promise<void> => {
            await updateGodotEditorPorts(filename, undo);
        },
    };
}

/** Reads stored editor ports before rewriting previously owned settings.
 * @param filename - Godot editor settings file.
 */
export async function readStoredEditorPorts(filename: string) {
    const content = await readEditorSettingsForPortEdit(filename, true);
    if (content === undefined) return undefined;
    return {
        lsp: readEditorPort(content, editorPortKeys.lsp),
        debugAdapter: readEditorPort(content, editorPortKeys.debugAdapter),
        remoteDebugger: readEditorPort(content, editorPortKeys.remoteDebugger),
    };
}

/** Reads and validates the editor settings before an owned port edit.
 * @param filename - Godot editor settings file.
 * @param allowMissing - Whether the operation may skip a deleted settings file.
 */
async function readEditorSettingsForPortEdit(
    filename: string,
    allowMissing: boolean,
) {
    try {
        if (
            !(await fs.promises.lstat(path.dirname(filename))).isDirectory() ||
            !(await fs.promises.lstat(filename)).isFile()
        ) {
            throw new Error('Invalid Godot editor settings path');
        }
    } catch (error) {
        if (allowMissing && (error as NodeJS.ErrnoException).code === 'ENOENT')
            return undefined;
        throw error;
    }
    const content = await fs.promises.readFile(filename, 'utf-8');
    if (
        !/^\[gd_resource\b[^\r\n]*\btype="EditorSettings"/.test(content) ||
        !/^\[resource\][ \t]*\r?$/m.test(content)
    ) {
        throw new Error('Invalid Godot editor settings');
    }
    return content;
}

/** Reads a customised port from stored Godot editor settings.
 * @param content - Existing Godot editor settings text.
 * @param key - Godot editor setting name.
 */
function readEditorPort(content: string, key: string): number | null {
    const pattern = editorSettingPattern(key);
    const matches = [...content.matchAll(new RegExp(pattern.source, 'gm'))];
    if (!matches.length) return null;
    const raw = /^(\d+)(?:[ \t]*;.*)?$/.exec(matches[0][1].trim());
    if (matches.length > 1 || !raw) {
        throw new Error('Invalid Godot editor port');
    }
    return Number(raw[1]);
}

/** Restores the source editor port in a copy of Launcher-owned settings.
 * @param content - The editor settings being copied.
 * @param ownedPort - The source project's Launcher-assigned port.
 * @param previousPort - The source editor's setting before Launcher applied its port.
 * @param role - Godot service whose setting should be restored.
 */
export function restoreCopiedEditorLanguageServerPort(
    content: string,
    ownedPort: number,
    previousPort: number | null,
    role: 'lsp' | ProjectDebugPortRole = 'lsp',
): string {
    const key = editorPortKeys[role];
    return readEditorPort(content, key) === ownedPort
        ? setEditorSetting(content, key, previousPort?.toString())
        : content;
}

function serializeGodotString(value: string): string {
    return JSON.stringify(value);
}

function toTemplateDotNetSettings(
    dotnet: GodotCodeEditorSettingsUpdate['dotnet'],
):
    | {
          externalEditorId: number;
          customLaunchConfiguration?: GodotEditorLaunchConfiguration;
      }
    | undefined {
    if (dotnet === undefined) {
        return undefined;
    }

    const resolvedDotNet = dotnet ?? {
        externalEditorId: GODOT_DOTNET_DISABLED_EDITOR_ID,
    };

    return {
        externalEditorId: resolvedDotNet.externalEditorId,
        ...(resolvedDotNet.customLaunchConfiguration
            ? {
                  customLaunchConfiguration: {
                      execPath: serializeGodotString(
                          resolvedDotNet.customLaunchConfiguration.execPath,
                      ),
                      execFlags: serializeGodotString(
                          resolvedDotNet.customLaunchConfiguration.execFlags,
                      ),
                  },
              }
            : {}),
    };
}

export async function createNewEditorSettings({
    templatePath,
    launchPath,
    editorConfigFilename,
    editorConfigFormat,
    codeEditorSettings,
}: CreateNewEditorSettingsOptions): Promise<string> {
    const settingsTemplatePath = path.resolve(
        templatePath,
        EDITOR_SETTINGS_TEMPLATE_FILENAME,
    );
    const template = await fs.promises.readFile(settingsTemplatePath, 'utf-8');

    const editorSettings = mustache.render(template, {
        editorConfigFormat,
        textEditor: {
            enabled: codeEditorSettings.textEditor.enabled,
            execPath: serializeGodotString(
                codeEditorSettings.textEditor.execPath ?? '',
            ),
            execFlags: serializeGodotString(
                codeEditorSettings.textEditor.execFlags ?? '',
            ),
        },
        dotnet: toTemplateDotNetSettings(codeEditorSettings.dotnet),
    });

    const editorDataPath = path.resolve(
        path.dirname(launchPath),
        'editor_data',
    );
    if (!fs.existsSync(editorDataPath)) {
        await fs.promises.mkdir(editorDataPath, { recursive: true });
    }

    const editorSettingsPath = path.resolve(
        editorDataPath,
        editorConfigFilename,
    );
    await fs.promises.writeFile(editorSettingsPath, editorSettings, 'utf-8');

    return editorSettingsPath;
}

export async function updateEditorSettings(
    editorSettingsPath: string,
    updates: GodotCodeEditorSettingsUpdate,
): Promise<void> {
    if (!fs.existsSync(editorSettingsPath)) {
        throw new Error(
            `Editor settings file not found: ${editorSettingsPath}`,
        );
    }

    const original = await fs.promises.readFile(editorSettingsPath, 'utf-8');
    let content = original;
    const settingsMap: Record<string, string> = {};

    if (updates.textEditor.execPath !== undefined) {
        settingsMap['text_editor/external/exec_path'] = serializeGodotString(
            updates.textEditor.execPath,
        );
    }
    if (updates.textEditor.execFlags !== undefined) {
        settingsMap['text_editor/external/exec_flags'] = serializeGodotString(
            updates.textEditor.execFlags,
        );
    }
    settingsMap['text_editor/external/use_external_editor'] =
        updates.textEditor.enabled.toString();

    if (updates.dotnet !== undefined) {
        const dotnet = updates.dotnet ?? {
            externalEditorId: GODOT_DOTNET_DISABLED_EDITOR_ID,
        };
        settingsMap['dotnet/editor/external_editor'] =
            dotnet.externalEditorId.toString();

        if (dotnet.customLaunchConfiguration) {
            settingsMap['dotnet/editor/custom_exec_path'] =
                serializeGodotString(dotnet.customLaunchConfiguration.execPath);
            settingsMap['dotnet/editor/custom_exec_path_args'] =
                serializeGodotString(
                    dotnet.customLaunchConfiguration.execFlags,
                );
        }
    }

    for (const [key, value] of Object.entries(settingsMap)) {
        content = setEditorSetting(content, key, value);
    }

    await writeEditorSettings(editorSettingsPath, content, original);
}
