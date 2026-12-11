import {
    Code,
    Download,
    Folder,
    FolderArchive,
    Palette,
    Play,
    Plug,
    RefreshCw,
    SlidersHorizontal,
    SquareCode,
    Terminal,
    Wrench,
} from 'lucide-react';
import type React from 'react';
import { type SettingsTab, settingsTabGroups } from '../../../app.routes';
import { VerticalTabMenu } from '../../../components/ui/vertical-tab-menu.component';
import type { Translate } from '../../../i18n/translation.types';

const settingsTabTestIds: Record<SettingsTab, string> = {
    projects: 'tabProjects',
    installs: 'tabInstalls',
    editorLaunch: 'tabEditorLaunch',
    editorEnvironment: 'tabEditorEnvironment',
    commandLine: 'tabCommandLine',
    exportTemplates: 'tabExportTemplates',
    appearance: 'tabAppearance',
    behavior: 'tabBehavior',
    codeEditors: 'tabCodeEditors',
    tools: 'tabTools',
    connections: 'tabConnections',
    updates: 'tabUpdates',
};

const settingsTabIcons = {
    projects: Folder,
    installs: Download,
    editorLaunch: Play,
    editorEnvironment: SquareCode,
    commandLine: Terminal,
    exportTemplates: FolderArchive,
    appearance: Palette,
    behavior: SlidersHorizontal,
    codeEditors: Code,
    tools: Wrench,
    connections: Plug,
    updates: RefreshCw,
};

type SettingsTabsProps = {
    activeTab: SettingsTab;
    t: Translate<never>;
    onActiveTabChange: (tab: SettingsTab) => void;
};

/**
 * Renders the vertical settings menu with keyboard navigation.
 * @param props - Active section, translated labels and navigation callback.
 */
export const SettingsTabs: React.FC<SettingsTabsProps> = ({
    activeTab,
    t,
    onActiveTabChange,
}) => (
    <VerticalTabMenu
        ariaLabel={t('title')}
        activeTab={activeTab}
        onActiveTabChange={onActiveTabChange}
        groups={settingsTabGroups.map(({ id, tabs }) => ({
            id,
            label: t(`groups.${id}`),
            items: tabs.map((tab) => ({
                value: tab,
                label: t(`tabs.${tab}`),
                icon: settingsTabIcons[tab],
                id: `settings-tab-${tab}`,
                panelId: 'settings-panel',
                testId: settingsTabTestIds[tab],
            })),
        }))}
    />
);
