import path from 'node:path';
import logger from 'electron-log';
import { type ParseError, parse, parseTree } from 'jsonc-parser';
import {
    appendJSONCMember,
    isJSONObject,
    isRegularWorkspaceFile,
    type JSONObject,
    readJSONCConfig,
    setJSONCValue,
    writeGuardedWorkspaceFile,
} from './projectConfigurationJsonc.utils.js';

type LaunchFile = JSONObject & { configurations?: JSONObject[] };

/** Checks whether a workspace debug configuration can be edited without losing profiles.
 * @param value - Parsed launch file contents.
 */
function isLaunchFile(value: unknown): value is LaunchFile {
    return (
        isJSONObject(value) &&
        (value.configurations === undefined ||
            (Array.isArray(value.configurations) &&
                value.configurations.every(isJSONObject)))
    );
}

/** Adds the Godot Tools launch profile shared by VS Code and VSCodium.
 * @param projectDir - Project folder opened by the code editor.
 */
export async function addGDScriptDebugProfile(
    projectDir: string,
): Promise<string[]> {
    const launchFile = path.join(projectDir, '.vscode', 'launch.json');
    await isRegularWorkspaceFile(launchFile);
    const { parsed, raw, recoveredFiles } = await readJSONCConfig(
        launchFile,
        isLaunchFile,
        (parseErrors) => {
            logger.warn('Recovering invalid code editor launch.json', {
                filePath: launchFile,
                parseErrors,
            });
        },
    );
    const root = raw === null ? undefined : parseTree(raw);
    if (
        (root?.children?.filter(
            (property) => property.children?.[0]?.value === 'configurations',
        ).length ?? 0) > 1
    ) {
        throw new Error(
            'Code editor launch.json contains duplicate configurations keys',
        );
    }
    const configurations = parsed?.configurations ?? [];
    if (
        configurations.some(
            ({ type, request, debugServer }) =>
                type === 'godot' &&
                request === 'launch' &&
                debugServer === undefined,
        )
    )
        return recoveredFiles;

    const names = new Set(configurations.map(({ name }) => name));
    const baseName = 'GDScript: Launch';
    let name = baseName;
    for (let suffix = 2; names.has(name); suffix += 1) {
        name = `${baseName} (${suffix})`;
    }
    const profile = { name, type: 'godot', request: 'launch' };
    const versioned =
        parsed?.version === undefined
            ? setJSONCValue(raw ?? '{}', ['version'], '0.2.0')
            : (raw ?? '{}');
    const updated =
        parsed?.configurations === undefined
            ? setJSONCValue(versioned, ['configurations'], [profile])
            : appendJSONCMember(versioned, ['configurations'], profile);
    const errors: ParseError[] = [];
    const value: unknown = parse(updated.replace(/^\uFEFF/, ' '), errors, {
        allowTrailingComma: true,
    });
    if (errors.length || !isLaunchFile(value))
        throw new Error(
            'Code editor launch profile edit generated invalid JSONC',
        );
    await writeGuardedWorkspaceFile(launchFile, raw, updated);
    return recoveredFiles;
}
