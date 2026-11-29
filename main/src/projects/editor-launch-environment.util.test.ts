import { describe, expect, it } from 'vitest';
import {
    readInheritedEditorEnvironment,
    validateEditorEnvironment,
} from '#launch/editor-launch-environment.util';
import {
    applyEditorEnvironment,
    resolveEditorEnvironment,
} from './editor-launch-environment.util.js';

describe('Godot editor environment', () => {
    it('shows usable inherited defaults even if other saved rows are malformed', () => {
        expect(readInheritedEditorEnvironment({}, 'win32')).toEqual([]);
        expect(readInheritedEditorEnvironment(null, 'win32')).toEqual([]);
        expect(
            readInheritedEditorEnvironment(
                [
                    null,
                    { name: 'MISSING_VALUE' },
                    { name: 'PATH', value: 'shown' },
                    { name: 'Path', value: 'duplicate' },
                    { name: 'DISABLED', value: 'hidden', enabled: false },
                    { name: 'BAD_STATE', value: 'hidden', enabled: 'false' },
                ],
                'win32',
            ),
        ).toEqual([{ name: 'PATH', value: 'shown' }]);
    });
    it('retains disabled rows while applying only enabled variables', () => {
        const defaults = [
            { name: 'DEMO', value: 'global' },
            { name: 'OTHER', value: 'keep', enabled: false },
        ];
        const variables = [
            { name: 'DEMO', value: 'project', enabled: false },
            { name: 'CUSTOM', value: '' },
        ];
        expect(validateEditorEnvironment(variables, 'linux')).toEqual(
            variables,
        );
        expect(
            resolveEditorEnvironment(
                defaults,
                { variables, skippedDefaults: [] },
                'linux',
            ),
        ).toEqual([
            { name: 'DEMO', value: 'global' },
            { name: 'CUSTOM', value: '' },
        ]);
    });
    it('keeps host values for skipped defaults and uses project values last', () => {
        const host = { PATH: '/host/path', DEMO: 'host', EMPTY: 'old' };
        const literal = "  spaces ' % ! $ = 日本語  ";
        const values = resolveEditorEnvironment(
            [
                { name: 'DEMO', value: 'default' },
                { name: 'EMPTY', value: 'default' },
            ],
            {
                variables: [
                    { name: 'EMPTY', value: '' },
                    { name: 'LITERAL', value: literal },
                ],
                skippedDefaults: ['DEMO'],
            },
            'linux',
        );
        expect(applyEditorEnvironment(host, values, 'linux')).toEqual({
            PATH: '/host/path',
            DEMO: 'host',
            EMPTY: '',
            LITERAL: literal,
        });
        expect(host.EMPTY).toBe('old');
    });

    it('matches inherited, default and project names without case on Windows', () => {
        const values = resolveEditorEnvironment(
            [
                { name: 'Sample', value: 'global' },
                { name: 'SKIP', value: 'global' },
            ],
            {
                variables: [{ name: 'sample', value: 'project' }],
                skippedDefaults: ['skip'],
            },
            'win32',
        );
        expect(
            applyEditorEnvironment(
                { SAMPLE: 'old', Skip: 'host' },
                values,
                'win32',
            ),
        ).toEqual({
            sample: 'project',
            Skip: 'host',
        });
        expect(() =>
            validateEditorEnvironment(
                [...values, { name: 'SAMPLE', value: '' }],
                'win32',
            ),
        ).toThrow();
        expect(
            validateEditorEnvironment(
                [...values, { name: 'SAMPLE', value: '' }],
                'linux',
            ),
        ).toHaveLength(2);
    });

    it('counts UTF-8 bytes when validating Linux environment entries', () => {
        const value = `${'é'.repeat(65_534)}a`;

        expect(
            validateEditorEnvironment([{ name: 'A', value }], 'linux'),
        ).toEqual([{ name: 'A', value }]);
        expect(() =>
            validateEditorEnvironment(
                [{ name: 'A', value: `${value}a` }],
                'linux',
            ),
        ).toThrow('Invalid Godot editor environment');
    });

    it.each([
        [{ name: 'BAD=NAME', value: 'value' }],
        [{ name: '-u', value: 'value' }],
        [{ name: 'godot_launch_executable', value: 'value' }],
        [{ name: 'SystemRoot', value: 'value' }],
        [{ name: 'VALID', value: 'contains\u0000null' }],
        [{ name: 'VALID', value: 'multiline\nvalue' }],
        [{ name: 'VALID', value: 'a'.repeat(8191) }],
        [{ name: 'VALID' }],
    ])('rejects invalid Windows entries %j', (entry) => {
        expect(() => validateEditorEnvironment([entry], 'win32')).toThrow();
    });
});
