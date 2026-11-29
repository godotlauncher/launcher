import type {
    EditorLaunchVariable,
    ProjectLaunchEnvironment,
} from '@shared/contracts';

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
        (platform !== 'win32' || name.length + value.length + 1 <= 8191)
    );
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
    const rows = readEditorEnvironment(input);
    const keys = new Set<string>();
    for (const [index, row] of rows.entries()) {
        const raw: unknown = input[index];
        const key = editorEnvironmentKey(row.name, platform);
        if (
            !isEditorEnvironmentName(row.name, platform) ||
            !raw ||
            typeof raw !== 'object' ||
            !('value' in raw) ||
            typeof raw.value !== 'string' ||
            ('enabled' in raw &&
                raw.enabled !== undefined &&
                typeof raw.enabled !== 'boolean') ||
            !isEditorEnvironmentValue(row.name, row.value, platform) ||
            keys.has(key)
        )
            throw new Error('Invalid Godot editor environment');
        keys.add(key);
    }
    return rows;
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

/** Resolves only the configured overrides, in application precedence.
 * @param defaults - Saved global variables.
 * @param project - Saved project variables and skips.
 * @param platform - OS that will launch Godot.
 */
export function resolveEditorEnvironment(
    defaults: unknown,
    project: ProjectLaunchEnvironment | undefined,
    platform: string,
): EditorLaunchVariable[] {
    if (
        project !== undefined &&
        (!project || typeof project !== 'object' || Array.isArray(project))
    ) {
        throw new Error('Invalid Godot editor environment');
    }
    const { variables = [], skippedDefaults = [] } = project ?? {};
    const skipped = new Set(
        validateSkippedEnvironment(skippedDefaults, platform),
    );
    const result = new Map<string, EditorLaunchVariable>();
    for (const row of validateEditorEnvironment(
        defaults === undefined ? [] : defaults,
        platform,
    )) {
        const key = editorEnvironmentKey(row.name, platform);
        if (row.enabled !== false && !skipped.has(key)) result.set(key, row);
    }
    for (const row of validateEditorEnvironment(variables, platform)) {
        if (row.enabled !== false) {
            result.set(editorEnvironmentKey(row.name, platform), row);
        }
    }
    return [...result.values()];
}

/** Applies the configured values without mutating the parent environment.
 * @param base - Original child environment.
 * @param rows - Effective settings for the Godot editor.
 * @param platform - OS that will launch Godot.
 */
export function applyEditorEnvironment(
    base: Record<string, string | undefined>,
    rows: readonly EditorLaunchVariable[],
    platform: string,
): Record<string, string | undefined> {
    const keys = new Set(
        rows.map(({ name }) => editorEnvironmentKey(name, platform)),
    );
    return Object.fromEntries([
        ...Object.entries(base).filter(
            ([name]) => !keys.has(editorEnvironmentKey(name, platform)),
        ),
        ...rows.map(({ name, value }) => [name, value]),
    ]);
}
