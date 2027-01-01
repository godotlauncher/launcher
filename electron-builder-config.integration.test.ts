import { basename } from 'node:path';
import type { BeforePackContext } from 'app-builder-lib';
import { createUpdateInfoTasks } from 'app-builder-lib/out/publish/updateInfoBuilder.js';
import { type ArtifactCreated, Platform } from 'electron-builder';
import { describe, expect, it, vi } from 'vitest';
import config from './electron-builder-config';

vi.mock('dotenv', () => ({ config: vi.fn() }));
vi.mock('dotenv-expand', () => ({ expand: vi.fn() }));

describe('update feed compatibility', () => {
    it.each(['latest', 'beta'])(
        'requires macOS Ventura only in the %s Mac feed',
        async (channel) => {
            const [task] = await updateTasks(Platform.MAC, channel);
            expect(basename(task.file)).toBe(`${channel}-mac.yml`);
            expect(task.info.minimumSystemVersion).toBe('22.0.0');
        },
    );

    it.each([Platform.WINDOWS, Platform.LINUX])(
        'leaves the Darwin requirement out of the %s feed',
        async (platform) => {
            const [task] = await updateTasks(platform, 'latest');
            expect(task.info.minimumSystemVersion).toBeUndefined();
        },
    );
});

/** Generate feed metadata without building or uploading an installer.
 * @param platform Packaging target.
 * @param channel Release channel.
 */
async function updateTasks(platform: Platform, channel: string) {
    const packager = {
        platform,
        config,
        platformSpecificBuildOptions: {
            ...config[
                platform.buildConfigurationKey as 'mac' | 'win' | 'linux'
            ],
        },
        appInfo: { version: channel === 'beta' ? '1.2.0-beta.1' : '1.2.0' },
        getResource: async () => null,
    } as unknown as ArtifactCreated['packager'];
    if (typeof config.beforePack === 'function') {
        await config.beforePack({
            packager,
            electronPlatformName: platform.nodeName,
        } as BeforePackContext);
    }
    const github = { provider: 'github', channel } as const;
    return createUpdateInfoTasks(
        {
            packager,
            target: { outDir: 'dist' },
            file: 'installer.zip',
            updateInfo: { sha512: 'fixture' },
            arch: null,
        } as ArtifactCreated,
        [github],
    );
}
