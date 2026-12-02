import {
    mkdir,
    mkdtemp,
    readFile,
    rm,
    symlink,
    writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parse } from 'jsonc-parser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addGDScriptDebugProfile } from './gdscript-debug-profile.util.js';

vi.mock('electron-log', () => ({ default: { warn: vi.fn() } }));

describe('addGDScriptDebugProfile', () => {
    let project: string;
    let launchFile: string;
    const profile = {
        name: 'GDScript: Launch',
        type: 'godot',
        request: 'launch',
    };

    beforeEach(async () => {
        project = await mkdtemp(path.join(tmpdir(), 'gdscript-debug-profile-'));
        await mkdir(path.join(project, '.vscode'));
        launchFile = path.join(project, '.vscode', 'launch.json');
    });

    afterEach(async () => {
        await rm(project, { recursive: true, force: true });
    });

    it('creates a minimal launch profile with no fixed port', async () => {
        await expect(addGDScriptDebugProfile(project)).resolves.toEqual([]);
        expect(JSON.parse(await readFile(launchFile, 'utf8'))).toEqual({
            version: '0.2.0',
            configurations: [profile],
        });
    });

    it('preserves comments and existing profiles and adds the new profile only once', async () => {
        const originalProfiles = [
            { name: 'C# Debug', type: 'coreclr', request: 'launch' },
            {
                name: 'Godot: Debug via Editor (Launcher)',
                type: 'godot',
                request: 'launch',
                debugServer: 42018,
            },
        ];
        await writeFile(
            launchFile,
            `\uFEFF{
    // Keep both profiles
    "version": "0.2.0",
    "configurations": [
        ${JSON.stringify(originalProfiles[0])},
        ${JSON.stringify(originalProfiles[1])}, // Use the running Godot editor
    ],
}\n`,
        );
        await addGDScriptDebugProfile(project);
        const updated = await readFile(launchFile, 'utf8');
        expect(updated.startsWith('\uFEFF')).toBe(true);
        expect(updated).toContain('// Keep both profiles');
        expect(updated).toContain(
            `${JSON.stringify(originalProfiles[1])}, // Use the running Godot editor`,
        );
        expect(parse(updated.slice(1)).configurations).toEqual([
            ...originalProfiles,
            profile,
        ]);

        await addGDScriptDebugProfile(project);
        expect(await readFile(launchFile, 'utf8')).toBe(updated);
    });

    it('keeps an existing Godot Tools launch profile byte for byte', async () => {
        const raw = JSON.stringify({
            configurations: [
                {
                    ...profile,
                    name: 'Debug this scene',
                    port: 6007,
                    scene: 'current',
                },
            ],
        });
        await writeFile(launchFile, raw);
        await addGDScriptDebugProfile(project);
        expect(await readFile(launchFile, 'utf8')).toBe(raw);
    });

    it('preserves an ambiguous file with duplicate configuration arrays', async () => {
        const raw = '{ "configurations": [], "configurations": [] }';
        await writeFile(launchFile, raw);
        await expect(addGDScriptDebugProfile(project)).rejects.toThrow(
            'duplicate configurations',
        );
        expect(await readFile(launchFile, 'utf8')).toBe(raw);
    });

    it('keeps a backup of malformed configuration before generating a new profile', async () => {
        const original = '{ "configurations": [';
        await writeFile(launchFile, original);
        const recovered = await addGDScriptDebugProfile(project);
        expect(recovered).toHaveLength(1);
        expect(await readFile(recovered[0], 'utf8')).toBe(original);
        expect(
            JSON.parse(await readFile(launchFile, 'utf8')).configurations,
        ).toEqual([profile]);
    });

    it.skipIf(process.platform === 'win32')(
        'leaves malformed configuration alone in a linked workspace directory',
        async () => {
            const linkedWorkspace = path.join(project, 'other-workspace');
            await mkdir(linkedWorkspace);
            await rm(path.dirname(launchFile), { recursive: true });
            await symlink(linkedWorkspace, path.dirname(launchFile), 'dir');
            const raw = '{ "configurations": [';
            await writeFile(launchFile, raw);

            await expect(addGDScriptDebugProfile(project)).rejects.toThrow(
                'Invalid code editor workspace directory',
            );
            await expect(readFile(launchFile, 'utf8')).resolves.toBe(raw);
        },
    );
});
