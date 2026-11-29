import type {
    EditorLaunchVariable,
    ProjectLaunchEnvironment,
} from '@shared/contracts';
import {
    editorEnvironmentKey,
    validateEditorEnvironment,
    validateSkippedEnvironment,
} from '#launch/editor-launch-environment.util';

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
