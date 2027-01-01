import { promises as fs } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AtomicJsonFileAdapter } from '../json-store/atomic-json-file.adapter.js';
import { JsonStoreCoordinatorService } from '../json-store/json-store-coordinator.service.js';
import { AppIntegrationSecretsStore } from './app-integration-secrets.store.js';

vi.mock('node:fs', () => ({ promises: { chmod: vi.fn() } }));

afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
});

describe('secret file permissions', () => {
    it.each(['linux', 'darwin', 'win32'] as const)(
        'uses the expected permission operations on %s',
        async (platform) => {
            vi.spyOn(process, 'platform', 'get').mockReturnValue(platform);
            const adapter = new AtomicJsonFileAdapter();
            vi.spyOn(adapter, 'read').mockResolvedValue(undefined);
            const write = vi
                .spyOn(adapter, 'write')
                .mockResolvedValue(undefined);
            const directory = path.resolve('profile');
            const secretsFileName = 'app-integration-secrets.json';
            const store = new AppIntegrationSecretsStore(
                new JsonStoreCoordinatorService(adapter),
                {
                    directory,
                    metadataFileName: 'app-integrations.json',
                    secretsFileName,
                },
            );

            await store.set('5c98b3a5-4607-46b9-998c-24b34e82ff6f', 'YWJj');
            const file = path.join(directory, secretsFileName);
            expect(write.mock.calls[0][0]).toBe(file);
            if (platform === 'win32') {
                expect(fs.chmod).not.toHaveBeenCalled();
            } else {
                expect(fs.chmod).toHaveBeenCalledExactlyOnceWith(file, 0o600);
            }
        },
    );
});
