import * as fs from 'node:fs';
import path from 'node:path';
import type { ProjectDetails } from '@shared/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
    checkAndUpdateProjects,
    checkProjectHealth,
    checkProjectValid,
} from './checks.js';
import type { ProjectsStore } from './projects/projects.store.js';
import { SetProjectEditorRelease } from './utils/godot.utils.js';

const files = new Map<string, string>();

/** Returns fixture bytes or the missing-file error checked by validation.
 * @param filename - Absolute project or editor path.
 */
function fileContents(filename: string): Buffer {
    const value = files.get(filename);
    if (value === undefined) {
        throw Object.assign(new Error('Missing fixture'), { code: 'ENOENT' });
    }
    return Buffer.from(value);
}

vi.mock('node:fs', () => ({
    existsSync: (filename: string) => files.has(filename),
    readFileSync: fileContents,
    promises: {
        access: async (filename: string) => {
            fileContents(filename);
        },
        readFile: vi.fn(async (filename: string, encoding?: BufferEncoding) => {
            const content = fileContents(filename);
            return encoding ? content.toString(encoding) : content;
        }),
        stat: async (filename: string) => ({
            size: fileContents(filename).length,
            mtimeMs: 1,
        }),
    },
}));

vi.mock('./config/index.js', () => ({
    getCurrentAppConfig: () => ({ e2eFixtures: false }),
}));
vi.mock('./projects/project-lsp-port.util.js', () => ({
    usesLinkedGodotOnLinux: vi.fn().mockResolvedValue(false),
}));
vi.mock('./utils/godot.utils.js', () => ({ SetProjectEditorRelease: vi.fn() }));
vi.mock('electron-log', () => ({
    default: { info: vi.fn(), warn: vi.fn() },
}));

beforeEach(() => {
    files.clear();
    vi.clearAllMocks();
});

/** Seeds a valid project, its editor and the project launch path.
 * @param name - Unique project name and folder within the fixture.
 */
function createProject(name: string): ProjectDetails {
    const directory = path.resolve('projects', name);
    const install = path.resolve('editors', '4.2.0');
    const editor = path.join(install, 'Godot.exe');
    const launch = path.join(directory, 'Godot.exe');
    const editorData = path.join(directory, 'editor_data');
    files.set(path.join(directory, 'project.godot'), 'config_version=5');
    files.set(editor, '');
    files.set(launch, '');
    return {
        name,
        path: directory,
        version: '4.2.0',
        version_number: 40200,
        renderer: 'forward_plus',
        editor_settings_path: editorData,
        editor_settings_file: path.join(editorData, 'editor_settings-4.2.tres'),
        last_opened: null,
        release: {
            version: '4.2.0',
            version_number: 40200,
            install_path: install,
            editor_path: editor,
            platform: 'win32',
            arch: 'x86_64',
            mono: false,
            prerelease: false,
            config_version: 5,
            published_at: null,
            valid: true,
        },
        launch_path: launch,
        config_version: 5,
        codeEditorId: null,
        withGit: false,
        valid: true,
    };
}

describe('checkProjectValid', () => {
    it('keeps project with invalid release and flags it accordingly', async () => {
        const project = createProject('Sample Project');
        files.delete(project.release.editor_path);
        files.delete(project.launch_path);

        const validatedProject = await checkProjectValid(project);

        expect(validatedProject.valid).toBe(false);
        expect(validatedProject.release.valid).toBe(false);
        expect(validatedProject.invalid_reason).toBe('missing_editor');
        expect(validatedProject.release.version).toBe('4.2.0');
        expect(SetProjectEditorRelease).not.toHaveBeenCalled();
    });

    it('flags missing project file separately from a valid editor', async () => {
        const project = createProject('Missing File Project');
        files.delete(path.join(project.path, 'project.godot'));

        const validatedProject = await checkProjectValid(project);

        expect(validatedProject.valid).toBe(false);
        expect(validatedProject.release.valid).toBe(true);
        expect(validatedProject.invalid_reason).toBe('missing_project_file');
    });

    it('clears stale invalid reason when project and editor are valid', async () => {
        const project = createProject('Recovered Project');
        project.release.valid = false;
        project.valid = false;
        project.invalid_reason = 'missing_editor';

        const validatedProject = await checkProjectValid(project);

        expect(validatedProject.valid).toBe(true);
        expect(validatedProject.release.valid).toBe(true);
        expect(validatedProject.invalid_reason).toBeUndefined();
    });

    it('refreshes project icon path from project.godot', async () => {
        const project = createProject('Icon Project');
        project.icon_path = 'file:///stale/icon.svg';
        const iconPath = path.join(project.path, 'assets', 'icon.svg');
        files.set(iconPath, '<svg></svg>');
        files.set(
            path.join(project.path, 'project.godot'),
            'config_version=5\n[application]\nconfig/icon="res://assets/icon.svg"\n',
        );

        const validatedProject = await checkProjectValid(project);

        expect(validatedProject.icon_path).toBe(
            `data:image/svg+xml;base64,${Buffer.from('<svg></svg>').toString(
                'base64',
            )}`,
        );

        const readFile = vi.mocked(fs.promises.readFile);
        readFile.mockClear();
        await expect(checkProjectHealth(validatedProject)).resolves.toEqual(
            expect.objectContaining({ icon_path: validatedProject.icon_path }),
        );
        expect(readFile).not.toHaveBeenCalled();

        files.set(iconPath, '<svg>changed</svg>');
        const refreshedProject = await checkProjectHealth(validatedProject);
        expect(refreshedProject.icon_path).toBe(
            `data:image/svg+xml;base64,${Buffer.from(
                '<svg>changed</svg>',
            ).toString('base64')}`,
        );
        expect(readFile).toHaveBeenCalledExactlyOnceWith(iconPath);
    });

    it('updates withGit from repository inspection', async () => {
        const project = createProject('Git Project');
        const gitService = {
            inspectRepository: vi.fn().mockResolvedValue({
                status: 'inside-work-tree',
                root: project.path,
                isProjectRoot: true,
                kind: 'standard',
            }),
        };
        const validatedProject = await checkProjectValid(
            project,
            {},
            gitService as never,
        );

        expect(validatedProject.withGit).toBe(true);
        expect(gitService.inspectRepository).toHaveBeenCalledWith(project.path);
    });

    it('does not repair missing launch path when passive validation disables repair', async () => {
        const project = createProject('Passive Project');
        files.delete(project.launch_path);

        const validatedProject = await checkProjectValid(project, {
            repairMissingLaunchPath: false,
        });

        expect(validatedProject.valid).toBe(true);
        expect(validatedProject.release.valid).toBe(true);
        expect(SetProjectEditorRelease).not.toHaveBeenCalled();
    });

    it('repairs a missing launch path with the selected export templates', async () => {
        const project = createProject('Repair Project');
        files.delete(project.launch_path);
        project.exportTemplateMode = 'shared';
        project.exportTemplateBuilds = {
            '4.2.stable': 'f62b4564-1e52-4b54-b740-876543210abc',
        };
        await checkProjectValid(project);
        expect(SetProjectEditorRelease).toHaveBeenCalledWith(
            path.dirname(project.launch_path),
            project.release,
            undefined,
            project.exportTemplateMode,
            project.exportTemplateBuilds,
        );
    });

    it('preserves the persisted code editor selection during validation', async () => {
        const project = createProject('VSCode Project');
        project.codeEditorId = 'vscode';
        files.set(
            project.editor_settings_file,
            '[resource]\ntext_editor/external/use_external_editor = false\n',
        );

        const validatedProject = await checkProjectValid(project);

        expect(validatedProject.codeEditorId).toBe('vscode');
    });
});

describe('checkAndUpdateProjects', () => {
    it('validates and persists through the canonical store update', async () => {
        const project = createProject('Sample');
        files.delete(project.release.editor_path);
        const update = vi.fn(async (mutator) => mutator([project]));
        const store = { update } as unknown as ProjectsStore;

        const result = await checkAndUpdateProjects({}, undefined, store);

        expect(update).toHaveBeenCalledOnce();
        expect(result).toMatchObject([
            { valid: false, invalid_reason: 'missing_editor' },
        ]);
    });

    it('validates at most four projects through one Git session', async () => {
        const projects = Array.from({ length: 5 }, (_, index) =>
            createProject(`Project ${index}`),
        );
        let activeInspections = 0;
        let maxActiveInspections = 0;
        const releaseInspections: Array<() => void> = [];
        const inspectRepository = vi.fn(
            () =>
                new Promise<{ status: 'not-a-repository' }>((resolve) => {
                    activeInspections += 1;
                    maxActiveInspections = Math.max(
                        maxActiveInspections,
                        activeInspections,
                    );
                    releaseInspections.push(() => {
                        activeInspections -= 1;
                        resolve({ status: 'not-a-repository' });
                    });
                }),
        );
        const createRepositoryInspectionSession = vi.fn(async () => ({
            inspectRepository,
        }));
        const update = vi.fn(async (mutator) => mutator(projects));
        const store = { update } as unknown as ProjectsStore;

        const validation = checkAndUpdateProjects(
            {},
            { createRepositoryInspectionSession } as never,
            store,
        );
        await vi.waitFor(() => {
            expect(inspectRepository).toHaveBeenCalledTimes(4);
        });
        expect(maxActiveInspections).toBe(4);
        expect(createRepositoryInspectionSession).toHaveBeenCalledOnce();

        releaseInspections.splice(0).forEach((release) => {
            release();
        });
        await vi.waitFor(() => {
            expect(inspectRepository).toHaveBeenCalledTimes(5);
        });
        releaseInspections.splice(0).forEach((release) => {
            release();
        });

        await expect(validation).resolves.toHaveLength(5);
        expect(maxActiveInspections).toBe(4);
    });
});
