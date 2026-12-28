import { createInstance, type ResourceLanguage } from 'i18next';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import {
    renderSettingsError,
    SettingsGuidance,
} from './settings-link.component';

const resources = import.meta.glob<ResourceLanguage>(
    '../../../../locales/*/{projects,settings,createProject}.json',
    { eager: true, import: 'default' },
);
const locales = Object.keys(resources)
    .filter((file) => file.endsWith('/projects.json'))
    .map((file) => file.split('/').slice(-2)[0]);

describe('settings actions in project guidance', () => {
    it.each(locales)(
        'renders actions and plain tooltip paths in %s',
        async (locale) => {
            const i18n = createInstance();
            const prefix = `../../../../locales/${locale}/`;
            await i18n.init({
                lng: locale,
                resources: {
                    [locale]: {
                        projects: resources[`${prefix}projects.json`],
                        settings: resources[`${prefix}settings.json`],
                        createProject: resources[`${prefix}createProject.json`],
                    },
                },
            });
            const t = i18n.t.bind(i18n);
            const render = (content: React.ReactNode) =>
                renderToStaticMarkup(
                    <I18nextProvider i18n={i18n}>
                        <MemoryRouter>{content}</MemoryRouter>
                    </I18nextProvider>,
                );
            const tip = t('projects:addProject.sources.gitUnavailable');
            expect(tip).toContain(' > ');
            expect(renderSettingsError(tip, t)).toBe(tip);
            const gitKey = 'addProject.remote.errors.gitUnavailable';
            const menu = render(
                <SettingsGuidance i18nKey={gitKey} menuLabel />,
            );
            expect(menu).toContain('<span');
            expect(menu).not.toContain('<button');
            for (const key of [
                gitKey,
                'editProject.sourceControl.identityUnavailableHelp',
            ] as const) {
                const html = render(<SettingsGuidance i18nKey={key} />);
                expect(html).toContain('<button');
                expect(html).not.toContain(' &gt; ');
            }
            const projectOnly = t(
                'projects:editProject.launch.arguments.invalid',
            );
            expect(renderSettingsError(projectOnly, t)).toBe(projectOnly);
            const wrapped = `Error invoking remote method 'projects.launchProject': Error: ${projectOnly}`;
            const formatted = render(
                renderSettingsError(wrapped, t, { projectPath: '/project' }),
            );
            expect(formatted).toMatch(/^<span>.*<button /);
            expect(formatted).not.toContain('projects.launchProject');
            const unrelated =
                "Error invoking remote method 'projects.launchProject': Error: File not found";
            expect(renderSettingsError(unrelated, t)).toBe(unrelated);
            for (const key of [
                'createProject:errors.gitLfsUnavailable',
                'projects:terminal.errors.disabled',
                'projects:terminal.errors.unavailable',
                'projects:editProject.launch.arguments.invalid',
                'projects:editProject.launch.environment.invalid',
            ]) {
                const text = t(key);
                const html = render(
                    renderSettingsError(text, t, { projectPath: '/project' }),
                );
                const count = key.endsWith('environment.invalid') ? 2 : 1;
                expect(html.match(/<button /g) ?? [], key).toHaveLength(count);
                expect(html, key).not.toContain(' &gt; ');
            }
        },
    );
});
