import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CodeEditorProjectContext } from '../../codeEditorIntegration.types.js';
import { VSCodeIntegration } from './vscodeIntegration.js';

const fsMocks = vi.hoisted(() => ({
    existsSync: vi.fn(),
}));

vi.mock('node:fs', () => ({
    existsSync: fsMocks.existsSync,
    default: { existsSync: fsMocks.existsSync },
}));

const installationMocks = vi.hoisted(() => ({
    getVSCodeInstallPath: vi.fn(),
    resolveVSCodeGodotExecPath: vi.fn(),
}));

const projectConfigurationMocks = vi.hoisted(() => ({
    addOrUpdateVSCodeRecommendedExtensions: vi.fn(),
    updateVSCodeSettings: vi.fn(),
    addGDScriptDebugProfile: vi.fn(),
}));

vi.mock('./vscodeInstallation.js', () => installationMocks);
vi.mock('./vscodeProjectConfiguration.js', () => projectConfigurationMocks);
vi.mock('../gdscript-debug-profile.util.js', () => projectConfigurationMocks);

function createContext(
    overrides: Partial<CodeEditorProjectContext> = {},
): CodeEditorProjectContext {
    return {
        projectPath: path.resolve('project'),
        godotLaunchPath: path.resolve('godot', 'Godot'),
        godotVersion: 4.3,
        mono: false,
        editorSettingsFile: path.resolve('editor_settings.tres'),
        editorSettingsFilename: 'editor_settings.tres',
        editorSettingsFormat: 3,
        ...overrides,
    };
}

describe('VSCodeIntegration', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        fsMocks.existsSync.mockReturnValue(false);
        installationMocks.resolveVSCodeGodotExecPath.mockImplementation(
            (installationPath: string) => installationPath,
        );
        projectConfigurationMocks.updateVSCodeSettings.mockResolvedValue([]);
        projectConfigurationMocks.addGDScriptDebugProfile.mockResolvedValue([]);
        projectConfigurationMocks.addOrUpdateVSCodeRecommendedExtensions.mockResolvedValue(
            [],
        );
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it.each(['darwin', 'linux'])(
        'opens folders without navigation flags on %s',
        (platform) => {
            vi.stubGlobal('process', { ...process, platform });
            expect(
                new VSCodeIntegration().resolveFolderLaunchConfiguration(
                    { path: '/tools/code', version: null },
                    '/project with spaces',
                ),
            ).toEqual({
                command: '/tools/code',
                args: ['/project with spaces'],
            });
        },
    );

    it('preserves custom Windows command wrapper locations', () => {
        vi.stubGlobal('process', { ...process, platform: 'win32' });
        expect(
            new VSCodeIntegration().resolveFolderLaunchConfiguration(
                { path: 'C:\\Code\\bin\\code.cmd', version: null },
                'C:\\My Project',
            ),
        ).toEqual({
            command: 'C:\\Code\\bin\\code.cmd',
            args: ['C:\\My Project'],
        });
    });

    it('detects installations and validates explicit paths independently', async () => {
        const integration = new VSCodeIntegration();
        const candidatePath = path.resolve('tools', 'code');
        installationMocks.getVSCodeInstallPath.mockResolvedValue(candidatePath);

        await expect(
            integration.detectInstallation(candidatePath),
        ).resolves.toEqual({
            path: candidatePath,
            version: null,
        });
        await expect(
            integration.validateInstallation({
                path: candidatePath,
                version: null,
            }),
        ).resolves.toEqual({
            path: candidatePath,
            version: null,
        });

        await expect(integration.validatePath('')).resolves.toEqual({
            valid: false,
            reason: 'Path is empty.',
        });
        await expect(integration.validatePath(candidatePath)).resolves.toEqual({
            valid: false,
            reason: 'Path does not exist.',
        });

        fsMocks.existsSync.mockReturnValue(true);
        installationMocks.getVSCodeInstallPath.mockResolvedValueOnce(null);
        await expect(integration.validatePath(candidatePath)).resolves.toEqual({
            valid: false,
            reason: 'Path is not a supported Visual Studio Code installation.',
        });

        installationMocks.getVSCodeInstallPath.mockResolvedValueOnce(
            candidatePath,
        );
        await expect(
            integration.validatePath(` ${candidatePath} `),
        ).resolves.toEqual({
            valid: true,
            installation: {
                path: candidatePath,
                version: null,
            },
        });
    });

    it('configures VS Code-owned project files through existing utilities', async () => {
        const integration = new VSCodeIntegration();
        const context = createContext({
            mono: true,
            previousCodeEditorId: 'vscodium',
        });
        projectConfigurationMocks.updateVSCodeSettings.mockResolvedValue([
            path.resolve('settings.bad'),
        ]);
        projectConfigurationMocks.addGDScriptDebugProfile.mockResolvedValue([
            path.resolve('launch.bad'),
        ]);
        projectConfigurationMocks.addOrUpdateVSCodeRecommendedExtensions.mockResolvedValue(
            [path.resolve('extensions.bad')],
        );

        await expect(integration.configureProject(context)).resolves.toEqual({
            recoveredConfigFiles: [
                path.resolve('settings.bad'),
                path.resolve('launch.bad'),
                path.resolve('extensions.bad'),
            ],
        });
        expect(
            projectConfigurationMocks.updateVSCodeSettings,
        ).toHaveBeenCalledWith(
            context.projectPath,
            context.godotLaunchPath,
            context.godotVersion,
            context.mono,
            true,
        );
        expect(
            projectConfigurationMocks.addOrUpdateVSCodeRecommendedExtensions,
        ).toHaveBeenCalledWith(context.projectPath, context.mono, true);
        expect(
            projectConfigurationMocks.addGDScriptDebugProfile,
        ).toHaveBeenCalledWith(context.projectPath);
    });

    it.each([true, false])(
        'reports project configuration as %s from the .vscode directory',
        async (configured) => {
            const integration = new VSCodeIntegration();
            const projectPath = path.resolve('project');
            fsMocks.existsSync.mockReturnValue(configured);

            await expect(
                integration.isConfiguredForProject(projectPath),
            ).resolves.toBe(configured);
            expect(fsMocks.existsSync).toHaveBeenCalledWith(
                path.resolve(projectPath, '.vscode'),
            );
        },
    );

    it('passes the Linux executable through with Godot command flags', () => {
        vi.spyOn(process, 'platform', 'get').mockReturnValue('linux');
        const integration = new VSCodeIntegration();
        const executablePath = path.resolve('tools', 'code');

        expect(
            integration.resolveGodotConfiguration({
                installation: {
                    path: executablePath,
                    version: null,
                },
                settings: { execFlagsOverride: null },
                godotFlavor: 'standard',
                godotVersion: 4.3,
            }),
        ).toEqual({
            textEditor: {
                execPath: executablePath,
                execFlags: '{project} --goto {file}:{line}:{col}',
            },
        });
        expect(
            installationMocks.resolveVSCodeGodotExecPath,
        ).toHaveBeenCalledWith(executablePath);
    });

    it('uses the VS Code command script for Godot on Windows when available', () => {
        vi.stubGlobal('process', { ...process, platform: 'win32' });
        const integration = new VSCodeIntegration();
        const executablePath = path.resolve('tools', 'Code.exe');
        const commandPath = path.resolve('tools', 'bin', 'code.cmd');
        installationMocks.resolveVSCodeGodotExecPath.mockReturnValue(
            commandPath,
        );

        expect(
            integration.resolveGodotConfiguration({
                installation: {
                    path: executablePath,
                    version: null,
                },
                settings: { execFlagsOverride: null },
                godotFlavor: 'standard',
                godotVersion: 4.3,
            }),
        ).toEqual({
            textEditor: {
                execPath: commandPath,
                execFlags: '{project} --goto {file}:{line}:{col}',
            },
        });
        expect(
            installationMocks.resolveVSCodeGodotExecPath,
        ).toHaveBeenCalledWith(executablePath);
    });
    it('passes the resolved macOS executable to Godot', () => {
        vi.spyOn(process, 'platform', 'get').mockReturnValue('darwin');
        const integration = new VSCodeIntegration();
        const executablePath =
            '/Applications/Visual Studio Code.app/Contents/MacOS/Code';

        expect(
            integration.resolveGodotConfiguration({
                installation: {
                    path: executablePath,
                    version: null,
                },
                settings: { execFlagsOverride: '--custom {file}' },
                godotFlavor: 'dotnet',
                godotVersion: 4.3,
            }),
        ).toEqual({
            textEditor: {
                execPath: executablePath,
                execFlags: '--custom {file}',
            },
            dotnet: {
                externalEditorId: 4,
            },
        });
    });

    it('uses a manually selected macOS executable directly', () => {
        vi.spyOn(process, 'platform', 'get').mockReturnValue('darwin');
        const integration = new VSCodeIntegration();
        const executablePath =
            '/Applications/Visual Studio Code.app/Contents/MacOS/Code';

        expect(
            integration.resolveGodotConfiguration({
                installation: {
                    path: executablePath,
                    version: null,
                },
                settings: { execFlagsOverride: null },
                godotFlavor: 'standard',
                godotVersion: 4.3,
            }),
        ).toEqual({
            textEditor: {
                execPath: executablePath,
                execFlags: '{project} --goto {file}:{line}:{col}',
            },
        });
    });
});
