import * as fs from 'node:fs';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import {
    hasConflictingProjectPortOverride,
    readEditorPortHosts,
    readEffectiveEditorPorts,
    updateEditorSettings,
    updateGodotEditorPorts,
} from './editorSettings.utils.js';

vi.mock('node:fs', () => ({
    existsSync: vi.fn(),
    promises: {
        readFile: vi.fn(),
        readdir: vi.fn(),
        lstat: vi.fn(),
        stat: vi.fn(),
        unlink: vi.fn(),
        writeFile: vi.fn(),
        rename: vi.fn(),
    },
}));
vi.mock('node:os', async (importOriginal) => ({
    ...(await importOriginal<typeof import('node:os')>()),
    networkInterfaces: vi.fn(),
}));

const settingsWithDotNet = `[gd_resource type="EditorSettings" format=3]

[resource]
interface/theme/preset = "Breeze Dark"
text_editor/external/exec_path = "old"
text_editor/external/exec_flags = "{file}"
text_editor/external/use_external_editor = true
dotnet/editor/external_editor = 2
dotnet/editor/custom_exec_path = "old-custom"
dotnet/editor/custom_exec_path_args = "{file}:{line}"
`;

const settingsWithoutCodeEditor = `[gd_resource type="EditorSettings" format=3]

[resource]
interface/theme/preset = "Breeze Dark"
`;

function writtenContent(): string {
    return vi.mocked(fs.promises.writeFile).mock.calls[0][1] as string;
}

describe('updateEditorSettings', () => {
    const editorSettingsPath = '/test/editor_settings-4.5.tres';

    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(fs.existsSync).mockReturnValue(true);
        vi.mocked(fs.promises.readFile).mockResolvedValue(settingsWithDotNet);
        vi.mocked(fs.promises.stat).mockResolvedValue({
            mode: 0o600,
            isFile: () => true,
        } as Awaited<ReturnType<typeof fs.promises.stat>>);
        vi.mocked(fs.promises.writeFile).mockResolvedValue(undefined);
        vi.mocked(fs.promises.rename).mockResolvedValue(undefined);
    });

    test('reads managed port overrides from project.godot', async () => {
        const project =
            'editor_overrides/network/language_server/remote_port=41025 ; comment\n[editor_overrides]\n"network/debug_adapter/remote_port"=41026\nnetwork/debug/remote_port=6200\n';
        vi.mocked(fs.promises.readFile).mockResolvedValue(project);

        await expect(
            hasConflictingProjectPortOverride(
                '/test',
                {
                    lsp: 41025,
                    debugAdapter: 41026,
                },
                '4.7',
            ),
        ).resolves.toBe(false);
        await expect(
            hasConflictingProjectPortOverride(
                '/test',
                {
                    lsp: 41025,
                    debugAdapter: 41027,
                },
                '4.7',
            ),
        ).resolves.toBe(true);
    });

    test('follows command-line and project overrides ahead of the Godot editor settings', async () => {
        vi.mocked(fs.promises.readFile)
            .mockResolvedValueOnce(
                'config_version=5\n[application]\nconfig/project_settings_override="res://game.cfg"\n[editor_overrides]\nnetwork/language_server/remote_port=6010\nnetwork/language_server/remote_host="192.0.2.10"',
            )
            .mockResolvedValueOnce(
                `${settingsWithDotNet}network/language_server/remote_port=6020\nnetwork/debug_adapter/remote_port=6021\n`,
            );

        await expect(
            readEffectiveEditorPorts(
                '/test',
                'editor_settings.tres',
                [{ option: '--dap-port', value: '6011', enabled: true }],
                '4.7.2-stable',
            ),
        ).resolves.toEqual({
            lsp: 6010,
            debugAdapter: 6011,
            lspHost: '192.0.2.10',
        });
        expect(fs.promises.readFile).toHaveBeenCalledTimes(2);
    });

    test('can check the saved editor host when project.godot is missing during removal', async () => {
        const project = path.resolve('project');
        vi.mocked(fs.promises.readFile)
            .mockResolvedValueOnce(
                `${settingsWithoutCodeEditor}network/language_server/remote_host = "127.0.0.1"\n`,
            )
            .mockRejectedValueOnce(
                Object.assign(new Error('missing project file'), {
                    code: 'ENOENT',
                    path: path.join(project, 'project.godot'),
                }),
            );

        await expect(
            readEditorPortHosts(
                'editor_settings.tres',
                project,
                '4.5',
                false,
                true,
            ),
        ).resolves.toMatchObject({ lsp: '127.0.0.1' });
    });

    test('uses the shared startup host in Godot 4.7 and falls back when the interface disappears', async () => {
        const content = `${settingsWithDotNet}network/debug/remote_host = "192.0.2.10"\nnetwork/language_server/remote_host = "127.0.0.1"\n`;
        vi.mocked(fs.promises.readFile)
            .mockResolvedValueOnce(content)
            .mockResolvedValueOnce('config_version=5')
            .mockResolvedValueOnce(content)
            .mockResolvedValueOnce(
                '[editor_overrides]\nnetwork/language_server/remote_host="0.0.0.0"',
            );
        vi.mocked(networkInterfaces)
            .mockReturnValueOnce({
                test: [
                    {
                        address: '192.0.2.10',
                        netmask: '255.255.255.0',
                        family: 'IPv4',
                        mac: '',
                        internal: false,
                        cidr: '192.0.2.10/24',
                    },
                ],
            })
            .mockReturnValueOnce({});

        await expect(
            readEditorPortHosts('editor_settings.tres', '/test', '4.7', true),
        ).resolves.toEqual({
            lsp: '192.0.2.10',
            remoteDebugger: '192.0.2.10',
        });
        await expect(
            readEditorPortHosts('editor_settings.tres', '/test', '4.7', true),
        ).resolves.toEqual({
            lsp: '0.0.0.0',
            remoteDebugger: '127.0.0.1',
        });
    });

    test('uses the older Godot settings file for a linked editor and ignores unsupported overrides', async () => {
        vi.mocked(fs.promises.readdir).mockResolvedValueOnce([
            'editor_settings-4.tres',
            'editor_settings-4.3.tres',
            'editor_settings-4.5.tres',
        ] as never);
        vi.mocked(fs.promises.readFile).mockResolvedValueOnce(
            `${settingsWithDotNet}network/language_server/remote_port=6020\n`,
        );
        await expect(
            readEffectiveEditorPorts(
                '/test',
                'editor_settings.tres',
                [],
                '4.4-stable',
                '/actual-settings',
            ),
        ).resolves.toEqual({ lsp: 6020, debugAdapter: 6006 });
        expect(fs.promises.readFile).toHaveBeenCalledExactlyOnceWith(
            expect.stringMatching(/[/\\]editor_settings-4\.3\.tres$/),
            'utf8',
        );
    });
    test('writes ports together and restores only values still owned by Launcher', async () => {
        const lsp = 'network/language_server/remote_port';
        const adapter = 'network/debug_adapter/remote_port';
        const original = `${settingsWithDotNet}${lsp} = 6020\n${adapter} = 6006\n`;
        vi.mocked(fs.promises.lstat).mockImplementation(
            async (filename) =>
                ({
                    isDirectory: () => filename !== editorSettingsPath,
                    isFile: () => filename === editorSettingsPath,
                }) as Awaited<ReturnType<typeof fs.promises.lstat>>,
        );
        vi.mocked(fs.promises.readFile).mockResolvedValue(original);

        const edit = await updateGodotEditorPorts(editorSettingsPath, [
            { role: 'lsp', port: 41026, expected: 6020, requireMatch: true },
            {
                role: 'debugAdapter',
                port: 41027,
                expected: 6006,
                requireMatch: true,
            },
        ]);
        expect(edit.previous).toEqual({ lsp: 6020, debugAdapter: 6006 });
        expect(fs.promises.rename).toHaveBeenCalledOnce();
        const updated = original
            .replace('6020', '41026')
            .replace('6006', '41027');
        expect(writtenContent()).toBe(updated);

        vi.mocked(fs.promises.writeFile).mockClear();
        const externallyChanged = updated.replace('41026', '6021');
        vi.mocked(fs.promises.readFile).mockResolvedValue(externallyChanged);
        await edit.rollback?.();
        expect(writtenContent()).toBe(
            externallyChanged.replace('41027', '6006'),
        );
    });

    test('writes integration-owned text and built-in .NET settings safely', async () => {
        const execPath = 'C:\\Tools\\Code "Preview".exe';
        const execFlags = '--goto "{file}"\\tail';

        await updateEditorSettings(editorSettingsPath, {
            textEditor: {
                enabled: true,
                execPath,
                execFlags,
            },
            dotnet: { externalEditorId: 7 },
        });

        const content = writtenContent();
        expect(content).toContain(
            `text_editor/external/exec_path = ${JSON.stringify(execPath)}`,
        );
        expect(content).toContain(
            `text_editor/external/exec_flags = ${JSON.stringify(execFlags)}`,
        );
        expect(content).toContain(
            'text_editor/external/use_external_editor = true',
        );
        expect(content).toContain('dotnet/editor/external_editor = 7');
        expect(content).toContain(
            'dotnet/editor/custom_exec_path = "old-custom"',
        );
        expect(content).toContain(
            'dotnet/editor/custom_exec_path_args = "{file}:{line}"',
        );
        expect(fs.promises.writeFile).toHaveBeenCalledWith(
            expect.stringMatching(/\.tmp$/),
            expect.any(String),
            { encoding: 'utf-8', flag: 'wx', mode: 0o600 },
        );
        expect(fs.promises.rename).toHaveBeenCalledWith(
            vi.mocked(fs.promises.writeFile).mock.calls[0][0],
            editorSettingsPath,
        );
    });

    test('writes both custom .NET launch fields as one configuration', async () => {
        const customExecPath = 'C:\\Tools\\Editor "Custom".exe';
        const customExecFlags = '--line "{line}"\\tail';

        await updateEditorSettings(editorSettingsPath, {
            textEditor: { enabled: true },
            dotnet: {
                externalEditorId: 9,
                customLaunchConfiguration: {
                    execPath: customExecPath,
                    execFlags: customExecFlags,
                },
            },
        });

        const content = writtenContent();
        expect(content).toContain('dotnet/editor/external_editor = 9');
        expect(content).toContain(
            `dotnet/editor/custom_exec_path = ${JSON.stringify(customExecPath)}`,
        );
        expect(content).toContain(
            `dotnet/editor/custom_exec_path_args = ${JSON.stringify(customExecFlags)}`,
        );
    });

    test('leaves .NET settings unchanged when the project is standard', async () => {
        await updateEditorSettings(editorSettingsPath, {
            textEditor: { enabled: false },
        });

        const content = writtenContent();
        expect(content).toContain(
            'text_editor/external/use_external_editor = false',
        );
        expect(content).toContain('dotnet/editor/external_editor = 2');
        expect(content).toContain(
            'dotnet/editor/custom_exec_path_args = "{file}:{line}"',
        );
    });

    test('selects generic Disabled for .NET without deleting dormant custom fields', async () => {
        await updateEditorSettings(editorSettingsPath, {
            textEditor: { enabled: false },
            dotnet: null,
        });

        const content = writtenContent();
        expect(content).toContain('dotnet/editor/external_editor = 0');
        expect(content).toContain(
            'dotnet/editor/custom_exec_path = "old-custom"',
        );
        expect(content).toContain(
            'dotnet/editor/custom_exec_path_args = "{file}:{line}"',
        );
    });

    test('adds missing settings inside the resource section', async () => {
        vi.mocked(fs.promises.readFile).mockResolvedValue(
            settingsWithoutCodeEditor,
        );

        await updateEditorSettings(editorSettingsPath, {
            textEditor: {
                enabled: true,
                execPath: '/opt/editor',
                execFlags: '{file}',
            },
            dotnet: { externalEditorId: 6 },
        });

        const content = writtenContent();
        expect(content).toMatch(
            /\[resource\][\s\S]*text_editor\/external\/exec_path = "\/opt\/editor"/,
        );
        expect(content).toContain('dotnet/editor/external_editor = 6');
        expect(content).toContain('interface/theme/preset = "Breeze Dark"');
    });

    test('rejects a missing settings file without writing', async () => {
        vi.mocked(fs.existsSync).mockReturnValue(false);

        await expect(
            updateEditorSettings(editorSettingsPath, {
                textEditor: { enabled: true },
            }),
        ).rejects.toThrow('Editor settings file not found');
        expect(fs.promises.writeFile).not.toHaveBeenCalled();
        expect(fs.promises.rename).not.toHaveBeenCalled();
    });
});
