import type { ProjectLaunchArgument } from '@shared/contracts';
import { describe, expect, it } from 'vitest';
import {
    normaliseProjectLaunchArguments,
    normaliseSkippedLaunchArguments,
    projectLaunchArgumentError,
    projectLaunchOptionError,
    projectLaunchValueError,
    readSkippedLaunchArguments,
} from '#launch/project-launch-arguments.util';
import { resolveProjectLaunchArguments } from './project-launch-arguments.util.js';

/**
 * Builds a draft with a default enabled state.
 * @param option - The name being edited.
 * @param value - The associated literal value, if any.
 */
function draft(option: string, value = ''): ProjectLaunchArgument {
    return { option, value, enabled: true };
}

describe('Godot launch arguments', () => {
    it('merges defaults in order, skips by option and replaces aliased defaults with local rows', () => {
        const defaults = [
            draft('--verbose'),
            draft('--language', 'en'),
            draft('--quiet'),
            draft('--language', 'de'),
            { ...draft('--recovery-mode'), enabled: false },
        ];
        const projectArguments = [
            draft('-l', 'mt'),
            { ...draft('-v'), enabled: false },
            draft('--custom-editor-flag', 'project value'),
        ];
        expect(
            resolveProjectLaunchArguments(defaults, {
                arguments: projectArguments,
                skippedDefaultArguments: ['-q'],
            }),
        ).toEqual([
            draft('--verbose'),
            projectArguments[0],
            projectArguments[2],
        ]);
        expect(resolveProjectLaunchArguments(defaults, undefined)).toEqual(
            defaults.slice(0, 4),
        );
    });

    it('keeps each option and literal value together and preserves disabled rows', () => {
        const disabled = { ...draft('--verbose'), enabled: false };
        expect(
            normaliseProjectLaunchArguments([
                draft(' --custom ', 'a path with two  spaces '),
                disabled,
                { ...draft(''), enabled: false },
            ]),
        ).toEqual([draft('--custom', 'a path with two  spaces'), disabled]);
        expect(normaliseProjectLaunchArguments(undefined)).toEqual([]);
    });

    it('keeps valid skipped defaults when editing malformed stored data', () => {
        const stored = ['-q', null, '--quiet', '--language', 'invalid'];
        expect(readSkippedLaunchArguments(stored)).toEqual([
            '--quiet',
            '--language',
        ]);
        expect(readSkippedLaunchArguments('--quiet')).toEqual([]);
        expect(() => normaliseSkippedLaunchArguments(stored)).toThrow();
        expect(() =>
            resolveProjectLaunchArguments([], {
                skippedDefaultArguments: null as unknown as string[],
            }),
        ).toThrow();
    });

    it('groups compatible rows saved by the original preview', () => {
        expect(
            normaliseProjectLaunchArguments([
                { value: '--rendering-method', enabled: true },
                { value: 'gl_compatibility', enabled: true },
                { value: '--verbose', enabled: false },
            ]),
        ).toEqual([
            draft('--rendering-method', 'gl_compatibility'),
            { ...draft('--verbose'), enabled: false },
        ]);
    });

    it('requires repairing a preview value that belonged to a differently enabled row', () => {
        expect(() =>
            normaliseProjectLaunchArguments([
                { value: '--rendering-method', enabled: true },
                { value: 'gl_compatibility', enabled: false },
            ]),
        ).toThrow();
    });

    it('keeps the active preview arguments in order across disabled rows', () => {
        expect(
            normaliseProjectLaunchArguments([
                { value: '--log-file', enabled: true },
                { value: '--verbose', enabled: false },
                { value: 'editor.log', enabled: true },
            ]),
        ).toEqual([
            draft('--log-file', 'editor.log'),
            { ...draft('--verbose'), enabled: false },
        ]);
    });

    it.each(['--path', '-e', '-u', '--windowed'])(
        'rejects the managed option %s',
        (option) => {
            expect(projectLaunchOptionError(draft(option))).toBe('reserved');
        },
    );

    it.each([
        '--',
        '++',
        '/?',
        '--script',
        '--gdscript-docs',
        '--dump-extension-api',
        '--embedded',
        '--wid',
        '--headless',
        '--test',
        '--test-rd-support',
        '--test-rd-creation',
        '--remote-fs',
        '/another/project.godot',
    ])('rejects the unsupported editor launch option %s', (option) => {
        expect(projectLaunchOptionError(draft(option))).toBe('unsupported');
    });

    it('accepts valid size, position, display and keep-on-top options', () => {
        const rows = [
            draft('--resolution', '1440x900'),
            draft('--position', '-100,-200'),
            draft('--screen', '1'),
            draft('-t'),
        ];
        expect(normaliseProjectLaunchArguments(rows)).toEqual(rows);
        expect(projectLaunchArgumentError(draft('--resolution', '0x900'))).toBe(
            'valueSize',
        );
        expect(projectLaunchArgumentError(draft('--position', '--path'))).toBe(
            'valuePosition',
        );
        expect(projectLaunchArgumentError(draft('--screen', '-1'))).toBe(
            'valueIndex',
        );
    });

    it('checks option spelling and prevents the value from acting like another option', () => {
        expect(projectLaunchOptionError(draft('--verbose --quiet'))).toBe(
            'optionFormat',
        );
        expect(projectLaunchOptionError(draft('--custom=value'))).toBe(
            'optionFormat',
        );
        expect(projectLaunchValueError(draft('--custom', '--path'))).toBe(
            'valueFormat',
        );
        expect(projectLaunchValueError(draft('--custom', '/?'))).toBe(
            'valueFormat',
        );
        expect(
            projectLaunchValueError(
                draft('--custom', '/another/project.godot'),
            ),
        ).toBe('valueFormat');
        expect(
            projectLaunchValueError(draft('--custom', '-1')),
        ).toBeUndefined();
    });

    it('uses the catalogue to validate required, fixed and flag-only values', () => {
        expect(projectLaunchArgumentError(draft('--rendering-method'))).toBe(
            'valueRequired',
        );
        expect(
            projectLaunchArgumentError(draft('--rendering-method', 'anything')),
        ).toBe('valueChoice');
        expect(
            projectLaunchArgumentError(
                draft('--rendering-method', 'forward_plus'),
            ),
        ).toBeUndefined();
        expect(projectLaunchArgumentError(draft('--gpu-index', '1.2'))).toBe(
            'valueIndex',
        );
        expect(
            projectLaunchArgumentError(draft('--gpu-index', '1')),
        ).toBeUndefined();
        expect(projectLaunchArgumentError(draft('-v', '123'))).toBe(
            'valueNotAccepted',
        );
        expect(
            projectLaunchArgumentError(draft('--audio-driver', 'a driver')),
        ).toBeUndefined();
        expect(
            projectLaunchArgumentError(draft('--display-driver', 'headless')),
        ).toBe('unsupported');
        expect(
            projectLaunchArgumentError(draft('--display-driver', 'embedded')),
        ).toBe('unsupported');
    });

    it('rejects malformed rows and embedded control characters before launch', () => {
        expect(() => normaliseProjectLaunchArguments([null])).toThrow();
        expect(() =>
            normaliseProjectLaunchArguments({ option: '--verbose' }),
        ).toThrow();
        expect(projectLaunchOptionError(draft(' \n '))).toBe('invalid');
        expect(projectLaunchValueError(draft('--custom', 'line\nbreak'))).toBe(
            'valueFormat',
        );
        expect(
            projectLaunchValueError(
                draft('--custom', `${String.fromCharCode(31)}--path`),
            ),
        ).toBe('valueFormat');
    });
});
