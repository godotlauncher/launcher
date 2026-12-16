import type { ElectronAppService } from '@mariodebono/di-electron';
import { Menu } from 'electron';
import { t } from '../i18n/index.js';
import { getPrefsPath } from '../utils/prefs.utils.js';
import { isDev } from '../utils.js';

/** Installs the development menu with labels in the current language.
 * @param electronApp - Native file reveal operation.
 */
export function createMenu(
    electronApp: Pick<ElectronAppService, 'revealPath'>,
) {
    const menu = Menu.buildFromTemplate([
        {
            label:
                process.platform === 'darwin'
                    ? undefined
                    : t('menus:app.label'),
            type: 'submenu',
            submenu: [
                {
                    label: t('menus:app.about'),
                    role: 'about',
                },
                {
                    type: 'separator',
                },
                {
                    label: t('menus:app.close'),
                    role: 'close',
                },
                {
                    type: 'separator',
                },
                {
                    label: t('menus:app.quit'),
                    role: 'quit',
                },
            ],
        },
        {
            role: 'editMenu',
        },
        {
            label: t('menus:developer.label'),
            submenu: [
                {
                    label: t('menus:developer.reload'),
                    role: 'reload',
                },
                {
                    label: t('menus:developer.toggleDevTools'),
                    role: 'toggleDevTools',
                    visible: isDev(),
                },
                {
                    type: 'separator',
                },
                {
                    label: t('menus:developer.openConfigFolder'),
                    click: async () => {
                        const prefsPath = await getPrefsPath();
                        electronApp.revealPath(prefsPath);
                    },
                },
            ],
        },
    ]);
    Menu.setApplicationMenu(menu);
}

/** Installs native editing commands without exposing an application menu elsewhere. */
export function createEditingMenu(): void {
    const menu =
        process.platform === 'darwin'
            ? Menu.buildFromTemplate([
                  { role: 'appMenu' },
                  { role: 'editMenu' },
              ])
            : null;
    Menu.setApplicationMenu(menu);
}
