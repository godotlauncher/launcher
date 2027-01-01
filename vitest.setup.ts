import { vi } from 'vitest';

// Scenario-specific mocks may replace this default. Restoring globals must never
// restore a live fetch implementation in a unit test.
globalThis.fetch = vi.fn<typeof fetch>(async () => {
    throw new Error(
        'Unexpected network request: mock fetch in this unit test.',
    );
});

const loggerMock = {
    debug: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    log: vi.fn(),
    warn: vi.fn(),
    initialize: vi.fn(),
    transports: {
        file: { level: 'info' },
        console: { level: 'info' },
    },
};

vi.mock('electron-log', () => ({ default: loggerMock }));
vi.mock('electron', () => ({ app: { isPackaged: false } }));
vi.mock('electron-log/main.js', () => ({
    default: loggerMock,
}));

vi.mock('electron-log/main', () => ({
    default: loggerMock,
}));
vi.mock('@mariodebono/di-electron/renderer', () => {
    type LegacyElectronApi = Record<string, (...args: unknown[]) => unknown>;
    type Listener = (...args: unknown[]) => void;

    const subscriptions = new WeakMap<Listener, () => void>();
    const subscriptionMethods = {
        'app-updates': 'subscribeAppUpdates',
        'projects-updated': 'subscribeProjects',
        'releases-updated': 'subscribeReleases',
        'release-install-progress': 'subscribeReleaseInstallProgress',
    } as const;

    /** Reads the renderer bridge installed by the current test. */
    function getLegacyElectronApi(): LegacyElectronApi {
        const electron = (
            globalThis as unknown as {
                window?: { electron?: LegacyElectronApi };
            }
        ).window?.electron;

        if (!electron) {
            throw new Error('Renderer bridge test double is not configured');
        }

        return electron;
    }

    /** Routes bridge methods to the fixture.
     * @param prefix - Optional namespace of the requested bridge.
     */
    function createBridgeNamespace(prefix?: string) {
        return new Proxy(
            {},
            {
                get: (_target, property) => {
                    return (...args: unknown[]) => {
                        const methodName = prefix
                            ? `${prefix}.${String(property)}`
                            : String(property);
                        const method = getLegacyElectronApi()[methodName];
                        if (typeof method !== 'function') {
                            throw new Error(
                                `Renderer bridge method ${methodName} is not mocked`,
                            );
                        }
                        return method(...args);
                    };
                },
            },
        );
    }

    return {
        createRendererBridge: () => ({
            app: createBridgeNamespace(),
            codeEditorIntegration: createBridgeNamespace(
                'codeEditorIntegration',
            ),
            editorCatalog: createBridgeNamespace('editorCatalog'),
            editorInstalls: createBridgeNamespace('editorInstalls'),
            git: createBridgeNamespace('git'),
            gitLfs: createBridgeNamespace('gitLfs'),
            projects: createBridgeNamespace('projects'),
            toolIntegration: createBridgeNamespace('toolIntegration'),
        }),
        createRendererEvents: () => ({
            on: (
                channel: keyof typeof subscriptionMethods,
                listener: Listener,
            ) => {
                const subscribe =
                    getLegacyElectronApi()[subscriptionMethods[channel]];
                const unsubscribe = subscribe((...args: unknown[]) => {
                    listener(...args);
                });
                if (typeof unsubscribe === 'function') {
                    subscriptions.set(listener, unsubscribe as () => void);
                }
            },
            off: (_channel: string, listener: Listener) => {
                subscriptions.get(listener)?.();
                subscriptions.delete(listener);
            },
        }),
        getPathForFile: (file: File) => {
            const method = getLegacyElectronApi().getPathForFile;
            return method(file);
        },
    };
});
