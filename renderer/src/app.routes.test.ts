import { describe, expect, it } from 'vitest';
import {
    appRoutePaths,
    getViewFromPathname,
    isSettingsTab,
    settingsTabGroups,
} from './app.routes';

describe('settings routes', () => {
    it('registers the grouped Settings pages without changing their routes', () => {
        expect(settingsTabGroups.map(({ tabs }) => tabs)).toEqual([
            [
                'projects',
                'editorLaunch',
                'editorEnvironment',
                'installs',
                'exportTemplates',
            ],
            ['codeEditors', 'tools', 'connections', 'commandLine'],
            ['appearance', 'behavior', 'updates'],
        ]);
        expect(isSettingsTab('connections')).toBe(true);
        expect(isSettingsTab('editorLaunch')).toBe(true);
        expect(isSettingsTab('editorEnvironment')).toBe(true);
        expect(appRoutePaths.settingsTab('editorEnvironment')).toBe(
            '/settings/editorEnvironment',
        );
        expect(isSettingsTab('commandLine')).toBe(true);
        expect(appRoutePaths.settingsTab('commandLine')).toBe(
            '/settings/commandLine',
        );
    });

    it('resolves Extensions separately from Connections settings', () => {
        expect(getViewFromPathname(appRoutePaths.extensions)).toBe(
            'extensions',
        );
        expect(
            getViewFromPathname(appRoutePaths.settingsTab('connections')),
        ).toBe('settings');
    });
});
