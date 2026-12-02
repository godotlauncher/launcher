import * as fs from 'node:fs';
import * as path from 'node:path';
import { Injectable } from '@mariodebono/di';
import type { CodeEditorId } from '@shared/contracts';
import type {
    CodeEditorFolderLaunchConfiguration,
    CodeEditorInstallation,
    CodeEditorIntegration,
    CodeEditorPathValidation,
    CodeEditorProjectConfigurationResult,
    CodeEditorProjectContext,
    GodotCodeEditorConfiguration,
} from '../../codeEditorIntegration.types.js';
import { addGDScriptDebugProfile } from '../gdscript-debug-profile.util.js';
import {
    getVSCodeInstallPath,
    resolveVSCodeGodotExecPath,
} from './vscodeInstallation.js';
import {
    addOrUpdateVSCodeRecommendedExtensions,
    updateVSCodeSettings,
} from './vscodeProjectConfiguration.js';

const VS_CODE_INTEGRATION_ID = 'vscode' as const satisfies CodeEditorId;
const VS_CODE_DEFAULT_EXEC_FLAGS = '{project} --goto {file}:{line}:{col}';

@Injectable()
export class VSCodeIntegration implements CodeEditorIntegration {
    readonly metadata = {
        id: VS_CODE_INTEGRATION_ID,
        displayName: 'Visual Studio Code',
        capabilities: {
            dotnet: true,
        },
    };

    readonly defaultSettings = { execFlags: VS_CODE_DEFAULT_EXEC_FLAGS };
    async detectInstallation(
        customPath?: string,
    ): Promise<CodeEditorInstallation | null> {
        const installationPath = await getVSCodeInstallPath(customPath);
        return installationPath
            ? { path: installationPath, version: null }
            : null;
    }

    async validateInstallation(
        installation: CodeEditorInstallation,
    ): Promise<CodeEditorInstallation | null> {
        const installationPath = await getVSCodeInstallPath(installation.path);
        return installationPath
            ? {
                  path: installationPath,
                  version: installation.version,
              }
            : null;
    }

    async validatePath(
        pathToValidate: string,
    ): Promise<CodeEditorPathValidation> {
        const candidatePath = pathToValidate.trim();
        if (!candidatePath) {
            return {
                valid: false,
                reason: 'Path is empty.',
            };
        }

        if (!fs.existsSync(candidatePath)) {
            return {
                valid: false,
                reason: 'Path does not exist.',
            };
        }

        const installationPath = await getVSCodeInstallPath(candidatePath);
        if (!installationPath) {
            return {
                valid: false,
                reason: 'Path is not a supported Visual Studio Code installation.',
            };
        }

        return {
            valid: true,
            installation: {
                path: installationPath,
                version: null,
            },
        };
    }

    async isConfiguredForProject(projectPath: string): Promise<boolean> {
        return fs.existsSync(path.resolve(projectPath, '.vscode'));
    }

    /**
     * Opens a folder using the configured executable or supported command wrapper.
     * @param installation - Validated VS Code installation.
     * @param projectPath - Registered project directory.
     */
    resolveFolderLaunchConfiguration(
        installation: CodeEditorInstallation,
        projectPath: string,
    ): CodeEditorFolderLaunchConfiguration {
        return { command: installation.path, args: [projectPath] };
    }

    resolveGodotConfiguration(input: {
        installation: CodeEditorInstallation;
        settings: { execFlagsOverride: string | null };
        godotFlavor: 'standard' | 'dotnet';
        godotVersion: number;
    }): GodotCodeEditorConfiguration {
        return {
            textEditor: {
                execPath: resolveVSCodeGodotExecPath(input.installation.path),
                execFlags:
                    input.settings.execFlagsOverride ??
                    this.defaultSettings.execFlags,
            },
            ...(input.godotFlavor === 'dotnet'
                ? {
                      dotnet: {
                          externalEditorId: 4,
                      },
                  }
                : {}),
        };
    }

    /** Configures VS Code workspace settings and debug profiles for a project.
     * @param context - The project and its selected Godot build.
     */
    async configureProject(
        context: CodeEditorProjectContext,
    ): Promise<CodeEditorProjectConfigurationResult> {
        const recoveredConfigFiles = await updateVSCodeSettings(
            context.projectPath,
            context.godotLaunchPath,
            context.godotVersion,
            context.mono,
            context.previousCodeEditorId === 'vscodium',
        );

        recoveredConfigFiles.push(
            ...(await addGDScriptDebugProfile(context.projectPath)),
            ...(await addOrUpdateVSCodeRecommendedExtensions(
                context.projectPath,
                context.mono,
                context.previousCodeEditorId === 'vscodium',
            )),
        );

        return {
            recoveredConfigFiles,
        };
    }
}
