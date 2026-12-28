import { GODOT_DOCS_URL } from '../app.constants.js';

/** Upstream reference for the supported autocomplete options and their values. */
export const GODOT_COMMAND_LINE_REFERENCE = `${GODOT_DOCS_URL}/en/stable/tutorials/editor/command_line_tutorial.html#command-line-reference`;

type GodotLaunchOption = { description: string } & (
    | { value: 'none' | 'text' | 'index' | 'position' | 'size' }
    | { value: 'choice'; choices: readonly string[] }
);

/** Curated editor options. Driver and locale availability depend on the selected build. */
export const GODOT_LAUNCH_OPTIONS: ReadonlyMap<string, GodotLaunchOption> =
    new Map(
        Object.entries({
            '--always-on-top': { description: 'alwaysOnTop', value: 'none' },
            '--audio-driver': { description: 'audioDriver', value: 'text' },
            '--disable-vsync': { description: 'disableVsync', value: 'none' },
            '--display-driver': { description: 'displayDriver', value: 'text' },
            '--gpu-index': { description: 'gpuIndex', value: 'index' },
            '--language': { description: 'language', value: 'text' },
            '--log-file': { description: 'logFile', value: 'text' },
            '--position': { description: 'position', value: 'position' },
            '--recovery-mode': { description: 'recoveryMode', value: 'none' },
            '--rendering-driver': {
                description: 'renderingDriver',
                value: 'text',
            },
            '--rendering-method': {
                description: 'renderingMethod',
                value: 'choice',
                choices: ['forward_plus', 'mobile', 'gl_compatibility'],
            },
            '--resolution': { description: 'resolution', value: 'size' },
            '--screen': { description: 'screen', value: 'index' },
            '--verbose': { description: 'verbose', value: 'none' },
        }),
    );

const optionAliases = new Map([
    ['-v', '--verbose'],
    ['-l', '--language'],
    ['-t', '--always-on-top'],
    ['-q', '--quiet'],
    ['-d', '--debug'],
    ['-b', '--breakpoints'],
]);

/** Returns the common identity for a long option and its known alias.
 * @param option - Godot option spelling.
 */
export function getGodotLaunchOptionName(option: string): string {
    const name = option.trim();
    return optionAliases.get(name) ?? name;
}

/** Finds the value rules for a documented option or its known shorthand.
 * @param option - Godot option spelling.
 */
export function getGodotLaunchOption(
    option: string,
): GodotLaunchOption | undefined {
    return GODOT_LAUNCH_OPTIONS.get(getGodotLaunchOptionName(option));
}
