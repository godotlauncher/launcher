import type { SettingsTab } from '../../app.routes';
import type { Translate } from '../../i18n/translation.types';

type Setting = {
    tab: SettingsTab;
    id: string;
    label: string;
    relatedLabel?: string;
    platforms?: readonly string[];
};

const settings: readonly Setting[] = [
    {
        tab: 'projects',
        id: 'projectLocationPath',
        label: 'behavior.projectsLocation.title',
    },
    {
        tab: 'projects',
        id: 'settings-project-tags',
        label: 'projects:tags.label',
    },
    {
        tab: 'editorLaunch',
        id: 'settings-default-godot-arguments',
        label: 'projects:editProject.launch.arguments.defaultsTitle',
        relatedLabel: 'tabs.editorLaunch',
    },
    {
        tab: 'editorEnvironment',
        id: 'settings-editor-launch-environment',
        label: 'editorEnvironment.defaultsTitle',
    },
    {
        tab: 'installs',
        id: 'editorInstallLocationPath',
        label: 'behavior.editorsLocation.title',
    },
    {
        tab: 'installs',
        id: 'settings-release-cache',
        label: 'behavior.clearReleaseCache.title',
    },
    {
        tab: 'exportTemplates',
        id: 'settings-template-storage-official',
        label: 'exportTemplates:storage.official',
        relatedLabel: 'exportTemplates:storage.title',
    },
    {
        tab: 'exportTemplates',
        id: 'settings-template-storage-imported',
        label: 'exportTemplates:storage.imported',
    },
    {
        tab: 'codeEditors',
        id: 'settings-code-editors',
        label: 'tabs.codeEditors',
    },
    {
        tab: 'tools',
        id: 'settings-tools',
        label: 'tabs.tools',
    },
    {
        tab: 'tools',
        id: 'settings-tool-terminal',
        label: 'tools.terminal.drawer.title',
    },
    {
        tab: 'tools',
        id: 'settings-tool-git',
        label: 'tools.git.title',
    },
    {
        tab: 'connections',
        id: 'settings-connections',
        label: 'connections.title',
    },
    {
        tab: 'connections',
        id: 'settings-credential-storage',
        label: 'connections.credentialStorage.title',
        platforms: ['linux'],
    },
    {
        tab: 'commandLine',
        id: 'settings-editor-aliases',
        label: 'installs:aliases.automatic.title',
        relatedLabel: 'tabs.commandLine',
    },
    {
        tab: 'appearance',
        id: 'settings-theme',
        label: 'appearance.theme.title',
    },
    {
        tab: 'appearance',
        id: 'settings-language',
        label: 'general.language.label',
    },
    {
        tab: 'behavior',
        id: 'settings-confirm-project-removal',
        label: 'behavior.projects.confirmRemove',
    },
    {
        tab: 'behavior',
        id: 'settings-auto-open-code-editor',
        label: 'behavior.projects.autoOpenCodeEditor',
    },
    {
        tab: 'behavior',
        id: 'settings-window-close',
        label: 'behavior.windowClose.title',
        relatedLabel: 'behavior.windowClose.closeToTray',
    },
    {
        tab: 'behavior',
        id: 'settings-project-launch-action',
        label: 'behavior.projectLaunch.title',
        relatedLabel: 'behavior.projectLaunch.minimize',
    },
    {
        tab: 'behavior',
        id: 'settings-startup',
        label: 'behavior.autoStart.title',
        relatedLabel: 'behavior.autoStart.startOnBoot',
        platforms: ['darwin', 'win32'],
    },
    {
        tab: 'behavior',
        id: 'settings-editor-symlinks',
        label: 'windowsSymlinks.title',
        platforms: ['win32'],
    },
    {
        tab: 'updates',
        id: 'settings-automatic-updates',
        label: 'updates.autoCheck',
    },
    {
        tab: 'updates',
        id: 'settings-beta-updates',
        label: 'updates.betaChannel',
    },
    {
        tab: 'updates',
        id: 'settings-check-for-updates',
        label: 'updates.checkNow',
    },
];

export type SettingsSearchResult = Pick<Setting, 'tab' | 'id'> & {
    label: string;
    page: string;
};

/** Normalises casing and Latin accents without changing marks in other scripts.
 * @param text - Search query or searchable copy.
 * @param language - Active UI language.
 */
function normalise(text: string, language?: string): string {
    return text
        .toLocaleLowerCase(language)
        .normalize('NFD')
        .replace(/(\p{Script=Latin})\p{M}+/gu, '$1')
        .normalize('NFC')
        .trim()
        .replace(/\s+/g, ' ');
}

/** Finds settings using labels first, then related words and keywords.
 * @param query - Search input.
 * @param t - Translates the labels and page names.
 * @param platform - Current operating system.
 * @param language - Active UI language.
 */
export function searchSettings(
    query: string,
    t: Translate,
    platform: string,
    language?: string,
): SettingsSearchResult[] {
    const search = normalise(query, language);
    if (!search) return [];
    const words = search.split(' ');

    return settings
        .flatMap((setting) => {
            const { tab, id, platforms, relatedLabel } = setting;
            if (platforms && !platforms.includes(platform)) return [];
            const label = t(setting.label);
            const page = t(`tabs.${tab}`);
            const keywords = t(`settings:search.keywords.${id}`, {
                defaultValue: '',
            });
            const name = normalise(label, language);
            const searchable = normalise(
                `${label} ${page} ${relatedLabel ? t(relatedLabel) : ''} ${keywords}`,
                language,
            );
            if (!words.every((word) => searchable.includes(word))) return [];
            const rank =
                name === search
                    ? 0
                    : name.startsWith(search)
                      ? 1
                      : words.every((word) => name.includes(word))
                        ? 2
                        : 3;
            return [{ tab, id, label, page, rank }];
        })
        .sort((first, second) => first.rank - second.rank)
        .map(({ rank: _rank, ...setting }) => setting);
}
