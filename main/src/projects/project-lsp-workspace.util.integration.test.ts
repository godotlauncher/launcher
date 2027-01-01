import {
    chmod,
    mkdir,
    mkdtemp,
    readFile,
    rm,
    stat,
    writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { type ParseError, parse } from 'jsonc-parser';
import { afterEach, beforeEach, expect, test } from 'vitest';
import {
    syncProjectDebugProfile,
    syncProjectLspWorkspace,
} from './project-lsp-workspace.util.js';

let project: string;
let workspace: string;

beforeEach(async () => {
    project = await mkdtemp(path.join(tmpdir(), 'workspace-port-edit-'));
    workspace = path.join(project, '.vscode');
    await mkdir(workspace);
});

afterEach(async () => {
    await rm(project, { recursive: true, force: true });
});

test('updates existing workspace files and preserves native POSIX permissions', async () => {
    const launch = path.join(workspace, 'launch.json');
    const settings = path.join(workspace, 'settings.json');
    await writeFile(launch, '{"configurations":[]}', { mode: 0o600 });
    await writeFile(settings, '{}', { mode: 0o600 });
    if (process.platform !== 'win32') {
        await chmod(launch, 0o600);
        await chmod(settings, 0o640);
    }

    await syncProjectDebugProfile(project, undefined, 42100);
    await syncProjectLspWorkspace(project, undefined, 42101);

    if (process.platform !== 'win32') {
        expect((await stat(launch)).mode & 0o777).toBe(0o600);
        expect((await stat(settings)).mode & 0o777).toBe(0o640);
    }
    expect(parse(await readFile(launch, 'utf8')).configurations).toHaveLength(
        1,
    );
    expect(parse(await readFile(settings, 'utf8'))).toEqual({
        'godotTools.lsp.serverPort': 42101,
    });
});

test('removes the final managed debug profile from a compact array without corrupting it', async () => {
    const launch = path.join(workspace, 'launch.json');
    const user = { name: 'My debug', type: 'godot', request: 'launch' };
    await writeFile(launch, JSON.stringify({ configurations: [user] }));
    await syncProjectDebugProfile(project, undefined, 42100);
    const configured = parse(await readFile(launch, 'utf8'));
    await writeFile(launch, JSON.stringify(configured));

    await syncProjectDebugProfile(project, 42100, undefined);

    expect(JSON.parse(await readFile(launch, 'utf8'))).toEqual({
        configurations: [user],
    });
});

test('follows a LAN address and restores only the host written by Launcher', async () => {
    const settings = path.join(workspace, 'settings.json');
    const hostKey = 'godotTools.lsp.serverHost';
    const portKey = 'godotTools.lsp.serverPort';
    const host = '192.0.2.10';
    const original = JSON.stringify({ 'editor.tabSize': 4, [portKey]: 6005 });
    await writeFile(settings, original);

    const managed = await syncProjectLspWorkspace(project, undefined, 6005, {
        next: host,
    });
    expect(managed).toMatchObject({
        owned: false,
        ownedHost: host,
        changed: true,
    });
    expect(parse(await readFile(settings, 'utf8'))).toMatchObject({
        [hostKey]: host,
    });

    const cleanup = await syncProjectLspWorkspace(
        project,
        undefined,
        undefined,
        { owned: host },
    );
    expect(parse(await readFile(settings, 'utf8'))).toEqual(
        JSON.parse(original),
    );
    await cleanup.rollback?.();
    expect(parse(await readFile(settings, 'utf8'))).toMatchObject({
        [hostKey]: host,
    });

    await expect(
        syncProjectLspWorkspace(project, undefined, 6005, { next: host }),
    ).resolves.toMatchObject({ owned: false, changed: false });
    await expect(
        syncProjectLspWorkspace(project, undefined, 6005, {
            next: '192.0.2.11',
        }),
    ).rejects.toThrow('different language server host');
    expect(parse(await readFile(settings, 'utf8'))).toMatchObject({
        [hostKey]: host,
    });
});

test('preserves a debug profile with duplicate keys instead of treating it as managed', async () => {
    const launch = path.join(workspace, 'launch.json');
    await syncProjectDebugProfile(project, undefined, 42100);
    const original = (await readFile(launch, 'utf8')).replace(
        '"debugServer": 42100',
        '"debugServer": 42000, "debugServer": 42100',
    );
    await writeFile(launch, original);

    await expect(
        syncProjectDebugProfile(project, 42100, 42101),
    ).rejects.toThrow('already uses the Launcher profile name');
    expect(await readFile(launch, 'utf8')).toBe(original);
});

test('flags a different user DAP port and accepts a matching port without writing', async () => {
    const launch = path.join(workspace, 'launch.json');
    const original =
        '{"configurations":[{"name":"My debug","type":"godot","request":"launch","debugServer":6021}]}';
    await writeFile(launch, original);

    await expect(
        syncProjectDebugProfile(project, undefined, 6006, true),
    ).rejects.toThrow('different debug adapter port');
    await expect(
        syncProjectDebugProfile(project, undefined, 6021, true),
    ).resolves.toEqual({ owned: false, changed: false });
    expect(await readFile(launch, 'utf8')).toBe(original);
});

test('relinquishes ownership of a matching debug profile edited by the user', async () => {
    const launch = path.join(workspace, 'launch.json');
    await syncProjectDebugProfile(project, undefined, 6006);
    const edited = (await readFile(launch, 'utf8')).replace(
        '"debugServer": 6006',
        '"debugServer": 6006, "preLaunchTask": "My task"',
    );
    await writeFile(launch, edited);

    await expect(
        syncProjectDebugProfile(project, 6006, 6006, true),
    ).resolves.toEqual({
        owned: false,
        changed: false,
    });
    expect(await readFile(launch, 'utf8')).toBe(edited);
});
test('keeps neighbouring JSONC comments while adding and clearing managed settings', async () => {
    const launch = path.join(workspace, 'launch.json');
    const settings = path.join(workspace, 'settings.json');
    const userProfile = '{"name":"Débogage"}';
    await writeFile(
        launch,
        `{"configurations":[${userProfile} // Keep this launch note\n]}`,
    );
    await writeFile(
        settings,
        '\uFEFF{"editor.tabSize":4 // Keep this tab note\n}',
    );
    await syncProjectDebugProfile(project, undefined, 42100);
    await syncProjectLspWorkspace(project, undefined, 42101);
    expect(await readFile(launch, 'utf8')).toContain(
        `${userProfile}, // Keep this launch note`,
    );
    expect(await readFile(settings, 'utf8')).toContain(
        '4, // Keep this tab note',
    );

    await syncProjectDebugProfile(project, 42100, undefined);
    await syncProjectLspWorkspace(project, 42101, undefined);

    const updatedLaunch = await readFile(launch, 'utf8');
    const updatedSettings = await readFile(settings, 'utf8');
    const errors: ParseError[] = [];
    expect(parse(updatedLaunch, errors)).toEqual({
        configurations: [{ name: 'Débogage' }],
    });
    expect(parse(updatedSettings.slice(1), errors)).toEqual({
        'editor.tabSize': 4,
    });
    expect(errors).toEqual([]);
    expect(updatedLaunch).toContain(`${userProfile} // Keep this launch note`);
    expect(updatedSettings).toContain('4 // Keep this tab note');
});
