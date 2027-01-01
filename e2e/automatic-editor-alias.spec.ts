import { commandPath, invokeEditor, manifestPlatform, runWrapper, windows, writeEditor } from './support/command-line-fixture';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { InstalledRelease, RegisterCustomEngineResult } from '@shared/contracts';
import { closeFixture, launchFixture, type ElectronApplication, expect, type Page, type Locator, test } from './support/electron.fixture';
import { THEMES } from './support/e2e-fixture-theme';
import { applyTheme, createFixtureHome, writeJson } from './support/e2e-fixture-runtime';
import { getMainWindow } from './splashscreen/getMainWindow';

let app: ElectronApplication;
let page: Page;
let home: string;
let prefsPath: string;
const choiceName = 'Automatically create named aliases';
const choice = () => page.getByRole('checkbox', { name: choiceName, exact: true });
test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
    home = await fs.realpath(await createFixtureHome());
    prefsPath = path.join(home, '.gd-launcher', 'prefs.json');
    const prefs = JSON.parse(await fs.readFile(prefsPath, 'utf8'));
    delete prefs.auto_create_editor_aliases;
    await writeJson(prefsPath, { ...prefs, first_run: true, language: 'en', auto_start: false, start_in_tray: false });
    await writeJson(path.join(home, '.gd-launcher', 'installed-releases.json'), []);
    await writeJson(path.join(home, '.gd-launcher', 'projects.json'), []);
    app = await launchFixture(home);
    page = await getMainWindow(app);
    await app.evaluate(({ ipcMain }, platform) => {
        ipcMain.removeHandler('app.getPlatform');
        ipcMain.handle('app.getPlatform', () => ({ success: true, data: platform }));
        ipcMain.removeHandler('app.setAutoStart');
        ipcMain.handle('app.setAutoStart', () => ({ success: true, data: { success: true } }));
    }, os.platform());
    await page.evaluate(() => localStorage.setItem('godot-launcher.onboarding.step', 'preferences'));
    await page.reload();
});

test.afterAll(async () => {
    await closeFixture(app, home);
});

/**
 * Calls the real preload-facing main handler and unwraps its transport response.
 * @param manifest - Fixture-owned custom manifest.
 * @param replaceExisting - Whether this registration explicitly replaces its identity.
 */
async function register(manifest: string, replaceExisting = false): Promise<RegisterCustomEngineResult> {
    return invokeEditor<RegisterCustomEngineResult>(page, 'editorInstalls.registerCustomEditor', manifest, {replaceExisting});
}

/**
 * Creates a real disposable editor and manifest for automatic alias setup.
 * @param version - Portable custom identity and suggestion source.
 * @param suffix - Directory distinguishing replacement fixtures.
 */
async function manifestFor(version: string, suffix = '') {
    const directory = path.join(home, `editor-${version}${suffix}`);
    const editor = os.platform() === 'darwin' ? path.join(directory, 'Godot.app') : path.join(directory, windows ? 'Godot.exe' : 'Godot');
    const executable = os.platform() === 'darwin' ? path.join(editor, 'Contents', 'MacOS', 'Godot') : editor;
    await fs.mkdir(path.dirname(executable), { recursive: true });
    if (version === '4.8-custom' && !suffix) await writeEditor(executable,true);
    else await fs.writeFile(executable,'fixture', {mode:0o755});
    const manifest = path.join(directory, 'manifest.json');
    await writeJson(manifest, { schema_version: 1, version, name: `Custom ${version}`, base_version: '4.8', flavor: 'gdscript', config_version: 5, platforms: [{ platform: manifestPlatform, arch: os.arch(), paths: { editor } }] });
    return { manifest, editor, executable };
}

/**
 * Confirms a reviewed bulk choice, defaulting to keeping existing commands.
 * @param mode - Explicit option to select before confirmation.
 */
async function confirmAliasChange(mode = 'keep') {
    const dialog = page.getByRole('dialog');
    await expect(dialog.locator('input[value="keep"]')).toBeChecked();
    await dialog.locator(`input[value="${mode}"]`).check();
    await dialog.getByRole('button').last().click();
}

/** Verifies successful completion leaves no result dialog or command list. */
async function expectQuietAliasCompletion() {
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('dialog', { name: 'Named alias results' })).toHaveCount(0);
}

/**
 * Verifies rendered panel and action bounds stay fixed while choosing each option.
 * @param dialog - Open bulk-alias confirmation through Electron.
 */
async function assertStableChoices(dialog: Locator) {
    const panel = dialog.locator('section').first();
    const button = dialog.getByRole('button').last();
    await expect(button).toBeEnabled();
    await dialog.evaluate(async element => {
        await Promise.all(element.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => undefined)));
    });
    const bounds = await panel.boundingBox();
    const actionBounds = await button.boundingBox();
    const label = await button.innerText();
    await expect(dialog.getByRole('list')).toHaveCount(0);
    for (const radio of await dialog.getByRole('radio').all()) {
        await radio.check();
        await expect(dialog.getByRole('status')).not.toBeEmpty();
        expect(await panel.boundingBox()).toEqual(bounds);
        expect(await button.boundingBox()).toEqual(actionBounds);
        await expect(button).toHaveText(label);
    }
}

test('onboarding defaults off and saves the same choice shown in Settings', async () => {
    await expect(page.getByTestId('onboarding-step-heading')).toHaveText('Choose your preferences');
    await expect(choice()).toHaveCount(0);
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(page.getByTestId('onboarding-step-heading')).toHaveText('Command line');
    await expect(page.getByRole('radio')).toHaveCount(0);
    await expect(page.getByRole('checkbox')).toHaveCount(1);
    const cliPreview = page.getByRole('region', { name: 'Godot Launcher CLI', exact: true });
    await expect(cliPreview).toContainText('Coming soon');
    await expect(cliPreview).toContainText('Use Godot Launcher from your terminal.');
    await expect(cliPreview.locator('button, input, a, [tabindex]')).toHaveCount(0);
    await expect(choice()).not.toBeChecked();
    const existing = await manifestFor('4.6.1-custom');
    expect(await register(existing.manifest)).toMatchObject({ success: true });
    await choice().click();
    await confirmAliasChange('create-missing');
    await expect(choice()).toBeChecked();
    await expect(fs.access(commandPath(home, 'godot461'))).rejects.toMatchObject({code:'ENOENT'});
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(page.getByTestId('onboarding-step-heading')).toHaveText('Choose your setup');
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(page.getByTestId('onboarding-step-heading')).toHaveText('Choose your preferences');
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(choice()).toBeChecked();
    await expect(fs.access(commandPath(home, 'godot461'))).rejects.toMatchObject({code:'ENOENT'});
    await page.screenshot({ path: test.info().outputPath('automatic-alias-onboarding.png'), animations: 'disabled' });
    // This remains a draft until the existing Finish action persists onboarding.
    expect(JSON.parse(await fs.readFile(prefsPath, 'utf8')).auto_create_editor_aliases).not.toBe(true);
    const addedLater = await manifestFor('4.6.2-custom');
    expect(await register(addedLater.manifest)).toMatchObject({ success: true });
    await page.getByRole('button', { name: 'Finish and view projects', exact: true }).click();
    await page.getByRole('dialog').locator('input[value="create-missing"]').check();
    await expect(page.getByRole('dialog').getByRole('status')).toHaveText('Aliases to create: 2.');
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(choice()).toBeChecked();
    expect(JSON.parse(await fs.readFile(prefsPath, 'utf8')).auto_create_editor_aliases).not.toBe(true);
    await expect(fs.access(commandPath(home, 'godot461'))).rejects.toMatchObject({code:'ENOENT'});
    await expect(fs.access(commandPath(home, 'godot462'))).rejects.toMatchObject({code:'ENOENT'});
    await page.getByRole('button', { name: 'Finish and view projects', exact: true }).click();
    await confirmAliasChange('create-missing');
    await expect(page.getByTestId('btnSettings')).toBeVisible();
    await expectQuietAliasCompletion();
    await expect(fs.access(commandPath(home, 'godot462'))).resolves.toBeUndefined();
    await expect(fs.access(commandPath(home, 'godot461'))).resolves.toBeUndefined();
    await expect(page.getByTestId('btnSettings')).toBeVisible();
    await page.getByTestId('btnSettings').click();
    await page.getByTestId('tabInstalls').click();
    await expect(choice()).toHaveCount(0);
    await page.getByTestId('tabCommandLine').click();
    await expect(page).toHaveURL(/#\/settings\/commandLine$/);
    await expect(choice()).toBeChecked();
    await expect(choice()).toHaveAccessibleDescription(/Godot 4\.7\.2 becomes godot472/);
    await page.screenshot({ path: test.info().outputPath('automatic-alias-settings.png'), animations: 'disabled' });
    expect(JSON.parse(await fs.readFile(prefsPath, 'utf8')).auto_create_editor_aliases).toBe(true);
    await page.reload();
    await expect(choice()).toBeChecked();
});

test('keeps the static Coming soon badge readable and noninteractive across themes and scaled layouts', async () => {
    const originalViewport = page.viewportSize();
    const previousFont = await page.evaluate(() => document.documentElement.style.fontSize);
    try {
        for (const theme of THEMES) {
            await applyTheme(page, theme);
            await page.getByTestId('btnSettings').click();
            await page.getByTestId('tabConnections').focus();
            await page.keyboard.press('ArrowDown');
            await expect(page.getByTestId('tabCommandLine')).toBeFocused();
            await expect(page.getByTestId('tabCommandLine')).toHaveAttribute('aria-selected', 'true');
            const preview = page.getByRole('region', { name: 'Godot Launcher CLI', exact: true });
            await expect(preview).toContainText('Coming soon');
            await expect(preview.locator('button, input, a, [tabindex]')).toHaveCount(0);
            await page.screenshot({ path: test.info().outputPath(`launcher-cli-preview-${theme.name}.png`), animations: 'disabled' });
            await page.setViewportSize({ width: 1024, height: 760 });
            await page.evaluate(() => { document.documentElement.style.fontSize = '125%'; });
            await expect(preview.getByText('Coming soon', { exact: true })).toBeInViewport();
            expect(await preview.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
            await page.evaluate(value => { document.documentElement.style.fontSize = value; }, previousFont);
            if (originalViewport) await page.setViewportSize(originalViewport);
        }
    } finally {
        await page.evaluate(value => { document.documentElement.style.fontSize = value; }, previousFont);
        if (originalViewport) await page.setViewportSize(originalViewport);
    }
});

test('opens immediately during delayed previews and cancels without a late preference change', async () => {
    await page.getByTestId('btnSettings').click();
    await page.getByTestId('tabCommandLine').click();
    await expect(choice()).toBeChecked();
    await app.evaluate(({ ipcMain }) => {
        const ipc = ipcMain as typeof ipcMain & {
            _invokeHandlers: Map<string, (...args: unknown[]) => unknown>;
            releaseAliasPreview?: () => void;
            aliasPreviewTasks?: Promise<unknown>[];
        };
        const channel = 'editorInstalls.previewAutomaticAliasChange';
        const original = ipc._invokeHandlers.get(channel)!;
        let release!: () => void;
        const gate = new Promise<void>((resolve) => { release = resolve; });
        ipc.aliasPreviewTasks = [];
        ipc.releaseAliasPreview = () => {
            ipcMain.removeHandler(channel);
            ipcMain.handle(channel, original);
            release();
        };
        ipcMain.removeHandler(channel);
        ipcMain.handle(channel, (...args: unknown[]) => {
            const result = gate.then(() => original(...args));
            ipc.aliasPreviewTasks!.push(result);
            return result;
        });
    });
    await choice().click();
    const dialog = page.getByRole('dialog', { name: 'Turn off automatic aliases?' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('status')).toContainText('Checking installed editors...');
    await expect(dialog.getByRole('button', { name: 'Turn off', exact: true })).toBeDisabled();
    await expect(dialog.getByRole('radio').first()).toBeDisabled();
    await expect(dialog.getByRole('button', { name: 'Cancel', exact: true })).toBeEnabled();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await app.evaluate(async ({ ipcMain }) => {
        const ipc = ipcMain as typeof ipcMain & {
            releaseAliasPreview?: () => void;
            aliasPreviewTasks?: Promise<unknown>[];
        };
        ipc.releaseAliasPreview!();
        await Promise.all(ipc.aliasPreviewTasks!);
        delete ipc.releaseAliasPreview;
        delete ipc.aliasPreviewTasks;
    });
    await expect(choice()).toBeChecked();
    expect(JSON.parse(await fs.readFile(prefsPath, 'utf8')).auto_create_editor_aliases).toBe(true);
    await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('retries preview failures before enabling confirmation without changing preferences', async () => {
    await app.evaluate(({ ipcMain }) => {
        const ipc = ipcMain as typeof ipcMain & { _invokeHandlers: Map<string, (...args: unknown[]) => unknown> };
        const channel = 'editorInstalls.previewAutomaticAliasChange';
        const original = ipc._invokeHandlers.get(channel)!;
        ipcMain.removeHandler(channel);
        ipcMain.handle(channel, () => {
            ipcMain.removeHandler(channel);
            ipcMain.handle(channel, original);
            throw new Error('Simulated preview failure');
        });
    });
    await choice().click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('alert')).toHaveText('Could not check availability. Try again.');
    await expect(choice()).toBeChecked();
    await dialog.getByRole('button', { name: 'Retry', exact: true }).click();
    await expect(dialog.getByRole('button', { name: 'Turn off', exact: true })).toBeEnabled();
    await expect(dialog.getByRole('status')).toHaveText('No existing commands will change.');
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(choice()).toBeChecked();
    expect(JSON.parse(await fs.readFile(prefsPath, 'utf8')).auto_create_editor_aliases).toBe(true);
});

test('keeps confirmation visible while applying and finishes without a result modal', async () => {
    await app.evaluate(({ ipcMain }) => {
        const ipc = ipcMain as typeof ipcMain & {
            _invokeHandlers: Map<string, (...args: unknown[]) => unknown>;
            releaseAliasCommit?: () => void;
        };
        const channel = 'editorInstalls.commitAutomaticAliasChange';
        const original = ipc._invokeHandlers.get(channel)!;
        let release!: () => void;
        const gate = new Promise<void>((resolve) => { release = resolve; });
        ipc.releaseAliasCommit = () => {
            ipcMain.removeHandler(channel);
            ipcMain.handle(channel, original);
            release();
        };
        ipcMain.removeHandler(channel);
        ipcMain.handle(channel, (...args: unknown[]) => gate.then(() => original(...args)));
    });
    await choice().click();
    await confirmAliasChange();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('status')).toContainText('Applying...');
    await expect(dialog.getByRole('button', { name: 'Cancel', exact: true })).toBeDisabled();
    await expect(dialog.getByRole('button', { name: 'Turn off', exact: true })).toBeDisabled();
    await expect(dialog.getByRole('radio').first()).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeVisible();
    expect(JSON.parse(await fs.readFile(prefsPath, 'utf8')).auto_create_editor_aliases).toBe(true);
    await app.evaluate(({ ipcMain }) => {
        const ipc = ipcMain as typeof ipcMain & { releaseAliasCommit?: () => void };
        ipc.releaseAliasCommit!();
        delete ipc.releaseAliasCommit;
    });
    await expect(choice()).not.toBeChecked();
    await expectQuietAliasCompletion();
    await choice().click();
    await expect(choice()).toBeChecked();
    await expectQuietAliasCompletion();
});

test('Settings off creates no command; turning it on does not backfill existing editors', async () => {
    await choice().click();
    await confirmAliasChange();
    await expect(choice()).not.toBeChecked();
    await expect(choice()).toBeEnabled();
    const editor = await manifestFor('4.7.2-custom');
    const result = await register(editor.manifest);
    expect(result.success).toBe(true);
    expect(result.commandLineAlias).toBeUndefined();
    await expect(fs.access(commandPath(home, 'godot472'))).rejects.toMatchObject({code:'ENOENT'});
    await choice().click();
    await confirmAliasChange();
    await expect(choice()).toBeChecked();
    await expect(choice()).toBeEnabled();
    await expect(fs.access(commandPath(home, 'godot472'))).rejects.toMatchObject({code:'ENOENT'});
});

test('automatically creates a real command and keeps it when the setting is turned off', async () => {
    const editor = await manifestFor('4.8-custom');
    const result = await register(editor.manifest);
    expect(result).toMatchObject({ success: true, commandLineAlias: { name: 'godot48', pathChanged: true } });
    const content = await fs.readFile(commandPath(home, 'godot48'), 'utf8');
    expect(content).toContain(editor.executable);
    const {stdout: output,code} = await runWrapper(commandPath(home, 'godot48'), [], home);
    expect(code).toBe(0);
    expect(output).toBe('automatic alias fixture\n');
    await expect(fs.access(commandPath(home, 'godot'))).rejects.toMatchObject({code:'ENOENT'});
    await page.reload();
    await choice().click();
    await confirmAliasChange();
    await expect(choice()).not.toBeChecked();
    await expect(choice()).toBeEnabled();
    expect(await fs.readFile(commandPath(home, 'godot48'), 'utf8')).toBe(content);
    await choice().click();
    await confirmAliasChange();
    await expect(choice()).toBeChecked();
    await expect(choice()).toBeEnabled();
    const replacement = await manifestFor('4.8-custom', '-replacement');
    expect(await register(replacement.manifest, true)).toMatchObject({ success: true });
    expect(await fs.readFile(commandPath(home, 'godot48'), 'utf8')).toContain(replacement.executable);
});

test('a collision keeps the new editor registered and leaves existing commands untouched', async () => {
    const original = await fs.readFile(commandPath(home, 'godot48'), 'utf8');
    const editor = await manifestFor('4.8-another');
    const result = await register(editor.manifest);
    expect(result).toMatchObject({ success: true, commandLineAlias: { name: 'godot48', pathChanged: false } });
    expect(result.commandLineAlias?.error).toContain('Already used by');
    expect(await fs.readFile(commandPath(home, 'godot48'), 'utf8')).toBe(original);
    const installed = JSON.parse(await fs.readFile(path.join(home, '.gd-launcher', 'installed-releases.json'), 'utf8')) as InstalledRelease[];
    expect(installed.some(release => release.version === '4.8-another')).toBe(true);
    await expect(fs.access(editor.executable)).resolves.toBeUndefined();
});

test('reports collision feedback through the normal custom registration UI', async () => {
    const editor = await manifestFor('4.8-third');
    await app.evaluate(({ ipcMain }, manifest) => {
        const channel = 'app.openFileDialog';
        const ipc = ipcMain as typeof ipcMain & { _invokeHandlers: Map<string, (...args: unknown[]) => unknown> };
        const original = ipc._invokeHandlers.get(channel)!;
        ipcMain.removeHandler(channel);
        ipcMain.handle(channel, () => {
            ipcMain.removeHandler(channel);
            ipcMain.handle(channel, original);
            return { success: true, data: { canceled: false, filePaths: [manifest] } };
        });
    }, editor.manifest);
    await page.getByTestId('btnInstalls').click();
    await page.getByTestId('btnAddCustomEngineMenu').click();
    await page.getByTestId('btnAddCustomEngine').click();
    const success = page.getByRole('dialog', { name: 'Success', exact: true });
    await expect(success).toContainText('4.8-third');
    await success.getByRole('button', { name: 'Ok', exact: true }).click();
    const warning = page.getByRole('article', { name: 'Could not finish setting up godot48', exact: true });
    await expect(warning).toContainText('Already used by');
    await expect(page.getByTestId('installedReleaseRow_4.8-third_standard')).toBeVisible();
    await warning.getByRole('button', { name: /Dismiss/ }).click();
});

test('reports completed official setup with terminal restart guidance on the shared progress channel', async () => {
    const installed = JSON.parse(await fs.readFile(path.join(home, '.gd-launcher', 'installed-releases.json'), 'utf8')) as InstalledRelease[];
    await app.evaluate(({ BrowserWindow }, release) => {
        const progress = { id: 'automatic-alias-complete-fixture', version: release.version, mono: release.mono, prerelease: false, published_at: null, stage: 'complete', canCancel: false, percent: 100, release, commandLineAlias: { name: 'godot48', pathChanged: true } };
        for (const window of BrowserWindow.getAllWindows()) window.webContents.send('release-install-progress', progress);
    }, installed[0]);
    const notice = page.getByRole('article', { name: 'Command godot48 created', exact: true });
    await expect(notice).toContainText('Restart your terminal');
    await expect(notice).toHaveCount(1);
    await notice.getByRole('button', { name: /Dismiss/ }).click();
});

test('keeps the confirmed choice when saving fails and allows an explicit retry', async () => {
    await page.getByTestId('btnSettings').click();
    await page.getByTestId('tabCommandLine').click();
    await expect(choice()).toBeChecked();
    await app.evaluate(({ ipcMain }) => {
        const channel = 'editorInstalls.commitAutomaticAliasChange';
        const ipc = ipcMain as typeof ipcMain & { _invokeHandlers: Map<string, (...args: unknown[]) => unknown> };
        const original = ipc._invokeHandlers.get(channel)!;
        ipcMain.removeHandler(channel);
        ipcMain.handle(channel, () => {
            ipcMain.removeHandler(channel);
            ipcMain.handle(channel, original);
            throw new Error('Simulated preference write failure');
        });
    });
    await choice().click();
    await confirmAliasChange();
    await expect(page.getByRole('dialog').getByRole('alert')).toContainText('Simulated preference write failure');
    await expect(choice()).toBeChecked();
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(choice()).toBeEnabled();
    await choice().click();
    await confirmAliasChange();
    await expect(choice()).not.toBeChecked();
    await expect(page.getByRole('alert')).toHaveCount(0);
});


test('offers existing editors on enable and preserves commands when cancelled or kept', async () => {
    const first = await manifestFor('4.9-custom');
    const second = await manifestFor('5.0-custom');
    expect(await register(first.manifest)).toMatchObject({ success: true });
    expect(await register(second.manifest)).toMatchObject({ success: true });
    await choice().click();
    await expect(page.getByRole('dialog').locator('input[value="keep"]')).toBeChecked();
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(choice()).not.toBeChecked();
    await expect(fs.access(commandPath(home, 'godot49'))).rejects.toMatchObject({code:'ENOENT'});
    await choice().click();
    await confirmAliasChange();
    await expect(choice()).toBeChecked();
    await expect(fs.access(commandPath(home, 'godot49'))).rejects.toMatchObject({code:'ENOENT'});
    await choice().click();
    await confirmAliasChange();
    await expect(choice()).not.toBeChecked();
    await choice().click();
    const dialog = page.getByRole('dialog');
    await assertStableChoices(dialog);
    await dialog.locator('input[value="create-missing"]').check();
    await expect(dialog.getByRole('status')).toContainText('Aliases to create:');
    await expect(fs.access(commandPath(home, 'godot49'))).rejects.toMatchObject({code:'ENOENT'});
    await dialog.getByRole('button').last().click();
    await expectQuietAliasCompletion();
    await expect(choice()).toBeChecked();
    expect(await fs.readFile(commandPath(home, 'godot49'), 'utf8')).toContain(first.executable);
    expect(await fs.readFile(commandPath(home, 'godot50'), 'utf8')).toContain(second.executable);
});

test('shows readable cancellable bulk previews in both themes and scaled layouts', async () => {
    const viewport = page.viewportSize();
    const fontSize = await page.evaluate(() => document.documentElement.style.fontSize);
    try {
        for (const theme of THEMES) {
            await applyTheme(page, theme);
            await page.getByTestId('btnSettings').click();
            await page.getByTestId('tabCommandLine').click();
            await choice().click();
            const dialog = page.getByRole('dialog');
            await expect(dialog.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused();
            await dialog.locator('input[value="remove-automatic"]').check();
            await assertStableChoices(dialog);
            await page.screenshot({ path: test.info().outputPath(`automatic-alias-bulk-${theme.name}.png`), animations: 'disabled' });
            await page.setViewportSize({ width: 1024, height: 760 });
            await page.evaluate(() => { document.documentElement.style.fontSize = '125%'; });
            await expect(dialog.getByRole('button').last()).toBeInViewport();
            await assertStableChoices(dialog);
            await page.screenshot({ path: test.info().outputPath(`automatic-alias-bulk-${theme.name}-scaled.png`), animations: 'disabled' });
            await page.keyboard.press('Escape');
            await expect(choice()).toBeChecked();
            await page.evaluate(value => { document.documentElement.style.fontSize = value; }, fontSize);
            if (viewport) await page.setViewportSize(viewport);
        }
    } finally {
        await page.evaluate(value => { document.documentElement.style.fontSize = value; }, fontSize);
        if (viewport) await page.setViewportSize(viewport);
    }
});

test('removes only automatic aliases or all named aliases while preserving the default godot command', async () => {
    await invokeEditor(page,'editorInstalls.setCommandLineAlias', { version: '5.0-custom', mono: false }, 'my-editor');
    await invokeEditor(page,'editorInstalls.setCommandLineGodot', { version: '5.0-custom', mono: false });
    await expect(fs.access(commandPath(home, 'godot50'))).rejects.toMatchObject({code:'ENOENT'});
    const manualContent = await fs.readFile(commandPath(home, 'my-editor'), 'utf8');
    const defaultContent = await fs.readFile(commandPath(home, 'godot'), 'utf8');
    await choice().click();
    const dialog = page.getByRole('dialog');
    await dialog.locator('input[value="remove-automatic"]').check();
    await expect(dialog.getByRole('status')).toContainText('Other named aliases will be kept.');
    await expect(dialog.getByRole('list')).toHaveCount(0);
    await dialog.getByRole('button').last().click();
    await expectQuietAliasCompletion();
    await expect(choice()).not.toBeChecked();
    await expect(fs.access(commandPath(home, 'godot49'))).rejects.toMatchObject({code:'ENOENT'});
    expect(await fs.readFile(commandPath(home, 'my-editor'), 'utf8')).toBe(manualContent);
    expect(await fs.readFile(commandPath(home, 'godot'), 'utf8')).toBe(defaultContent);
    await choice().click();
    await confirmAliasChange();
    await expect(choice()).toBeChecked();
    await choice().click();
    await page.getByRole('dialog').locator('input[value="remove-all"]').check();
    await expect(page.getByRole('dialog').getByRole('status')).toHaveText('Named aliases to remove: 1.');
    await page.getByRole('dialog').getByRole('button').last().click();
    await expectQuietAliasCompletion();
    await expect(choice()).not.toBeChecked();
    await expect(fs.access(commandPath(home, 'my-editor'))).rejects.toMatchObject({code:'ENOENT'});
    expect(await fs.readFile(commandPath(home, 'godot'), 'utf8')).toBe(defaultContent);
});
