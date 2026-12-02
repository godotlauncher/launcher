import * as path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CodeEditorProjectContext } from '../../codeEditorIntegration.types.js';
import { VSCodiumIntegration } from './vscodiumIntegration.js';

const fsMocks = vi.hoisted(() => ({
    existsSync: vi.fn(),
}));

vi.mock('node:fs', () => ({
    existsSync: fsMocks.existsSync,
    default: { existsSync: fsMocks.existsSync },
}));

const installationMocks = vi.hoisted(() => ({
    getVSCodiumInstallation: vi.fn(),
    resolveVSCodiumGodotConfiguration: vi.fn(),
    validateVSCodiumInstallation: vi.fn(),
}));

const projectConfigurationMocks = vi.hoisted(() => ({
    configureVSCodiumProject: vi.fn(),
    addGDScriptDebugProfile: vi.fn(),
}));

vi.mock('./vscodiumInstallation.js', () => installationMocks);
vi.mock('./vscodiumProjectConfiguration.js', () => projectConfigurationMocks);
vi.mock('../gdscript-debug-profile.util.js', () => projectConfigurationMocks);

function createContext(): CodeEditorProjectContext {
    return {
        projectPath: path.resolve('project'),
        godotLaunchPath: path.resolve('godot', 'Godot'),
        godotVersion: 4.5,
        mono: true,
        editorSettingsFile: path.resolve('editor_settings.tres'),
        editorSettingsFilename: 'editor_settings.tres',
        editorSettingsFormat: 3,
        previousCodeEditorId: 'vscode',
    };
}

describe('VSCodiumIntegration', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        fsMocks.existsSync.mockReturnValue(false);
        projectConfigurationMocks.addGDScriptDebugProfile.mockResolvedValue([]);
        projectConfigurationMocks.configureVSCodiumProject.mockResolvedValue(
            [],
        );
        installationMocks.resolveVSCodiumGodotConfiguration.mockImplementation(
            (execPath: string, execFlags: string) => ({ execPath, execFlags }),
        );
    });

    it('preserves the Flatpak application prefix when opening a folder', () => {
        const original = Object.getOwnPropertyDescriptor(process, 'platform');
        Object.defineProperty(process, 'platform', {
            configurable: true,
            value: 'linux',
        });
        try {
            expect(
                new VSCodiumIntegration().resolveFolderLaunchConfiguration(
                    { path: '/usr/bin/flatpak', version: null },
                    '/project with spaces',
                ),
            ).toEqual({
                command: '/usr/bin/flatpak',
                args: ['run', 'com.vscodium.codium', '/project with spaces'],
            });
        } finally {
            if (original) Object.defineProperty(process, 'platform', original);
        }
    });

    it('exposes stable integration metadata and defaults', () => {
        const integration = new VSCodiumIntegration();

        expect(integration.metadata).toEqual({
            id: 'vscodium',
            displayName: 'VSCodium',
            capabilities: { dotnet: true },
        });
        expect(integration.defaultSettings.execFlags).toBe(
            '{project} --goto {file}:{line}:{col}',
        );
    });

    it('detects and validates installations without automatic fallback', async () => {
        const integration = new VSCodiumIntegration();
        const executablePath = path.resolve('tools', 'VSCodium');
        installationMocks.getVSCodiumInstallation.mockResolvedValue({
            path: executablePath,
            version: '1.2.3',
        });

        await expect(
            integration.detectInstallation(executablePath),
        ).resolves.toEqual({ path: executablePath, version: '1.2.3' });
        expect(installationMocks.getVSCodiumInstallation).toHaveBeenCalledWith(
            executablePath,
        );

        installationMocks.validateVSCodiumInstallation.mockResolvedValue({
            path: executablePath,
            version: '1.2.3',
        });
        await expect(
            integration.validateInstallation({
                path: executablePath,
                version: '1.2.3',
            }),
        ).resolves.toEqual({ path: executablePath, version: '1.2.3' });
        expect(
            installationMocks.validateVSCodiumInstallation,
        ).toHaveBeenCalledWith({
            path: executablePath,
            version: '1.2.3',
        });

        await expect(integration.validatePath('   ')).resolves.toEqual({
            valid: false,
            reason: 'Path is empty.',
        });

        installationMocks.getVSCodiumInstallation.mockResolvedValueOnce(null);
        await expect(
            integration.validatePath(` ${executablePath} `),
        ).resolves.toEqual({
            valid: false,
            reason: 'Path is not a supported VSCodium installation.',
        });
    });

    it('uses the exact generic editor command and .NET fallback ID zero', () => {
        const integration = new VSCodiumIntegration();
        const executablePath = path.resolve('tools', 'codium');

        expect(
            integration.resolveGodotConfiguration({
                installation: { path: executablePath, version: null },
                settings: { execFlagsOverride: '--custom {file}' },
                godotFlavor: 'dotnet',
                godotVersion: 4,
            }),
        ).toEqual({
            textEditor: {
                execPath: executablePath,
                execFlags: '--custom {file}',
            },
            dotnet: { externalEditorId: 0 },
        });
        expect(
            installationMocks.resolveVSCodiumGodotConfiguration,
        ).toHaveBeenCalledWith(executablePath, '--custom {file}');
    });

    it('detects the shared .vscode directory and configures project files', async () => {
        const integration = new VSCodiumIntegration();
        const context = createContext();
        fsMocks.existsSync.mockReturnValue(true);
        projectConfigurationMocks.configureVSCodiumProject.mockResolvedValue([
            path.resolve('settings.bad'),
        ]);
        projectConfigurationMocks.addGDScriptDebugProfile.mockResolvedValue([
            path.resolve('launch.bad'),
        ]);

        await expect(
            integration.isConfiguredForProject('project'),
        ).resolves.toBe(true);
        expect(fsMocks.existsSync).toHaveBeenCalledWith(
            path.resolve('project', '.vscode'),
        );
        await expect(integration.configureProject(context)).resolves.toEqual({
            recoveredConfigFiles: [
                path.resolve('settings.bad'),
                path.resolve('launch.bad'),
            ],
        });
        expect(
            projectConfigurationMocks.configureVSCodiumProject,
        ).toHaveBeenCalledWith(
            context.projectPath,
            context.godotLaunchPath,
            context.godotVersion,
            true,
            'vscode',
        );
        expect(
            projectConfigurationMocks.addGDScriptDebugProfile,
        ).toHaveBeenCalledWith(context.projectPath);
    });
});
