import * as fs from 'node:fs';
import type { RendererType } from '@shared/contracts';

export type GodotProjectFile = Map<string, Map<string, string>>;

/** Parses Godot configuration without truncating equals signs in values.
 * @param fileContent - Complete project.godot source.
 */
export function parseGodotProjectFile(fileContent: string): GodotProjectFile {
    const sections: GodotProjectFile = new Map<string, Map<string, string>>();

    let currentSection = 'ROOT';
    sections.set('ROOT', new Map<string, string>());

    fileContent
        .replaceAll('\r', '')
        .split('\n')
        .forEach((line) => {
            const trimmedLine = line.trim();
            if (
                trimmedLine.startsWith(';') ||
                trimmedLine.startsWith('#') ||
                trimmedLine.length === 0
            ) {
                return;
            }

            const sectionMatch = trimmedLine.match(
                /^\[([^\]]+)\](?:\s*[;#].*)?$/,
            );
            if (sectionMatch) {
                const section = sectionMatch[1].trim();
                currentSection = section;
                if (!sections.has(section)) {
                    sections.set(section, new Map<string, string>());
                }
                return;
            }

            const separator = line.indexOf('=');
            const key = separator < 0 ? '' : line.slice(0, separator);
            const value = separator < 0 ? '' : line.slice(separator + 1);
            if (key && value) {
                sections.get(currentSection)?.set(key.trim(), value.trim());
            }
        });

    return sections;
}

export function serializeGodotProjectFile(
    parsedProjectFile: GodotProjectFile,
): string {
    let serialized = '';
    parsedProjectFile.forEach((section, sectionName) => {
        serialized += sectionName === 'ROOT' ? '\n' : `\n[${sectionName}]\n`;
        section.forEach((value, key) => {
            serialized += `${key}=${value}\n`;
        });
    });

    return serialized;
}

export async function writeProjectFile(
    projectPath: string,
    parsedProjectFile: GodotProjectFile,
): Promise<void> {
    const serialized = serializeGodotProjectFile(parsedProjectFile);
    await fs.promises.writeFile(projectPath, serialized, 'utf-8');
}

// Godot 4.5+ can use the dummy renderer in builds without graphics support.
type ProjectFileRenderer = RendererType[5] | 'DUMMY' | 'Unknown';

/** Reads the rendering method from a project file.
 * @param projectPath - Path to project.godot.
 */
export async function getProjectRendererFromPath(
    projectPath: string,
): Promise<ProjectFileRenderer> {
    const projectFile = await fs.promises.readFile(projectPath, 'utf-8');
    return getProjectRendererFromParsed(parseGodotProjectFile(projectFile));
}

/** Resolves the rendering method, defaulting to Forward+ when omitted.
 * @param parsedProject - Parsed project.godot sections.
 */
export async function getProjectRendererFromParsed(
    parsedProject: GodotProjectFile,
): Promise<ProjectFileRenderer> {
    const version = parsedProject.get('ROOT')?.get('config_version');

    if (version !== '5') {
        return 'Unknown';
    }

    const rawMethod =
        parsedProject.get('rendering')?.get('renderer/rendering_method') ??
        'forward_plus';
    const method = rawMethod.replaceAll('"', '').trim();

    switch (method) {
        case 'forward_plus':
            return 'FORWARD_PLUS';
        case 'mobile':
            return 'MOBILE';
        case 'gl_compatibility':
            return 'COMPATIBLE';
        case 'dummy':
            return 'DUMMY';
        default:
            return 'Unknown';
    }
}

export async function getProjectConfigVersionFromParsed(
    parsedProject: GodotProjectFile,
): Promise<number> {
    return +(parsedProject.get('ROOT')?.get('config_version') || '0');
}

/**
 * Reads the Godot major/minor branch required by a parsed project file.
 *
 * @param parsedProject - Parsed project.godot sections.
 * @returns The required Godot 4 branch, or null when it cannot be inferred.
 */
export function getProjectGodotVersionFromParsed(
    parsedProject: GodotProjectFile,
): string | null {
    const rawFeatures = parsedProject
        .get('application')
        ?.get('config/features');

    if (!rawFeatures?.startsWith('PackedStringArray(')) {
        return null;
    }

    for (const match of rawFeatures.matchAll(/"((?:\\.|[^"\\])*)"/g)) {
        if (/^4\.\d+$/.test(match[1])) {
            return match[1];
        }
    }

    return null;
}

export function cleanGodotStringValue(value: string): string {
    return value.replace(/^"+|"+$/g, '').trim();
}
