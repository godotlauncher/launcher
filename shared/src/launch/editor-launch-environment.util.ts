import type { EditorLaunchVariable } from '@shared/contracts';

// Linux allows 32 pages per entry, including the terminating NUL.
const linuxEnvironmentEntryLimit = 32 * 4096;

/** Compares environment names according to the target OS.
 * @param name - Environment variable name.
 * @param platform - OS that will launch Godot.
 */
export function editorEnvironmentKey(name: string, platform: string): string {
    return platform === 'win32' ? name.toUpperCase() : name;
}

/** Checks portable names and reserves the variables used by the terminal wrapper.
 * @param name - Proposed variable name.
 * @param platform - OS that will launch Godot.
 */
export function isEditorEnvironmentName(
    name: unknown,
    platform: string,
): name is string {
    return (
        typeof name === 'string' &&
        /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) &&
        !/^GODOT_LAUNCH_/i.test(name) &&
        !(
            platform === 'win32' &&
            /^(SystemRoot|ComSpec|ErrorLevel)$/i.test(name)
        )
    );
}

/** Keeps malformed stored rows editable in Settings.
 * @param input - Stored environment rows.
 */
export function readEditorEnvironment(input: unknown): EditorLaunchVariable[] {
    if (input === undefined) return [];
    if (!Array.isArray(input)) return [{ name: '', value: '' }];
    return input.map((row: unknown) => ({
        name:
            row &&
            typeof row === 'object' &&
            'name' in row &&
            typeof row.name === 'string'
                ? row.name
                : '',
        value:
            row &&
            typeof row === 'object' &&
            'value' in row &&
            typeof row.value === 'string'
                ? row.value
                : '',
        ...(row &&
        typeof row === 'object' &&
        'enabled' in row &&
        row.enabled === false
            ? { enabled: false }
            : {}),
    }));
}

/** Checks that a value survives the supported launch routes.
 * @param name - Name included in the environment entry.
 * @param value - Environment value.
 * @param platform - OS that will launch Godot.
 */
export function isEditorEnvironmentValue(
    name: string,
    value: string,
    platform: string,
): boolean {
    return (
        !value.includes('\0') &&
        !/[\r\n]/.test(value) &&
        (platform !== 'win32' || name.length + value.length + 1 <= 8191) &&
        (platform !== 'linux' ||
            name.length + new TextEncoder().encode(value).length + 2 <=
                linuxEnvironmentEntryLimit)
    );
}

/** Checks the stored form of a variable before using it.
 * @param row - Stored environment variable.
 * @param platform - OS that will launch Godot.
 */
function isEditorEnvironmentRow(
    row: unknown,
    platform: string,
): row is EditorLaunchVariable {
    return Boolean(
        row &&
            typeof row === 'object' &&
            'name' in row &&
            isEditorEnvironmentName(row.name, platform) &&
            'value' in row &&
            typeof row.value === 'string' &&
            isEditorEnvironmentValue(row.name, row.value, platform) &&
            (!('enabled' in row) ||
                row.enabled === undefined ||
                typeof row.enabled === 'boolean'),
    );
}

/** Provides usable inherited rows while leaving malformed defaults available for repair.
 * @param input - Stored global defaults.
 * @param platform - OS that will launch Godot.
 */
export function readInheritedEditorEnvironment(
    input: unknown,
    platform: string,
): EditorLaunchVariable[] {
    if (!Array.isArray(input)) return [];
    const rows = new Map<string, EditorLaunchVariable>();
    for (const row of input) {
        if (!isEditorEnvironmentRow(row, platform) || row.enabled === false)
            continue;
        const key = editorEnvironmentKey(row.name, platform);
        if (!rows.has(key)) rows.set(key, row);
    }
    return [...rows.values()];
}

/** Validates names, values and duplicate names before use.
 * @param input - Environment rows.
 * @param platform - OS that will launch Godot.
 */
export function validateEditorEnvironment(
    input: unknown,
    platform: string,
): EditorLaunchVariable[] {
    if (!Array.isArray(input))
        throw new Error('Invalid Godot editor environment');
    const keys = new Set<string>();
    for (const row of input) {
        if (!isEditorEnvironmentRow(row, platform))
            throw new Error('Invalid Godot editor environment');
        const key = editorEnvironmentKey(row.name, platform);
        if (keys.has(key)) throw new Error('Invalid Godot editor environment');
        keys.add(key);
    }
    return readEditorEnvironment(input);
}

/** Checks whether the current draft can be saved.
 * @param rows - Draft variables.
 * @param platform - OS that will launch Godot.
 */
export function hasInvalidEditorEnvironment(
    rows: EditorLaunchVariable[],
    platform: string,
): boolean {
    try {
        validateEditorEnvironment(rows, platform);
        return false;
    } catch {
        return true;
    }
}

/** Validates skip names before saving or launching.
 * @param input - Names of global defaults to skip.
 * @param platform - OS that will launch Godot.
 */
export function validateSkippedEnvironment(
    input: unknown,
    platform: string,
): string[] {
    if (
        !Array.isArray(input) ||
        !input.every((name) => isEditorEnvironmentName(name, platform))
    ) {
        throw new Error('Invalid Godot editor environment');
    }
    return [
        ...new Set(
            input.map((name: string) => editorEnvironmentKey(name, platform)),
        ),
    ];
}
