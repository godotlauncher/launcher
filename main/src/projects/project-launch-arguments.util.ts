import type { ProjectDetails, ProjectLaunchArgument } from '@shared/contracts';
import {
    getGodotLaunchOption,
    getGodotLaunchOptionName,
} from './godot-launch-options.catalogue.js';

const managedOptions = new Set([
    '--path',
    '--upwards',
    '-u',
    '--editor',
    '-e',
    '--windowed',
    '-w',
]);

const unsupportedOptions = new Set([
    '--',
    '++',
    '--project-manager',
    '-p',
    '--fullscreen',
    '-f',
    '--maximized',
    '-m',
    '--script',
    '-s',
    '--main-pack',
    '--remote-fs',
    '--remote-fs-password',
    '--embedded',
    '--wid',
    '--headless',
    '--test',
    '--test-rd-support',
    '--test-rd-creation',
    '--import',
    '--export-release',
    '--export-debug',
    '--export-pack',
    '--export-patch',
    '--main-loop',
    '--check-only',
    '--doctool',
    '--gdextension-docs',
    '--gdscript-docs',
    '--dump-gdextension-interface',
    '--dump-gdextension-interface-json',
    '--dump-extension-api',
    '--dump-extension-api-with-docs',
    '--validate-extension-api',
    '--convert-3to4',
    '--validate-conversion-3to4',
    '--help',
    '-h',
    '/?',
    '--version',
    '--quit',
    '--quit-after',
]);

const optionName = /^--?[A-Za-z0-9][\w.-]*$/;
const negativeNumber = /^-\d+(?:\.\d+)?$/;
const windowPosition = /^-?\d+,-?\d+$/;

type LegacyArgument = Omit<ProjectLaunchArgument, 'option'>;
type OptionError =
    | 'required'
    | 'optionFormat'
    | 'reserved'
    | 'unsupported'
    | 'invalid';
type ValueError =
    | 'valueRequired'
    | 'valueNotAccepted'
    | 'valueFormat'
    | 'valueChoice'
    | 'valueIndex'
    | 'valuePosition'
    | 'valueSize'
    | 'unsupported';

/**
 * Rejects control characters that cannot be used in a single launch argument.
 * @param value - Text from an option or value field.
 */
function hasControlCharacters(value: string): boolean {
    return /\p{Cc}/u.test(value);
}

/**
 * Identifies text that could be interpreted as another option or project path.
 * @param value - A proposed option value.
 */
function isLaunchControl(value: string): boolean {
    const trimmed = value.trim();
    return (
        (trimmed.startsWith('-') && !negativeNumber.test(trimmed)) ||
        trimmed === '++' ||
        trimmed === '/?' ||
        trimmed.endsWith('project.godot')
    );
}

/**
 * Checks the fields produced by the initial one-token-per-row preview.
 * @param row - A stored argument record.
 */
function isLegacyArgument(row: unknown): row is LegacyArgument {
    return (
        typeof row === 'object' &&
        row !== null &&
        !('option' in row) &&
        'value' in row &&
        typeof row.value === 'string' &&
        'enabled' in row &&
        typeof row.enabled === 'boolean'
    );
}

/**
 * Reads the current rows and groups adjacent option and value tokens from the
 * earlier preview. Unpaired tokens remain editable and require explicit repair.
 * @param input - Arguments read from project storage or the settings bridge.
 */
export function readProjectLaunchArguments(
    input: unknown,
): ProjectLaunchArgument[] {
    if (input === undefined) return [];
    const invalidRow = { option: '', value: '', enabled: true };
    if (!Array.isArray(input)) return [invalidRow];

    const rows: ProjectLaunchArgument[] = [];
    const consumedValues = new Set<number>();
    for (let index = 0; index < input.length; index += 1) {
        if (consumedValues.has(index)) continue;
        const row: unknown = input[index];
        if (isLegacyArgument(row)) {
            const option = row.value;
            const known = getGodotLaunchOption(option.trim());
            let nextIndex = index + 1;
            let next: unknown = input[nextIndex];
            // The old preview omitted disabled tokens before starting Godot.
            while (row.enabled && isLegacyArgument(next) && !next.enabled) {
                nextIndex += 1;
                next = input[nextIndex];
            }
            if (
                optionName.test(option.trim()) &&
                known?.value !== 'none' &&
                isLegacyArgument(next) &&
                next.enabled === row.enabled &&
                (!isLaunchControl(next.value) ||
                    (known?.value === 'position' &&
                        windowPosition.test(next.value)))
            ) {
                rows.push({ option, value: next.value, enabled: row.enabled });
                consumedValues.add(nextIndex);
            } else {
                rows.push({ option, value: '', enabled: row.enabled });
            }
        } else if (
            typeof row === 'object' &&
            row !== null &&
            'option' in row &&
            typeof row.option === 'string' &&
            'value' in row &&
            typeof row.value === 'string' &&
            'enabled' in row &&
            typeof row.enabled === 'boolean'
        ) {
            rows.push({
                option: row.option,
                value: row.value,
                enabled: row.enabled,
            });
        } else {
            rows.push(invalidRow);
        }
    }
    return rows;
}

/**
 * Validates that the name is one option managed by the user.
 * @param argument - An argument row from the drawer or project storage.
 */
export function projectLaunchOptionError(
    argument: ProjectLaunchArgument,
): OptionError | undefined {
    const option = argument.option.trim();
    if (hasControlCharacters(argument.option)) return 'invalid';
    if (!option)
        return argument.enabled || argument.value.trim()
            ? 'required'
            : undefined;
    const name = option.split('=', 1)[0];
    if (managedOptions.has(name)) return 'reserved';
    if (unsupportedOptions.has(name) || option.endsWith('project.godot'))
        return 'unsupported';
    if (!optionName.test(option)) return 'optionFormat';
}

/**
 * Validates a value against the catalogue and prevents it from acting as a flag.
 * @param argument - The option and its proposed value.
 */
export function projectLaunchValueError(
    argument: ProjectLaunchArgument,
): ValueError | undefined {
    const name = argument.option.trim();
    const option = getGodotLaunchOption(name);
    const value = argument.value.trim();
    if (
        hasControlCharacters(argument.value) ||
        (option?.value !== 'position' && isLaunchControl(value))
    )
        return 'valueFormat';
    if (
        name === '--display-driver' &&
        (value === 'headless' || value === 'embedded')
    )
        return 'unsupported';
    if (option?.value === 'none') return value ? 'valueNotAccepted' : undefined;
    if (!value) return option && argument.enabled ? 'valueRequired' : undefined;
    if (option?.value === 'choice' && !option.choices.includes(value))
        return 'valueChoice';
    if (option?.value === 'index' && !/^\d+$/.test(value)) return 'valueIndex';
    if (option?.value === 'position' && !windowPosition.test(value))
        return 'valuePosition';
    if (option?.value === 'size' && !/^[1-9]\d*x[1-9]\d*$/.test(value))
        return 'valueSize';
}

/**
 * Checks whether either field of an argument row needs attention.
 * @param argument - A decoded argument row.
 */
export function projectLaunchArgumentError(argument: ProjectLaunchArgument) {
    return (
        projectLaunchOptionError(argument) ?? projectLaunchValueError(argument)
    );
}

/**
 * Validates and normalises the rows before saving or launching.
 * @param input - Saved or updated argument settings.
 * @returns Valid argument groups, including disabled rows.
 */
export function normaliseProjectLaunchArguments(
    input: unknown,
): ProjectLaunchArgument[] {
    const rows = readProjectLaunchArguments(input);
    if (rows.some(projectLaunchArgumentError))
        throw new Error('Invalid Godot launch arguments');
    return rows.flatMap(({ option, value, enabled }) => {
        const name = option.trim();
        return name ? [{ option: name, value: value.trim(), enabled }] : [];
    });
}

/** Checks whether a saved skip entry is an option name.
 * @param name - An entry read from project storage or the settings bridge.
 */
function isSkippedLaunchOption(name: unknown): name is string {
    return typeof name === 'string' && optionName.test(name);
}

/** Reads valid skipped defaults so the project drawer can repair malformed data.
 * @param input - Skip list read from project storage.
 */
export function readSkippedLaunchArguments(input: unknown): string[] {
    if (!Array.isArray(input)) return [];
    return [
        ...new Set(
            input.filter(isSkippedLaunchOption).map(getGodotLaunchOptionName),
        ),
    ];
}

/** Validates and de-duplicates skipped default names.
 * @param input - Skip list from project storage or the settings bridge.
 */
export function normaliseSkippedLaunchArguments(input: unknown): string[] {
    if (!Array.isArray(input) || !input.every(isSkippedLaunchOption))
        throw new Error('Invalid skipped Godot launch arguments');
    return readSkippedLaunchArguments(input);
}

/** Keeps applicable defaults in order, followed by the enabled project rows.
 * @param defaults - Saved global arguments.
 * @param launch - Saved project arguments and skipped defaults.
 */
export function resolveProjectLaunchArguments(
    defaults: unknown,
    launch: ProjectDetails['launch'],
): ProjectLaunchArgument[] {
    const projectArguments = normaliseProjectLaunchArguments(
        launch?.arguments,
    ).filter(({ enabled }) => enabled);
    const { skippedDefaultArguments = [] } = launch ?? {};
    const excluded = new Set(
        normaliseSkippedLaunchArguments(skippedDefaultArguments),
    );
    for (const { option } of projectArguments) {
        excluded.add(getGodotLaunchOptionName(option));
    }
    return [
        ...normaliseProjectLaunchArguments(defaults).filter(
            ({ option, enabled }) =>
                enabled && !excluded.has(getGodotLaunchOptionName(option)),
        ),
        ...projectArguments,
    ];
}
