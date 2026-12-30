import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createProjectFile, getProjectDefinition } from './godot.utils.js';
import { parseGodotProjectFile } from './godotProject/projectFile.utils.js';

vi.mock('electron-log', () => ({ default: {} }));
vi.mock('../export-templates/template-runtime.util.js', () => ({
    connectProjectTemplates: vi.fn(),
}));
vi.mock('./godot.utils.darwin.js', () => ({}));
vi.mock('./godot.utils.linux.js', () => ({}));
vi.mock('./godot.utils.windows.js', () => ({}));
vi.mock('mustache', { spy: true });

vi.mock('node:fs', async (importOriginal) => {
    // Use the shipped template as a fixture. The generator only sees an in-memory file.
    const { readFileSync } = await importOriginal<typeof import('node:fs')>();
    const template = readFileSync(
        new URL(
            '../../assets/templates/project.godot_v5.template.mst',
            import.meta.url,
        ),
        'utf8',
    );
    return { promises: { readFile: vi.fn().mockResolvedValue(template) } };
});

describe('Godot Utils', () => {
    describe('Project template for version 5', () => {
        const templateDir = path.resolve('main/assets/templates');
        const jolt = '"Jolt Physics"';
        const d3d12 = '"d3d12"';

        it('preserves the original Godot 4.0 project template settings', async () => {
            const file = await createProjectFile(
                templateDir,
                5,
                { version: '4.0-stable', version_number: 4 },
                'test',
                'MOBILE',
            );
            expect(fs.promises.readFile).toHaveBeenCalledWith(
                path.join(templateDir, 'project.godot_v5.template.mst'),
                'utf-8',
            );
            const project = parseGodotProjectFile(file);
            expect(project.get('application')?.get('config/features')).toBe(
                'PackedStringArray("4")',
            );
            expect(project.get('rendering')).toEqual(
                new Map([['renderer/rendering_method', '"mobile"']]),
            );
        });

        it.each([
            ['4.5-stable', undefined, undefined, false],
            ['4.6-dev1', undefined, undefined, false],
            ['4.6-dev2', jolt, undefined, false],
            ['4.6-dev4', jolt, undefined, false],
            ['4.6-dev5', jolt, d3d12, false],
            ['4.6-stable', jolt, d3d12, false],
            ['4.7-dev5', jolt, d3d12, false],
            ['4.7-beta1', jolt, d3d12, true],
            ['4.7-stable', jolt, d3d12, true],
            ['4.10.1-stable', jolt, d3d12, true],
        ] as const)(
            'uses the initial project settings for %s',
            async (version, physics, driver, stretch) => {
                const file = await createProjectFile(
                    templateDir,
                    5,
                    {
                        version,
                        base_version: version.match(/^\d+\.\d+/)?.[0],
                        version_number: Number.parseFloat(version),
                    },
                    'test',
                    'FORWARD_PLUS',
                );
                const project = parseGodotProjectFile(file);
                expect(project.get('physics')?.get('3d/physics_engine')).toBe(
                    physics,
                );
                expect(
                    project
                        .get('rendering')
                        ?.get('rendering_device/driver.windows'),
                ).toBe(driver);
                expect(project.get('display')?.get('window/stretch/mode')).toBe(
                    stretch ? '"canvas_items"' : undefined,
                );
                expect(
                    project.get('display')?.get('window/stretch/aspect'),
                ).toBe(stretch ? '"expand"' : undefined);
            },
        );

        it.each([
            ['FORWARD_PLUS', undefined, undefined],
            ['MOBILE', '"mobile"', undefined],
            ['COMPATIBLE', '"gl_compatibility"', '"gl_compatibility"'],
        ] as const)(
            'preserves %s with a custom editor based on 4.7',
            async (renderer, method, mobile) => {
                const file = await createProjectFile(
                    templateDir,
                    5,
                    {
                        source: 'custom',
                        version: 'team-build',
                        base_version: '4.7',
                        version_number: 4.7,
                    },
                    'test',
                    renderer,
                );
                const project = parseGodotProjectFile(file);
                expect(project.get('ROOT')?.get('config_version')).toBe('5');
                const application = project.get('application');
                expect(application?.get('config/name')).toBe('"test"');
                expect(application?.get('config/features')).toBe(
                    'PackedStringArray("4.7")',
                );
                expect(application?.get('config/icon')).toBe(
                    '"res://assets/icon.svg"',
                );
                expect(file.match(/^\[rendering\]$/gm)).toHaveLength(1);
                const rendering = project.get('rendering');
                expect(rendering?.get('rendering_device/driver.windows')).toBe(
                    d3d12,
                );
                expect(rendering?.get('renderer/rendering_method')).toBe(
                    method,
                );
                expect(rendering?.get('renderer/rendering_method.mobile')).toBe(
                    mobile,
                );
            },
        );
    });

    describe('Get the correct project definition', () => {
        it('should get the exact project definition for version if exist ', () => {
            const projectDefinition = getProjectDefinition(3.0);
            expect(projectDefinition).toBeNull();
        });

        it('gets the available project definition for Godot 4.4', () => {
            const projectDefinition = getProjectDefinition(4.4);
            expect(projectDefinition).toBeDefined();
            expect(projectDefinition?.configVersion).toBe(5);
            expect(projectDefinition?.defaultRenderer).toBe('FORWARD_PLUS');
            expect(projectDefinition?.resources).toEqual([
                {
                    dst: 'assets/icon.svg',
                    src: 'icon.svg',
                },
            ]);
            expect(projectDefinition?.projectFilename).toBe('project.godot');
        });

        it('gets the available project definition for Godot 4.0', () => {
            const projectDefinition = getProjectDefinition(4.0);
            expect(projectDefinition).toBeDefined();
            expect(projectDefinition?.configVersion).toBe(5);
            expect(projectDefinition?.defaultRenderer).toBe('FORWARD_PLUS');
            expect(projectDefinition?.resources).toEqual([
                {
                    dst: 'assets/icon.svg',
                    src: 'icon.svg',
                },
            ]);
            expect(projectDefinition?.projectFilename).toBe('project.godot');
        });
    });
});
