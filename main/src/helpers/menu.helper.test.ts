import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    buildFromTemplate: vi.fn(
        (_items: Electron.MenuItemConstructorOptions[]) => ({
            id: 'application-menu',
        }),
    ),
    setApplicationMenu: vi.fn(),
}));

vi.mock('electron', () => ({
    Menu: {
        buildFromTemplate: mocks.buildFromTemplate,
        setApplicationMenu: mocks.setApplicationMenu,
    },
}));

vi.mock('../i18n/index.js', () => ({ t: (key: string) => key }));
vi.mock('../utils/prefs.utils.js', () => ({
    getPrefsPath: vi.fn(async () => '/config/preferences.json'),
}));
vi.mock('../utils.js', () => ({ isDev: vi.fn(() => true) }));

import { createEditingMenu, createMenu } from './menu.helper.js';

describe('menu helpers', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('includes native editing commands in the development menu', () => {
        createMenu({ revealPath: vi.fn() });

        expect(mocks.buildFromTemplate).toHaveBeenCalledWith(
            expect.arrayContaining([{ role: 'editMenu' }]),
        );
    });

    it('reveals the preferences file from the development menu', async () => {
        const revealPath = vi.fn();
        createMenu({ revealPath });
        const [items] = mocks.buildFromTemplate.mock.calls[0];
        const action = items
            .flatMap((item) =>
                Array.isArray(item.submenu) ? item.submenu : [],
            )
            .find((item) => item.label === 'menus:developer.openConfigFolder');
        await action?.click?.({} as never, undefined, {} as never);
        expect(revealPath).toHaveBeenCalledWith('/config/preferences.json');
    });

    it('installs a minimal native editing menu on macOS', () => {
        vi.spyOn(process, 'platform', 'get').mockReturnValue('darwin');

        createEditingMenu();

        expect(mocks.buildFromTemplate).toHaveBeenCalledWith([
            { role: 'appMenu' },
            { role: 'editMenu' },
        ]);
        expect(mocks.setApplicationMenu).toHaveBeenCalledWith({
            id: 'application-menu',
        });
    });

    it('keeps the application menu hidden on Windows and Linux', () => {
        vi.spyOn(process, 'platform', 'get').mockReturnValue('linux');

        createEditingMenu();

        expect(mocks.buildFromTemplate).not.toHaveBeenCalled();
        expect(mocks.setApplicationMenu).toHaveBeenCalledWith(null);
    });
});
