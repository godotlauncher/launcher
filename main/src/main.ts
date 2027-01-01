import 'reflect-metadata';
import path from 'node:path';
import type { Application } from '@mariodebono/di';
import { createElectronApplication } from '@mariodebono/di-electron';
import { app, Menu } from 'electron';
import logger from 'electron-log/main.js';
import { AppModule } from './app.module.js';
import { configuration, setCurrentAppConfig } from './config/index.js';
import { configureLinuxCredentialStorage } from './linux-credential-storage.utils.js';
import { getAppIconPath, getUIPath } from './pathResolver.js';
import {
    closeSplashscreen,
    showSplashscreen,
} from './splashscreen/splashscreen.js';

const appConfig = configuration({
    args: process.argv,
    env: process.env,
    isPackaged: app.isPackaged,
    appPath: app.getAppPath(),
});
setCurrentAppConfig(appConfig);
const credentialStorageSelection = configureLinuxCredentialStorage({
    commandLine: app.commandLine,
    platform: process.platform,
    prefsPath: appConfig.paths.prefsPath,
});

if (appConfig.isDev) {
    const devLogPath = path.join(
        appConfig.e2eFixtures ? appConfig.paths.configDir : app.getAppPath(),
        '.debug',
        'logs',
        'main.log',
    );
    logger.transports.file.resolvePathFn = () => devLogPath;
}

logger.initialize();
logger.debug('Raw process argv before CLI parsing:', process.argv);

logger.info('Starting Godot Launcher');
logger.info(`Version: ${app.getVersion()}`);
logger.info(
    `Electron: ${process.versions.electron}, Chrome: ${process.versions.chrome}, Node: ${process.versions.node}, V8: ${process.versions.v8}`,
);
logger.info(`Platform: ${process.platform}, Arch: ${process.arch}`);
logger.info(`isDev: ${appConfig.isDev}`);
logger.info(`App path: ${app.getAppPath()}`);
logger.info(`Debug flags: ${appConfig.debugMode}`);
if (credentialStorageSelection?.requestedBackend === 'gnome-libsecret') {
    logger.info(
        `Secret Service requested via --password-store=gnome-libsecret (source: ${credentialStorageSelection.selectionSource})`,
    );
}
if (process.platform === 'linux') {
    logger.info(`sandbox disabled: ${appConfig.disableSandbox}`);
}

if (appConfig.isDev && appConfig.disableDevMenu) {
    logger.info('Developer menu disabled via --no-dev-menu flag');
}

// Only matters on Linux; do it early so all child Chromium processes inherit it.
if (process.platform === 'linux' && appConfig.disableSandbox) {
    logger.warn('Starting with --no-sandbox flag');
    app.commandLine.appendSwitch('no-sandbox');
}

if (appConfig.isDev) {
    logger.transports.file.level = 'debug';
    logger.transports.console.level = 'debug';
} else {
    if (appConfig.debugMode) {
        logger.transports.file.level = 'debug';
        logger.transports.console.level = 'debug';
    } else {
        logger.transports.file.level = 'info';
        logger.transports.console.level = 'info';
    }
}

//disable menu bar
Menu.setApplicationMenu(null);

let diApp: Application | undefined;

async function bootstrap(): Promise<void> {
    const applicationPromise = createElectronApplication(AppModule, {
        appName: appConfig.appName,
        desktopName: 'org.godotlauncher.launcher.desktop',
        instanceMode: appConfig.e2eFixtures ? 'multi' : 'single',
        hideOnClose: true,
        logger: ['error', 'warn'],
        loggerOptions: {
            loggerInstance: logger,
        },
        mainWindowOptions: {
            url: appConfig.isDev ? 'http://localhost:5123' : getUIPath(),
            startMode: 'hidden',
            width: 1024,
            height: 600,
            minWidth: 1024,
            minHeight: 600,
            icon: getAppIconPath(),
            webPreferences: {
                contextIsolation: true,
                nodeIntegration: false,
            },
        },
    });

    if (!appConfig.startHidden && !appConfig.e2eFixtures) {
        showSplashscreen();
    }

    try {
        const result = await applicationPromise;

        if (result.status === 'redirected') {
            closeSplashscreen();
            return;
        }

        diApp = result.application;
        app.on('will-quit', () => {
            closeSplashscreen();
            void diApp?.destroyAsync().catch((error) => {
                logger.error('Failed to destroy application', error);
            });
        });
    } catch (error) {
        closeSplashscreen();
        throw error;
    }
}

void bootstrap().catch((error) => {
    logger.error('Failed to bootstrap application', error);
    app.quit();
});
