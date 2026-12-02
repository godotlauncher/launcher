import path from 'node:path';
import {
    findNodeAtLocation,
    getNodeValue,
    type ParseError,
    parseTree,
} from 'jsonc-parser';
import {
    appendJSONCMember,
    isJSONObject,
    readRegularWorkspaceFile,
    removeJSONCMember,
    setJSONCValue,
    writeGuardedWorkspaceFile,
} from '../codeEditorIntegration/integrations/projectConfigurationJsonc.utils.js';

const portKey = 'godotTools.lsp.serverPort';
const hostKey = 'godotTools.lsp.serverHost';
const loopback = '127.0.0.1';

type WorkspaceEdit = {
    owned: boolean;
    changed: boolean;
    previousPort?: number;
    rollback?: () => Promise<void>;
};
const debugProfileName = 'Godot: Debug via Editor (Launcher)';

/** Defines a VS Code debug profile that connects directly to Godot's built-in DAP.
 * @param port - Godot Debug Adapter port, distinct from its remote game debugger port.
 */
function debugProfile(port: number) {
    return {
        name: debugProfileName,
        type: 'godot',
        request: 'launch',
        // biome-ignore lint/suspicious/noTemplateCurlyInString: Editor workspace variable.
        project: '${workspaceFolder}',
        debugServer: port,
    };
}

/** Adds or updates the Launcher-owned Godot debug profile without modifying user profiles.
 * @param projectPath - Project containing the code editor workspace.
 * @param previousPort - Debug Adapter port last written by Launcher.
 * @param nextPort - Desired Debug Adapter port or undefined to remove the owned profile.
 * @param followGodot - Reuse a matching user profile in Default mode and flag a conflicting one.
 */
export async function syncProjectDebugProfile(
    projectPath: string,
    previousPort: number | undefined,
    nextPort: number | undefined,
    followGodot = false,
): Promise<WorkspaceEdit> {
    if (previousPort === undefined && nextPort === undefined)
        return { owned: false, changed: false };
    const filename = path.join(projectPath, '.vscode', 'launch.json');
    const { original, raw, root, settings, profiles } =
        await readDebugWorkspace(filename);
    const existing = profiles.findIndex(
        (profile) => isJSONObject(profile) && profile.name === debugProfileName,
    );
    const existingMember =
        existing === -1 || !root
            ? undefined
            : findNodeAtLocation(root, ['configurations', existing]);
    if (
        existing !== -1 &&
        profiles
            .slice(existing + 1)
            .some(
                (profile) =>
                    isJSONObject(profile) && profile.name === debugProfileName,
            )
    ) {
        throw new Error(
            'Multiple code editor profiles use the Launcher profile name',
        );
    }
    if (existing !== -1) {
        const profile = profiles[existing];
        const previous =
            previousPort === undefined ? undefined : debugProfile(previousPort);
        const owned =
            previous &&
            isJSONObject(profile) &&
            existingMember?.children?.length === Object.keys(profile).length &&
            Object.keys(profile).length === Object.keys(previous).length &&
            Object.entries(previous).every(
                ([key, value]) => profile[key] === value,
            );
        if (!owned) {
            if (nextPort === undefined) return { owned: false, changed: false };
            if (
                followGodot &&
                isJSONObject(profile) &&
                existingMember?.children?.length ===
                    Object.keys(profile).length &&
                profile.type === 'godot' &&
                profile.request === 'launch' &&
                profile.debugServer === nextPort
            )
                return { owned: false, changed: false };
            throw new Error(
                'A project debug profile already uses the Launcher profile name',
            );
        }
    } else if (followGodot && nextPort !== undefined) {
        const configuredProfiles = profiles.filter(isJSONObject).filter(
            (profile) =>
                profile.type === 'godot' &&
                profile.debugServer !== undefined &&
                (profile.project === undefined ||
                    // biome-ignore lint/suspicious/noTemplateCurlyInString: Editor workspace variable.
                    profile.project === '${workspaceFolder}'),
        );
        if (configuredProfiles.length) {
            if (
                configuredProfiles.some(
                    (profile) => profile.debugServer === nextPort,
                )
            )
                return { owned: false, changed: false };
            throw new Error(
                'The code editor already has a different debug adapter port',
            );
        }
    }
    if (existing === -1 && nextPort === undefined)
        return { owned: false, changed: false };
    if (existing !== -1 && previousPort === nextPort)
        return { owned: true, changed: false };

    let updated: string;
    if (existingMember) {
        updated =
            nextPort === undefined
                ? removeJSONCMember(raw, existingMember)
                : setJSONCValue(
                      raw,
                      ['configurations', existing, 'debugServer'],
                      nextPort,
                  );
    } else if (
        nextPort !== undefined &&
        settings.configurations === undefined
    ) {
        const versioned =
            settings.version === undefined
                ? appendJSONCMember(raw, [], '0.2.0', 'version')
                : raw;
        updated = appendJSONCMember(
            versioned,
            [],
            [debugProfile(nextPort)],
            'configurations',
        );
    } else if (nextPort !== undefined) {
        updated = appendJSONCMember(
            raw,
            ['configurations'],
            debugProfile(nextPort),
        );
    } else return { owned: false, changed: false };

    const rollback = await replaceWorkspaceFile(filename, original, updated);
    return {
        owned: nextPort !== undefined,
        changed: true,
        previousPort: existing === -1 ? undefined : previousPort,
        rollback,
    };
}

/** Reads the workspace debug profiles before changing any managed entry.
 * @param filename - Workspace launch configuration file.
 */
async function readDebugWorkspace(filename: string) {
    const original = await readRegularWorkspaceFile(filename);
    const raw = original ?? '{}\n';
    const errors: ParseError[] = [];
    const root = parseTree(raw.replace(/^\uFEFF/, ' '), errors, {
        allowTrailingComma: true,
    });
    const settings: unknown = root && getNodeValue(root);
    if (
        errors.length ||
        !isJSONObject(settings) ||
        (settings.configurations !== undefined &&
            !Array.isArray(settings.configurations)) ||
        (root?.children?.filter(
            (property) => property.children?.[0]?.value === 'configurations',
        ).length ?? 0) > 1
    ) {
        throw new Error('Invalid code editor debug profiles');
    }

    const profiles: unknown[] = settings.configurations ?? [];
    return { original, raw, root, settings, profiles };
}

/** Validates the workspace JSONC files that removal will edit.
 * @param projectPath - Project being removed.
 * @param workspace - Whether the project owns any LSP settings.
 * @param debugProfile - Whether the project owns a debug profile.
 */
export async function validateProjectPortCleanup(
    projectPath: string,
    workspace: boolean,
    debugProfile: boolean,
) {
    if (workspace) await readWorkspace(projectPath);
    if (debugProfile)
        await readDebugWorkspace(
            path.join(projectPath, '.vscode', 'launch.json'),
        );
}

/** Reads a workspace file and checks its language server keys.
 * @param projectPath - The project containing the workspace settings.
 */
async function readWorkspace(projectPath: string) {
    const filename = path.join(projectPath, '.vscode', 'settings.json');
    const original = await readRegularWorkspaceFile(filename);
    const raw = original ?? '{}\n';
    const errors: ParseError[] = [];
    const root = parseTree(raw.replace(/^\uFEFF/, ' '), errors, {
        allowTrailingComma: true,
    });
    const settings: unknown = root && getNodeValue(root);
    if (errors.length || !isJSONObject(settings)) {
        throw new Error('Invalid code editor workspace settings');
    }
    const keys = new Set<string>();
    for (const property of root?.children ?? []) {
        const key: unknown = property.children?.[0]?.value;
        if (typeof key !== 'string' || !key.startsWith('godotTools.lsp.'))
            continue;
        if (keys.has(key))
            throw new Error('Duplicate language server workspace settings');
        keys.add(key);
    }
    return { filename, original, raw, settings };
}

type WorkspaceHost = { owned?: string; next?: string };

/** Tests whether a workspace host points to the host Godot uses.
 * @param current - Workspace host setting.
 * @param expected - Godot connection address.
 */
function matchesHost(current: unknown, expected: string): boolean {
    return (
        current === expected ||
        (expected === loopback && current === 'localhost')
    );
}

/** Updates unset or Launcher-owned LSP settings.
 * @param projectPath - Project whose code editor settings are used.
 * @param ownedPort - Previous port written by Launcher.
 * @param nextPort - Desired port, or undefined to clear an owned port.
 * @param connection - Previous Launcher-owned host and next Godot connection address.
 */
export async function syncProjectLspWorkspace(
    projectPath: string,
    ownedPort: number | undefined,
    nextPort: number | undefined,
    connection: WorkspaceHost = {},
): Promise<WorkspaceEdit & { ownedHost?: string }> {
    if (
        ownedPort === undefined &&
        nextPort === undefined &&
        connection.owned === undefined
    )
        return { owned: false, changed: false };
    const { filename, original, raw, settings } =
        await readWorkspace(projectPath);
    const currentPort = settings[portKey];
    const currentHost = settings[hostKey];
    const portEditable = currentPort === undefined || currentPort === ownedPort;
    const hostEditable =
        currentHost === undefined || currentHost === connection.owned;
    const expectedHost = connection.next ?? loopback;
    if (nextPort !== undefined) {
        if (settings['godotTools.lsp.headless'] === true)
            throw new Error(
                'The code editor already manages its language server connection',
            );
        if (!portEditable && currentPort !== nextPort)
            throw new Error(
                'The code editor already has a different language server port',
            );
        if (!hostEditable && !matchesHost(currentHost, expectedHost))
            throw new Error(
                'The code editor already has a different language server host',
            );
    }

    const nextHost =
        nextPort !== undefined && expectedHost !== loopback
            ? expectedHost
            : undefined;
    let updated = raw;
    for (const [key, editable, current, next] of [
        [portKey, portEditable, currentPort, nextPort],
        [hostKey, hostEditable, currentHost, nextHost],
    ] as const) {
        if (!editable || current === next) continue;
        const root = parseTree(updated.replace(/^\uFEFF/, ' '), undefined, {
            allowTrailingComma: true,
        });
        const member = root?.children?.find(
            (property) => property.children?.[0]?.value === key,
        );
        updated = member
            ? next === undefined
                ? removeJSONCMember(updated, member)
                : setJSONCValue(updated, [key], next)
            : appendJSONCMember(updated, [], next, key);
    }

    if (updated === raw)
        return {
            owned: portEditable && nextPort !== undefined,
            changed: false,
            ...(hostEditable && nextHost !== undefined
                ? { ownedHost: nextHost }
                : {}),
        };
    const rollback = await replaceWorkspaceFile(filename, original, updated);
    return {
        owned: portEditable && nextPort !== undefined,
        changed: true,
        previousPort: typeof currentPort === 'number' ? currentPort : undefined,
        ...(hostEditable && nextHost !== undefined
            ? { ownedHost: nextHost }
            : {}),
        rollback,
    };
}

/** Replaces workspace JSONC and captures an undo that respects later edits.
 * @param filename - Workspace file being changed.
 * @param original - Source text, or null if the file did not exist.
 * @param updated - Proposed complete JSONC.
 */
async function replaceWorkspaceFile(
    filename: string,
    original: string | null,
    updated: string,
) {
    await writeGuardedWorkspaceFile(filename, original, updated);
    return original === null
        ? undefined
        : () => writeGuardedWorkspaceFile(filename, updated, original);
}
