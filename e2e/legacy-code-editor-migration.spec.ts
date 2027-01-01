import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { closeFixture, launchFixture, expect, test } from './support/electron.fixture';
import { createFixtureHome } from './support/e2e-fixture-runtime';
import { getMainWindow } from './splashscreen/getMainWindow';

test('upgrades a legacy VS Code selection without retaining its flag', async () => {
    const fixtureHome = await createFixtureHome();
    let launched: Awaited<ReturnType<typeof launchFixture>> | undefined;
    try {
        const projectsPath = path.join(
            fixtureHome,
            '.gd-launcher',
            'projects.json',
        );
        const [sample] = JSON.parse(await fs.readFile(projectsPath, 'utf-8'));
        const { codeEditorId: _codeEditorId, ...legacyProject } = sample;
        await fs.writeFile(
            projectsPath,
            JSON.stringify([{ ...legacyProject, withVSCode: true }]),
        );
        const bootstrapPath = path.join(fixtureHome, 'bootstrap.cjs');
        await fs.writeFile(
            bootstrapPath,
            `
            require(${JSON.stringify(path.resolve('e2e/support/overrideHome.cjs'))});
            const os = require('node:os');
            if (os.homedir() !== ${JSON.stringify(fixtureHome)}) {
                throw new Error('Fixture home isolation failed');
            }
            const { app } = require('electron');
            app.setAppPath(${JSON.stringify(process.cwd())});
            app.setPath('userData', ${JSON.stringify(path.join(fixtureHome, 'electron-user-data'))});
            import(${JSON.stringify(pathToFileURL(path.resolve('dist-electron/main.js')).href)});
        `,
        );
        const app = await launchFixture(fixtureHome, { args: [bootstrapPath] });
        launched = app;
        const page = await getMainWindow(app);
        await page.getByTestId('btnProjects').click();
        await page.getByTestId('btnProjectSettings').first().click();
        await page
            .getByRole('tab', { name: 'Code Editor', exact: true })
            .click();
        await expect(page.getByTestId('selectProjectCodeEditor')).toContainText(
            'Visual Studio Code',
        );
        const [stored] = JSON.parse(await fs.readFile(projectsPath, 'utf-8'));
        expect(stored.codeEditorId).toBe('vscode');
        expect(stored).not.toHaveProperty('withVSCode');
        expect(stored.path).toBe(legacyProject.path);
    } finally {
        await closeFixture(launched, fixtureHome);
    }
});
