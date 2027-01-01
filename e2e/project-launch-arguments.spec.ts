import fs from 'node:fs/promises';
import path from 'node:path';
import { closeFixture, _electron, expect, test } from './support/electron.fixture';
import { SAMPLE_PROJECTS } from './support/e2e-fixture-data';
import {
    createFixtureHome,
    setAppLanguage,
} from './support/e2e-fixture-runtime';
import { getMainWindow } from './splashscreen/getMainWindow';

test('saves Godot defaults, project arguments and per-project inheritance', async ({}, testInfo) => {
    test.setTimeout(60000);
    const fixtureHome = await createFixtureHome();
    let launched: Awaited<ReturnType<typeof _electron.launch>> | undefined;
    try {
        const projectPath = path.join(fixtureHome, 'launch-arguments');
        await fs.mkdir(projectPath);
        await fs.writeFile(path.join(projectPath, 'project.godot'), 'config_version=5\n[application]\nconfig/name="Launch Arguments"\n');
        const project = {
            ...SAMPLE_PROJECTS[0],
            name: 'Launch Arguments',
            path: projectPath,
            launch: {
                skippedDefaultArguments: 'invalid saved value',
                environment: { variables: null, skippedDefaults: [] },
            },
        };
        const projectsFile = path.join(fixtureHome, '.gd-launcher', 'projects.json');
        const prefsFile = path.join(fixtureHome, '.gd-launcher', 'prefs.json');
        await fs.writeFile(projectsFile, JSON.stringify([project]));
        const fixturePrefs = JSON.parse(await fs.readFile(prefsFile, 'utf8'));
        await fs.writeFile(prefsFile, JSON.stringify({
            ...fixturePrefs,
            language: 'it',
            editor_launch_arguments: null,
            editor_launch_environment: null,
        }));
        const env = Object.fromEntries(
            Object.entries(process.env).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
        );
        delete env.ELECTRON_RUN_AS_NODE;
        const app = await _electron.launch({
            args: ['.', '--user-data-dir=' + path.join(fixtureHome, 'electron-user-data')],
            env: { ...env, GODOT_LAUNCHER_E2E_FIXTURES: '1', GODOT_LAUNCHER_E2E_HOME_DIR: fixtureHome },
        });
        launched = app;
        const page = await getMainWindow(app);
        await setAppLanguage(page, 'English');
        await page.setViewportSize({ width: 1024, height: 600 });
        await page.emulateMedia({ colorScheme: 'light' });
        await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
        await page.getByTestId('btnSettings').click();
        const argumentsTab = page.getByRole('tab', { name: 'Launch Arguments', exact: true });
        const environmentTab = page.getByRole('tab', { name: 'Environment Variables', exact: true });
        await argumentsTab.click();
        const settings = page.getByRole('tabpanel');
        const save = settings.getByRole('button', { name: 'Save', exact: true });
        await expect(settings.getByRole('heading', { name: 'Launch Arguments', exact: true })).toBeVisible();
        await expect(settings.getByText(/In Project Settings > Launch Arguments, you can override or disable them/)).toBeVisible();
        await expect(save).toBeDisabled();
        await settings.getByRole('button', { name: 'Remove argument 1' }).click();
        await expect(save).toBeEnabled();
        await save.click();
        await expect.poll(async () =>
            JSON.parse(await fs.readFile(prefsFile, 'utf8')).editor_launch_arguments,
        ).toEqual([]);
        await settings.getByRole('button', { name: 'Add argument' }).click();
        await expect(save).toBeDisabled();
        await settings.getByRole('combobox', { name: 'Option 1', exact: true }).fill('--quiet');
        await settings.getByRole('button', { name: 'Add argument' }).click();
        await settings.getByRole('combobox', { name: 'Option 2', exact: true }).fill('--language');
        await settings.getByRole('textbox', { name: 'Value for option 2' }).fill('en');
        await page.screenshot({ animations: 'disabled', path: testInfo.outputPath('editor-launch-defaults.png') });
        await save.click();
        await expect(save).toBeDisabled();
        await expect.poll(async () =>
            JSON.parse(await fs.readFile(prefsFile, 'utf8')),
        ).toMatchObject({
            language: 'en',
            editor_launch_arguments: [
                { option: '--quiet', value: '', enabled: true },
                { option: '--language', value: 'en', enabled: true },
            ],
        });
        const languageValue = settings.getByRole('textbox', { name: 'Value for option 2' });
        await languageValue.fill('fr');
        await expect(save).toBeEnabled();
        await languageValue.fill('en');
        await expect(save).toBeDisabled();
        await expect(settings.getByRole('button', { name: 'Add variable' })).toBeHidden();
        await environmentTab.click();
        await expect(settings.getByRole('heading', { name: 'Environment Variables', exact: true })).toBeVisible();
        await expect(settings.getByRole('button', { name: 'Add argument' })).toBeHidden();
        await expect(save).toBeDisabled();
        await settings.getByRole('button', { name: 'Remove variable 1' }).click();
        await expect(save).toBeEnabled();
        await save.click();
        await expect.poll(async () =>
            JSON.parse(await fs.readFile(prefsFile, 'utf8')).editor_launch_environment,
        ).toEqual([]);
        const addVariable = settings.getByRole('button', { name: 'Add variable' });
        await addVariable.click();
        await expect(save).toBeDisabled();
        const variableNames = settings.getByRole('combobox', { name: 'Name', exact: true });
        await expect(variableNames.first()).toBeFocused();
        await variableNames.first().fill('EDITOR_DEMO');
        await settings.getByRole('textbox', { name: 'Value', exact: true }).first().fill('default = $value');
        await argumentsTab.click();
        await environmentTab.click();
        await expect(variableNames.first()).toHaveValue('EDITOR_DEMO');
        await addVariable.click();
        await variableNames.last().fill('EDITOR_SKIP');
        await addVariable.click();
        await variableNames.last().fill('dotnet_root_x');
        await expect(settings.getByRole('option', { name: /DOTNET_ROOT_X64/ })).toBeVisible();
        await page.screenshot({ animations: 'disabled', path: testInfo.outputPath('environment-autocomplete-light.png') });
        await variableNames.last().press('ArrowDown');
        await variableNames.last().press('Enter');
        await expect(variableNames.last()).toHaveValue('DOTNET_ROOT_X64');
        await settings.getByRole('switch', { name: 'Enable variable 3' }).uncheck();
        await save.click();
        await expect(save).toBeDisabled();
        await expect.poll(async () =>
            JSON.parse(await fs.readFile(prefsFile, 'utf8')),
        ).toMatchObject({
            editor_launch_arguments: [{ option: '--quiet' }, { option: '--language' }],
            editor_launch_environment: [
                { name: 'EDITOR_DEMO', value: 'default = $value' },
                { name: 'EDITOR_SKIP', value: '' },
                { name: 'DOTNET_ROOT_X64', value: '', enabled: false },
            ],
        });
        const defaultValue = settings.getByRole('textbox', { name: 'Value', exact: true }).first();
        await defaultValue.fill('edited');
        await expect(save).toBeEnabled();
        await defaultValue.fill('default = $value');
        await expect(save).toBeDisabled();
        await page.getByTestId('btnProjects').click();
        await page.getByTestId('btnProjectSettings').click();
        const drawer = page.getByRole('dialog', { name: 'Launch Arguments Settings' });
        await drawer.getByTestId('tabProjectSettings_launch').click();
        const projectArguments = drawer.getByTestId('tabProjectSettings_launchArguments');
        const projectEnvironment = drawer.getByTestId('tabProjectSettings_environment');
        await expect(drawer.getByRole('checkbox', { name: 'Windowed editor' })).toBeVisible();
        await expect(drawer.getByRole('button', { name: 'Add argument' })).toBeHidden();
        await expect(drawer.getByRole('button', { name: 'Add variable' })).toBeHidden();
        const update = drawer.getByRole('button', { name: 'Update', exact: true });
        await projectEnvironment.click();
        await expect(update).toBeDisabled();
        await drawer.getByRole('button', { name: 'Remove variable 1' }).click();
        await expect(update).toBeEnabled();
        await update.click();
        await expect(drawer).toBeHidden();
        await expect.poll(async () => {
            const [saved] = JSON.parse(await fs.readFile(projectsFile, 'utf8'));
            return saved.launch;
        }).toMatchObject({
            skippedDefaultArguments: [],
            environment: { variables: [], skippedDefaults: [] },
        });
        await page.getByTestId('btnProjectSettings').click();
        await projectArguments.click();
        const quiet = drawer.getByRole('switch', { name: 'Use default --quiet for this project' });
        await expect(quiet).toBeChecked();
        await expect(update).toBeDisabled();
        await quiet.uncheck();
        const add = drawer.getByRole('button', { name: 'Add argument' });
        await add.click();
        const first = drawer.getByRole('combobox', { name: 'Option 1', exact: true });
        await expect(first).toBeFocused();
        const row = first.locator('xpath=ancestor::li[1]');
        const closedHeight = await row.evaluate((element) => (element as HTMLLIElement).offsetHeight);
        await first.fill('--ren');
        const renderingMethod = drawer.getByRole('option', { name: /--rendering-method/ });
        await expect(renderingMethod).toBeVisible();
        expect(await row.evaluate((element) => (element as HTMLLIElement).offsetHeight)).toBe(closedHeight);
        await first.press('Escape');
        await expect(renderingMethod).toBeHidden();
        await first.click();
        await expect(renderingMethod).toBeVisible();
        await page.screenshot({ animations: 'disabled', path: testInfo.outputPath('autocomplete-light.png') });
        await first.press('ArrowDown');
        await first.press('ArrowDown');
        await first.press('Enter');
        await expect(first).toHaveValue('--rendering-method');
        await expect(update).toBeDisabled();
        await drawer.getByRole('combobox', { name: 'Value for option 1', exact: true }).selectOption('gl_compatibility');
        await expect(drawer.getByRole('button', { name: 'Godot command-line reference' })).toBeVisible();
        await add.click();
        const custom = drawer.getByRole('combobox', { name: 'Option 2', exact: true });
        const customValue = drawer.getByRole('textbox', { name: 'Value for option 2' });
        await custom.fill('--path=/wrong-project');
        await expect(update).toBeDisabled();
        await expect(drawer.getByText('Godot Launcher manages this option. Remove it to continue.')).toBeVisible();
        await expect(custom).toHaveAccessibleDescription('Godot Launcher manages this option. Remove it to continue.');
        await page.screenshot({ animations: 'disabled', path: testInfo.outputPath('argument-row-error.png') });
        await custom.fill('--fullscreen');
        await expect(drawer.getByText('This option cannot be used for a project editor launch.')).toBeVisible();
        await custom.fill('--position');
        await customValue.fill('-100,200');
        await expect(update).toBeEnabled();
        await custom.fill('--custom-editor-flag');
        await customValue.fill('--path');
        await expect(update).toBeDisabled();
        await customValue.fill('value with spaces');
        await custom.fill('--verbose');
        await expect(customValue).toHaveValue('value with spaces');
        await expect(update).toBeDisabled();
        await custom.fill('--custom-editor-flag');
        await drawer.getByLabel('Enable argument 2').uncheck();
        await page.emulateMedia({ colorScheme: 'dark' });
        await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
        await page.screenshot({ animations: 'disabled', path: testInfo.outputPath('arguments-dark.png') });
        await add.click();
        await drawer.getByRole('combobox', { name: 'Option 3', exact: true }).fill('--verbose');
        await expect(drawer.getByLabel('Value for option 3')).toHaveCount(0);
        await drawer.getByRole('button', { name: 'Move argument 3 up' }).click();
        await expect(drawer.getByRole('combobox', { name: 'Option 2', exact: true })).toBeFocused();
        await add.click();
        await drawer.getByRole('button', { name: 'Remove argument 4' }).click();
        await expect(drawer.getByRole('combobox', { name: 'Option 3', exact: true })).toBeFocused();
        await drawer.getByTestId('tabProjectSettings_project').click();
        await projectArguments.click();
        await expect(quiet).not.toBeChecked();
        await expect(drawer.getByRole('textbox', { name: 'Value for option 3' })).toHaveValue('value with spaces');
        await expect(drawer.getByLabel('Enable argument 3')).not.toBeChecked();
        await drawer.getByRole('button', { name: 'Override --language' }).press('Enter');
        await expect(drawer.getByRole('combobox', { name: 'Option 4', exact: true })).toBeFocused();
        await drawer.getByRole('textbox', { name: 'Value for option 4' }).fill('mt');
        await expect(drawer.getByText('Overridden by this project')).toBeVisible();
        await projectEnvironment.click();
        await expect(drawer.getByRole('button', { name: 'Add argument' })).toBeHidden();
        await expect(projectArguments.getByRole('img', { name: 'Unsaved changes' })).toBeVisible();
        await drawer.getByRole('button', { name: 'Override EDITOR_DEMO' }).click();
        await expect(drawer.getByRole('textbox', { name: 'Value', exact: true })).toBeFocused();
        await drawer.getByRole('textbox', { name: 'Value', exact: true }).fill(' café = & % ! $ ');
        await drawer.getByRole('switch', { name: 'Enable variable 1' }).uncheck();
        await expect(drawer.getByRole('switch', { name: 'Use default EDITOR_DEMO for this project' })).toBeChecked();
        await drawer.getByRole('switch', { name: 'Enable variable 1' }).check();
        await expect(drawer.getByRole('switch', { name: 'Use default EDITOR_DEMO for this project' })).not.toBeChecked();
        await drawer.getByRole('switch', { name: 'Use default EDITOR_SKIP for this project' }).uncheck();
        await expect(drawer.getByText('DOTNET_ROOT_X64')).toHaveCount(0);
        await page.screenshot({ animations: 'disabled', path: testInfo.outputPath('environment-drawer-dark.png') });
        await projectArguments.click();
        await expect(drawer.getByRole('textbox', { name: 'Value for option 4' })).toHaveValue('mt');
        await expect(projectEnvironment.getByRole('img', { name: 'Unsaved changes' })).toBeVisible();
        await projectEnvironment.click();
        await expect(drawer.getByRole('textbox', { name: 'Value', exact: true })).toHaveValue(' café = & % ! $ ');
        await update.click();
        await expect(drawer).not.toBeVisible();
        await expect.poll(async () => {
            const [saved] = JSON.parse(await fs.readFile(projectsFile, 'utf8'));
            return saved.launch;
        }).toEqual({
            arguments: [
                { option: '--rendering-method', value: 'gl_compatibility', enabled: true },
                { option: '--verbose', value: '', enabled: true },
                { option: '--custom-editor-flag', value: 'value with spaces', enabled: false },
                { option: '--language', value: 'mt', enabled: true },
            ],
            skippedDefaultArguments: ['--quiet'],
            environment: {
                variables: [{ name: 'EDITOR_DEMO', value: ' café = & % ! $ ' }],
                skippedDefaults: ['EDITOR_SKIP'],
            },
        });
        await page.getByTestId('btnProjectSettings').click();
        await projectEnvironment.click();
        await expect(drawer.getByText('Overridden by this project')).toBeVisible();
        await expect(drawer.getByRole('textbox', { name: 'Value', exact: true })).toHaveValue(' café = & % ! $ ');
        await expect(drawer.getByRole('switch', { name: 'Use default EDITOR_SKIP for this project' })).not.toBeChecked();
        await projectArguments.click();
        await expect(quiet).not.toBeChecked();
        await expect(drawer.getByText('Overridden by this project')).toBeVisible();
        await quiet.check();
        await drawer.getByRole('button', { name: 'Remove argument 4' }).click();
        await expect(drawer.getByRole('switch', { name: 'Use default --language for this project' })).toBeChecked();
        await update.click();
        await expect(drawer).not.toBeVisible();
        await expect.poll(async () => {
            const [saved] = JSON.parse(await fs.readFile(projectsFile, 'utf8'));
            return saved.launch;
        }).toMatchObject({
            skippedDefaultArguments: [],
            arguments: [
                { option: '--rendering-method' },
                { option: '--verbose' },
                { option: '--custom-editor-flag' },
            ],
        });
        await page.getByTestId('btnProjectSettings').click();
        await projectArguments.click();
        await quiet.uncheck();
        await drawer.getByRole('switch', { name: 'Use default --language for this project' }).uncheck();
        await update.click();
        await expect(drawer).toBeHidden();
        await page.getByTestId('btnProjectSettings').click();
        await projectArguments.click();
        await quiet.check();
        await quiet.uncheck();
        await expect(update).toBeDisabled();
    } finally {
        await closeFixture(launched, fixtureHome);
    }
});
