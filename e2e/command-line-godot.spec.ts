import { missingFile } from './support/fixture-io';
import { commandPath, createCommandLineEditors, invokeEditor, registration, runWrapper, windows } from './support/command-line-fixture';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { closeFixture, launchFixture, type ElectronApplication, expect, type Page, test } from './support/electron.fixture';
import { CommandLinePathAdapter } from '../main/src/editor-installs/command-line-path.adapter';
import { createGodotWrapper } from '../main/src/editor-installs/command-line-godot.util';
import { getMainWindow } from './splashscreen/getMainWindow';
import { THEMES } from './support/e2e-fixture-theme';
import { SAMPLE_INSTALLED_RELEASES_WITH_CUSTOM } from './support/e2e-fixture-data';
import { applyTheme, createFixtureHome, setAppLanguage, writeJson } from './support/e2e-fixture-runtime';

let app: ElectronApplication;
let page: Page;
let home: string;
let executable: string;
let wrapper: string;
let firstRow: ReturnType<Page['getByTestId']>;
let secondRow: ReturnType<Page['getByTestId']>;
test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
    home = await fs.realpath(await createFixtureHome());
    const editors = await createCommandLineEditors(home, SAMPLE_INSTALLED_RELEASES_WITH_CUSTOM);
    const { releases } = editors;
    executable = editors.executable;
    await writeJson(path.join(home, '.gd-launcher', 'installed-releases.json'), releases);
    await writeJson(path.join(home, '.gd-launcher', 'projects.json'), []);
    app = await launchFixture(home);
    page = await getMainWindow(app);
    await setAppLanguage(page, 'English');
    await page.getByTestId('btnInstalls').click();
    firstRow = page.getByTestId(`installedReleaseRow_${releases[0].version}_${releases[0].mono ? 'mono' : 'standard'}`);
    secondRow = page.getByTestId(`installedReleaseRow_${releases[1].version}_${releases[1].mono ? 'mono' : 'standard'}`);
    wrapper = commandPath(home);
});

test.afterAll(async () => {
    await closeFixture(app, home);
});

test('opens CLI-only install settings and cancels setup without changing the default', async () => {
    await holdCommandLineSetup();
    try {
        const trigger = firstRow.getByRole('button', { name: 'Settings', exact: true });
        await trigger.click();
        const drawer = page.getByTestId('installSettingsDrawer');
        await expect(drawer.getByRole('tab', { name: 'Command line', exact: true })).toHaveAttribute('aria-selected', 'true');
        await expect(drawer.getByRole('tab')).toHaveCount(1);
        await expect(drawer.getByRole('button', { name: 'Update', exact: true })).toHaveCount(0);
        const toggle = drawer.getByRole('checkbox', { name: /Default terminal editor/ });
        await expect(toggle).not.toBeChecked();
        await drawer.getByText('Default terminal editor', { exact: true }).click();
        await drawer.getByText('Use this version when you run godot in a terminal.', { exact: true }).click();
        await toggle.locator('xpath=ancestor::div[1]').click({ position: { x: 4, y: 4 } });
        await expect(page.getByRole('dialog', { name: 'Set as terminal default?', exact: true })).toHaveCount(0);
        await expect(toggle).not.toBeChecked();
        expect(await app.evaluate(() => (globalThis as typeof globalThis & { commandLineCalls: number }).commandLineCalls)).toBe(0);
        await expect(drawer.locator('code')).toHaveText('godot');
        await expect(drawer.getByText('Use this version when you run godot in a terminal.', { exact: true })).toBeVisible();
        await expect(drawer.getByText(/Current default:|No default command is selected|To use the editor settings saved for a project/)).toHaveCount(0);
        await toggle.click();
        const confirmation = page.getByRole('dialog', { name: 'Set as terminal default?', exact: true });
        await expect(confirmation.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused();
        await page.keyboard.press('Tab');
        await expect(confirmation.getByRole('button', { name: 'Set as default', exact: true })).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(confirmation).toBeHidden();
        await expect(drawer).toBeVisible();
        await expect(toggle).toBeFocused();
        await expect(toggle).not.toBeChecked();
        await toggle.click();
        await confirmation.getByRole('button', { name: 'Cancel', exact: true }).click();
        await expect(toggle).toBeFocused();
        expect(await app.evaluate(() => (globalThis as typeof globalThis & { commandLineCalls: number }).commandLineCalls)).toBe(0);
        await drawer.getByRole('button', { name: 'Close', exact: true }).last().click();
        await expect(trigger).toBeFocused();
        await expect(fs.stat(wrapper)).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
        await releaseCommandLineSetup();
    }
});

test('selects through Electron, explains preferences and forwards terminal IO, directory, arguments and status', async () => {
    await holdCommandLineSetup();
    await firstRow.getByRole('button', { name: 'Default command-line Godot', exact: true }).click();
    const confirmation = page.getByRole('dialog', { name: 'Set as terminal default?', exact: true });
    await expect(confirmation.getByText(/Run Godot .* by typing godot in your terminal/)).toBeVisible();
    await expect(confirmation.locator('code')).toHaveText('godot');
    const ok = confirmation.getByRole('button', { name: 'Set as default', exact: true });
    try {
        await ok.click();
        await expect(ok).toBeDisabled();
        await expect(ok).toHaveAttribute('aria-busy', 'true');
        await expect(ok.locator('span[aria-hidden="true"]')).toBeVisible();
        await expect(confirmation.getByRole('button', { name: 'Cancel', exact: true })).toBeDisabled();
        await ok.evaluate(button => { for (let i = 0; i < 100; i++) (button as HTMLButtonElement).click(); });
        await page.keyboard.press('Escape');
        await expect(confirmation).toBeVisible();
        expect(await app.evaluate(() => (globalThis as typeof globalThis & { commandLineCalls: number }).commandLineCalls)).toBe(1);
        if (process.env.GODOT_LAUNCHER_PREVIEW_DIR) {
            await fs.mkdir(process.env.GODOT_LAUNCHER_PREVIEW_DIR, { recursive: true });
            await page.screenshot({ path: path.join(process.env.GODOT_LAUNCHER_PREVIEW_DIR, 'command-line-godot-busy.png') });
        }
    } finally {
        await releaseCommandLineSetup();
    }
    await expect(confirmation).toBeHidden();
    await expect(page.getByText(/Restart your terminal to use the command/)).toBeVisible();
    await page.getByRole('button', { name: 'Ok', exact: true }).click();
    await expect(firstRow.getByRole('button', { name: 'Default command-line Godot', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(firstRow.getByRole('img', { name: 'Default command-line Godot', exact: true })).toBeVisible();
    const result = await runWrapper(wrapper, ['--headless', 'value with spaces', '$(echo literal)', "a'b", ''], home);
    expect(result.code).toBe(23);
    expect(result.stdout.split('\n')).toEqual([executable, home, '--headless', 'value with spaces', '$(echo literal)', "a'b", '', '']);
    expect(result.stderr).toBe('editor stderr\n');
    if (process.env.GODOT_LAUNCHER_PREVIEW_DIR) {
        await fs.mkdir(process.env.GODOT_LAUNCHER_PREVIEW_DIR, { recursive: true });
        await page.screenshot({ path: path.join(process.env.GODOT_LAUNCHER_PREVIEW_DIR, 'command-line-godot.png') });
    }
});

test('finds the selected command through the registered PATH', async () => {
    test.skip(!windows && !(await fs.stat('/bin/bash').catch(missingFile))?.isFile(), 'The POSIX PATH check requires Bash.');
    await invokeEditor(page, 'editorInstalls.setCommandLineGodot', SAMPLE_INSTALLED_RELEASES_WITH_CUSTOM[0]);
    const result = await runWrapper('godot', ['--version'], home);
    expect(result.code).toBe(23);
    expect(result.stdout.split('\n')).toEqual([executable, home, '--version', '']);
});

test('synchronises the drawer with the quick action and survives closing during a failed change', async () => {
    await secondRow.getByRole('button', { name: 'Settings', exact: true }).click();
    const drawer = page.getByTestId('installSettingsDrawer');
    const toggle = drawer.getByRole('checkbox', { name: /Default terminal editor/ });
    await expect(drawer).toContainText('Test Custom Editor');
    await expect(toggle).not.toBeChecked();
    await toggle.click();
    await expect(toggle).toBeChecked();
    await expect(secondRow.getByRole('button', { name: 'Default command-line Godot', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    await expect(secondRow.getByRole('button', { name: 'Settings', exact: true })).toBeFocused();
    await firstRow.getByRole('button', { name: 'Default command-line Godot', exact: true }).click();
    await expect(firstRow.getByRole('button', { name: 'Default command-line Godot', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await firstRow.getByRole('button', { name: 'Settings', exact: true }).click();
    await expect(toggle).toBeChecked();
    await expect(toggle).toBeEnabled();
    await expect(drawer.getByText(/is now the default godot command/)).toHaveCount(0);
    await holdCommandLineSetup('failure');
    try {
        await toggle.click();
        await expect(toggle).toBeChecked();
        await expect(toggle).toBeDisabled();
        await drawer.getByRole('button', { name: 'Close', exact: true }).last().click();
        await firstRow.getByRole('button', { name: 'Settings', exact: true }).click();
        await expect(toggle).toBeChecked();
        await expect(toggle).toBeDisabled();
        expect(await app.evaluate(() => (globalThis as typeof globalThis & { commandLineCalls: number }).commandLineCalls)).toBe(1);
    } finally {
        await releaseCommandLineSetup();
    }
    const error = page.getByRole('dialog', { name: 'Error', exact: true });
    await expect(error).toContainText('Simulated command-line setup failure');
    await error.getByRole('button', { name: 'Ok', exact: true }).click();
    await expect(drawer).toBeVisible();
    await expect(toggle).toBeChecked();
    await expect(toggle).toBeEnabled();
    await drawer.getByRole('button', { name: 'Retry', exact: true }).click();
    await expect(drawer.getByText('Simulated command-line setup failure', { exact: true })).toBeHidden();
    if (process.env.GODOT_LAUNCHER_PREVIEW_DIR) {
        await fs.mkdir(process.env.GODOT_LAUNCHER_PREVIEW_DIR, { recursive: true });
        await page.screenshot({ path: path.join(process.env.GODOT_LAUNCHER_PREVIEW_DIR, 'install-cli-settings.png') });
    }
    await drawer.getByRole('button', { name: 'Close', exact: true }).last().click();
});

test('distinguishes a pending selection read from an unchecked default and retries a failed read', async () => {
    await holdCommandLineRead();
    const drawer = page.getByTestId('installSettingsDrawer');
    try {
        await firstRow.getByRole('button', { name: 'Settings', exact: true }).click();
        await expect(drawer.getByText('Checking the default command...', { exact: true })).toBeVisible();
        await expect(firstRow.getByRole('button', { name: 'Default command-line Godot', exact: true })).toBeDisabled();
    } finally {
        await releaseCommandLineRead();
    }
    await expect(drawer.getByText('Could not check the default command.', { exact: true })).toBeVisible();
    await expect(drawer.getByRole('checkbox', { name: /Default terminal editor/ })).toHaveCount(0);
    await drawer.getByRole('button', { name: 'Retry', exact: true }).click();
    await expect(drawer.getByRole('checkbox', { name: /Default terminal editor/ })).toBeChecked();
    await expect(drawer.getByText('Could not check the default command.', { exact: true })).toBeHidden();
    await drawer.getByRole('button', { name: 'Close', exact: true }).last().click();
});

test('keeps CLI settings operable in both themes at a narrower enlarged layout', async () => {
    const originalViewport = page.viewportSize();
    await page.setViewportSize({ width: 1024, height: 760 });
    const originalFontSize = await page.evaluate(() => {
        const previous = document.documentElement.style.fontSize;
        document.documentElement.style.fontSize = '125%';
        return previous;
    });
    try {
        for (const theme of THEMES) {
            await applyTheme(page, theme);
            await page.getByTestId('btnInstalls').click();
            await firstRow.getByRole('button', { name: 'Settings', exact: true }).click();
            const drawer = page.getByTestId('installSettingsDrawer');
            const toggle = drawer.getByRole('checkbox', { name: /Default terminal editor/ });
            await expect(toggle).toBeChecked();
            await expect(toggle).toBeInViewport();
            const close = drawer.getByRole('button', { name: 'Close', exact: true }).last();
            await expect(close).toBeInViewport();
            expect(await drawer.evaluate((panel) => panel.scrollWidth <= panel.clientWidth)).toBe(true);
            await drawer.getByRole('tab', { name: 'Command line', exact: true }).focus();
            await page.keyboard.press('ArrowDown');
            await expect(drawer.getByRole('tab', { name: 'Command line', exact: true })).toBeFocused();
            if (process.env.GODOT_LAUNCHER_PREVIEW_DIR) {
                await fs.mkdir(process.env.GODOT_LAUNCHER_PREVIEW_DIR, { recursive: true });
                await page.screenshot({ path: path.join(process.env.GODOT_LAUNCHER_PREVIEW_DIR, `install-cli-settings-${theme.name}.png`) });
            }
            await close.click();
        }
    } finally {
        await page.evaluate((previous) => { document.documentElement.style.fontSize = previous; }, originalFontSize);
        if (originalViewport) await page.setViewportSize(originalViewport);
    }
});

test('retains the default on external disappearance and reports a missing target without fallback', async () => {
    await fs.rename(executable, `${executable}.away`);
    const result = await runWrapper(wrapper, ['--version'], home);
    expect(result.code).toBe(127);
    expect(result.stderr).toContain('selected Godot editor is unavailable');
    await expect(firstRow.getByRole('button', { name: 'Default command-line Godot', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await fs.rename(`${executable}.away`, executable);
});

test('shows the target button as busy during a failed switch and keeps the previous default', async () => {
    await holdCommandLineSetup('failure');
    try {
        await secondRow.getByRole('button', { name: 'Default command-line Godot', exact: true }).click();
        const pending = secondRow.getByRole('button', { name: 'Default command-line Godot', exact: true });
        await expect(pending).toBeVisible();
        await expect(pending).toHaveAttribute('aria-busy', 'true');
        await expect(firstRow.getByRole('button', { name: 'Default command-line Godot', exact: true })).toHaveAttribute('aria-pressed', 'true');
        await expect(secondRow.getByRole('button', { name: 'Default command-line Godot', exact: true })).toHaveAttribute('aria-pressed', 'false');
        await expect(firstRow.getByRole('img', { name: 'Default command-line Godot', exact: true })).toBeVisible();
        await expect(secondRow.getByRole('img', { name: 'Default command-line Godot', exact: true })).toHaveCount(0);
        await expect(secondRow.getByRole('button', { name: 'Default command-line Godot', exact: true })).toBeDisabled();
    } finally {
        await releaseCommandLineSetup();
    }
    const error = page.getByRole('dialog', { name: 'Error', exact: true });
    await expect(error).toContainText('Simulated command-line setup failure');
    await error.getByRole('button', { name: 'Ok', exact: true }).click();
    await expect(secondRow.getByRole('button', { name: 'Default command-line Godot', exact: true })).toHaveAttribute('aria-busy', 'false');
    await expect(secondRow).toHaveAttribute('aria-busy', 'false');
    await expect(firstRow.getByRole('button', { name: 'Default command-line Godot', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(secondRow.getByRole('button', { name: 'Default command-line Godot', exact: true })).toBeEnabled();
});

test('detects an overriding Bash function in the disposable profile', async () => {
    test.skip(windows, 'Requires native Bash startup files.');
    test.skip(!(await fs.stat('/bin/bash').catch(missingFile))?.isFile(), 'Bash is unavailable.');
    const shellHome = path.join(home, 'bash home');
    await fs.mkdir(shellHome);
    await fs.writeFile(path.join(shellHome, '.bashrc'), 'function godot() { echo another-editor; }\n');
    const probe = new CommandLinePathAdapter({
        platform: process.platform, home: shellHome, shell: '/bin/bash',
        env: { HOME: shellHome, PATH: path.join(shellHome, 'empty-bin') },
    });
    expect(await probe.findConflict('godot')).toBe('godot');
});

test('warns about a reported command conflict without repeating the restart reminder', async () => {
    await invokeEditor(page, 'editorInstalls.setCommandLineGodot', SAMPLE_INSTALLED_RELEASES_WITH_CUSTOM[0]);
    await page.reload();
    await page.getByTestId('btnInstalls').click();
    await expect(firstRow.getByRole('button', { name: 'Default command-line Godot', exact: true })).toHaveAttribute('aria-pressed', 'true');
    const warning = page.getByRole('dialog', { name: 'Default command-line Godot', exact: true });
    const restore = await app.evaluateHandle((_, entry) => {
        const requireModule = process.getBuiltinModule('node:module')!.createRequire(entry);
        const { CommandLinePathAdapter } = requireModule('./editor-installs/command-line-path.adapter.js');
        const adapter = CommandLinePathAdapter.prototype;
        const original = adapter.register;
        adapter.register = async () => ({ conflict: 'godot', pathChanged: false });
        return () => { adapter.register = original; };
    }, path.resolve('dist-electron/main.js'));
    try {
        await secondRow.getByRole('button', { name: 'Default command-line Godot', exact: true }).click();
        await expect(warning).toContainText('Another godot command takes precedence');
        await expect(warning).not.toContainText('Restart your terminal');
    } finally {
        await restore.evaluate(reset => reset());
        await restore.dispose();
    }
    await warning.getByRole('button', { name: 'Ok', exact: true }).click();
    await firstRow.getByRole('button', { name: 'Default command-line Godot', exact: true }).click();
    await expect(firstRow.getByRole('button', { name: 'Default command-line Godot', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('shows the restart reminder again when a switch repairs PATH setup', async () => {
    await fs.writeFile(windows ? registration(home) : path.join(home, '.profile'), '# PATH configuration removed\n');
    await secondRow.getByRole('button', { name: 'Default command-line Godot', exact: true }).click();
    const reminder = page.getByRole('dialog', { name: 'Default command-line Godot', exact: true });
    await expect(reminder).toContainText('Restart your terminal');
    await reminder.getByRole('button', { name: 'Ok', exact: true }).click();
    await firstRow.getByRole('button', { name: 'Default command-line Godot', exact: true }).click();
    await expect(firstRow.getByRole('button', { name: 'Default command-line Godot', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('switches and clears the default while keeping PATH setup for reuse', async () => {
    const originalProfile = await fs.readFile(registration(home), 'utf8');
    await holdCommandLineSetup();
    try {
        await secondRow.getByRole('button', { name: 'Default command-line Godot', exact: true }).click();
        const pending = secondRow.getByRole('button', { name: 'Default command-line Godot', exact: true });
        await expect(pending).toBeVisible();
        await expect(pending).toHaveAttribute('aria-busy', 'true');
        await expect(pending.locator('span[aria-hidden="true"]')).toBeVisible();
        await expect(firstRow.getByRole('button', { name: 'Default command-line Godot', exact: true })).toHaveAttribute('aria-pressed', 'true');
        if (process.env.GODOT_LAUNCHER_PREVIEW_DIR) {
            await fs.mkdir(process.env.GODOT_LAUNCHER_PREVIEW_DIR, { recursive: true });
            await page.screenshot({ path: path.join(process.env.GODOT_LAUNCHER_PREVIEW_DIR, 'command-line-godot-switch-busy.png') });
        }
    } finally {
        await releaseCommandLineSetup();
    }
    await expect(secondRow.getByRole('button', { name: 'Default command-line Godot', exact: true })).toHaveAttribute('aria-busy', 'false');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(secondRow.getByRole('button', { name: 'Default command-line Godot', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(firstRow.getByRole('button', { name: 'Default command-line Godot', exact: true })).toHaveAttribute('aria-pressed', 'false');
    await expect(secondRow.getByRole('img', { name: 'Default command-line Godot', exact: true })).toBeVisible();
    await expect(firstRow.getByRole('img', { name: 'Default command-line Godot', exact: true })).toHaveCount(0);
    await holdCommandLineSetup();
    try {
        await secondRow.getByRole('button', { name: 'Default command-line Godot', exact: true }).click();
        await expect(secondRow.getByRole('button', { name: 'Default command-line Godot', exact: true })).toHaveAttribute('aria-busy', 'true');
        await expect(secondRow.getByRole('button', { name: 'Default command-line Godot', exact: true })).toHaveAttribute('aria-pressed', 'true');
    } finally {
        await releaseCommandLineSetup();
    }
    await page.getByRole('button', { name: 'Ok', exact: true }).click();
    await expect(secondRow.getByRole('button', { name: 'Default command-line Godot', exact: true })).toHaveAttribute('aria-pressed', 'false');
    await expect(fs.stat(wrapper)).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(secondRow.getByRole('img', { name: 'Default command-line Godot', exact: true })).toHaveCount(0);
    expect(await fs.readFile(registration(home), 'utf8')).toBe(originalProfile);
    expect((await fs.stat(path.dirname(wrapper))).isDirectory()).toBe(true);
});

test('warns on single and bulk removal and clears only the wrapper on confirmed removal', async () => {
    await secondRow.getByRole('button', { name: 'Default command-line Godot', exact: true }).click();
    await page.getByRole('dialog', { name: 'Set as terminal default?', exact: true }).getByRole('button', { name: 'Set as default', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await secondRow.getByRole('button', { name: /Remove|Delete/ }).click();
    const warning = 'This editor is your default command-line Godot. Removing it will also remove the godot command created by Godot Launcher.';
    await expect(page.getByText(warning, { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.getByRole('button', { name: 'Enable multi-select' }).click();
    await secondRow.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Actions', exact: true }).click();
    await page.getByRole('button', { name: 'Remove selected (1)', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Remove 1 editor?', exact: true });
    await expect(dialog.getByText('The default godot command will be removed. No replacement will be selected.', { exact: true })).toBeVisible();
    await expect(dialog.getByRole('list', { name: 'Affected items', exact: true }).locator('code')).toHaveText('godot');
    await dialog.getByRole('button', { name: 'Remove selected (1)', exact: true }).click();
    await expect(dialog).not.toBeVisible();
    await expect(fs.stat(wrapper)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await fs.readFile(registration(home), 'utf8')).toContain(path.dirname(wrapper));
});

test('respects ZDOTDIR from .zshenv and detects login-profile conflicts', async () => {
    test.skip(windows, 'Zsh registration requires a POSIX host.');
    test.skip(!(await fs.stat('/bin/zsh').catch(missingFile))?.isFile(), 'Zsh is unavailable on this host.');
    const shellHome = path.join(home, 'zsh home');
    const config = path.join(shellHome, 'custom-zsh');
    await fs.mkdir(config, { recursive: true });
    await fs.writeFile(path.join(shellHome, '.zshenv'), 'export ZDOTDIR="$HOME/custom-zsh"\n');
    const env = { HOME: shellHome, PATH: path.join(shellHome,'empty-bin') };
    const adapter = new CommandLinePathAdapter({ platform: os.platform(), home: shellHome, env, shell: '/bin/zsh' });
    await fs.mkdir(adapter.binDirectory, { recursive: true });
    await fs.writeFile(adapter.wrapperPath, createGodotWrapper(executable, os.platform()), { mode: 0o755 });
    expect(await adapter.register()).toEqual({ conflict: null, pathChanged: true });
    expect(await fs.readFile(path.join(config, '.zshrc'), 'utf8')).toContain(adapter.binDirectory);
    await expect(fs.stat(path.join(shellHome, '.zshrc'))).rejects.toMatchObject({ code: 'ENOENT' });
    const resolved = await new Promise<string>((resolve, reject) => execFile('/bin/zsh', ['-ic', 'command -v godot'], { cwd: shellHome, env, timeout: 10000 }, (error, stdout) => error ? reject(error) : resolve(stdout.trim())));
    expect(resolved).toBe(adapter.wrapperPath);
    const existing = path.join(shellHome, 'existing-bin');
    await fs.mkdir(existing);
    await fs.writeFile(path.join(existing, 'godot'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    await fs.writeFile(path.join(config, '.zprofile'), 'export PATH="$HOME/existing-bin:$PATH"\n');
    expect(await adapter.register()).toEqual({ conflict: path.join(existing, 'godot'), pathChanged: false });
});

test('runs the selected editor with Godot Launcher closed', async () => {
    await page.getByRole('button', { name: 'Disable multi-select' }).click();
    await firstRow.getByRole('button', { name: 'Default command-line Godot', exact: true }).click();
    await page.getByRole('dialog', { name: 'Set as terminal default?', exact: true }).getByRole('button', { name: 'Set as default', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await app.close();

    const result = await runWrapper(wrapper, ['--version'], home);
    expect(result.code).toBe(23);
    expect(result.stdout.split('\n')).toEqual([executable, home, '--version', '']);
});

/** Holds an authoritative selection read until the fixture releases its failure. */
async function holdCommandLineRead() {
    await app.evaluate(({ ipcMain }) => {
        const channel = 'editorInstalls.getCommandLineGodot';
        const ipc = ipcMain as typeof ipcMain & { _invokeHandlers: Map<string, (...args: unknown[]) => unknown> };
        const handler = ipc._invokeHandlers.get(channel)!;
        const gate = globalThis as typeof globalThis & { releaseCommandLineRead: () => void; restoreCommandLineRead: () => void };
        const pending = new Promise<void>(resolve => { gate.releaseCommandLineRead = resolve; });
        gate.restoreCommandLineRead = () => { ipcMain.removeHandler(channel); ipcMain.handle(channel, handler); };
        ipcMain.removeHandler(channel);
        ipcMain.handle(channel, async () => { await pending; throw new Error('Simulated command-line read failure'); });
    });
}

/** Restores the read handler and releases the failing fixture request. */
async function releaseCommandLineRead() {
    await app.evaluate(() => {
        const gate = globalThis as typeof globalThis & { releaseCommandLineRead: () => void; restoreCommandLineRead: () => void };
        gate.restoreCommandLineRead();
        gate.releaseCommandLineRead();
    });
}

/**
 * Holds the real preload request so busy UI can be inspected without timing guesses.
 * @param outcome - Whether to forward the operation or simulate a failure.
 */
async function holdCommandLineSetup(outcome: 'success' | 'failure' = 'success') {
    await app.evaluate(({ ipcMain }, result) => {
        const channel = 'editorInstalls.setCommandLineGodot';
        const ipc = ipcMain as typeof ipcMain & { _invokeHandlers: Map<string, (...args: unknown[]) => unknown> };
        const handler = ipc._invokeHandlers.get(channel)!;
        const gate = globalThis as typeof globalThis & { commandLineCalls: number; releaseCommandLineSetup: () => void; restoreCommandLineSetup: () => void };
        gate.commandLineCalls = 0;
        const pending = new Promise<void>(resolve => { gate.releaseCommandLineSetup = resolve; });
        gate.restoreCommandLineSetup = () => { ipcMain.removeHandler(channel); ipcMain.handle(channel, handler); };
        ipcMain.removeHandler(channel);
        ipcMain.handle(channel, async (...args) => {
            gate.commandLineCalls++;
            await pending;
            if (result === 'failure') throw new Error('Simulated command-line setup failure');
            return handler(...args);
        });
    }, outcome);
}

/** Releases the held request and restores the production handler. */
async function releaseCommandLineSetup() {
    await app.evaluate(() => {
        const gate = globalThis as typeof globalThis & { releaseCommandLineSetup: () => void; restoreCommandLineSetup: () => void };
        gate.releaseCommandLineSetup();
        gate.restoreCommandLineSetup();
    });
}
