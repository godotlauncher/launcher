import type { ProjectDetails } from '@shared/contracts';
import { afterEach, expect, it, vi } from 'vitest';
import { createNotificationsStore } from '../../../components/notifications/notification.store';
import { useNotifications } from '../../../hooks/notifications.hook';
import { useProjectNewStatus } from './project-new-status.hook';

const hooks = vi.hoisted(() => ({
    useRef: vi.fn(),
    useState: vi.fn(),
    useEffect: (effect: () => void) => effect(),
}));
vi.mock('react', () => hooks);
vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('../../../hooks/notifications.hook', () => ({
    useNotifications: vi.fn(),
}));

afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetAllMocks();
});

/** Runs the hook with synchronous commits so its async handlers can finish.
 * @param hook - Project status hook under test.
 * @param options - Latest projects and mocked persistence operations.
 */
function renderHook(
    hook: typeof useProjectNewStatus,
    options: Parameters<typeof useProjectNewStatus>[0],
) {
    const refs: { current: unknown }[] = [];
    /** Keeps refs across the updates requested by the hook.
     * @param request - Latest render request.
     */
    function render(request = 0) {
        let index = 0;
        hooks.useRef.mockImplementation((current) => {
            if (index === refs.length) refs.push({ current });
            return refs[index++];
        });
        hooks.useState.mockReturnValue([request, render]);
        return hook(options);
    }
    return render();
}

it.each([
    ['clear', 'newStatus.cleared'],
    ['failed clear', 'newStatus.clearFailed'],
    ['undo', 'newStatus.restored'],
])(
    'keeps newer feedback after the %s handler finishes',
    async (operation, title) => {
        vi.stubGlobal('document', { querySelectorAll: () => [] });
        vi.stubGlobal('requestAnimationFrame', vi.fn());
        const store = createNotificationsStore();
        const publish = vi.spyOn(
            store,
            operation === 'undo'
                ? 'replaceNotification'
                : 'showNotificationIfUnchanged',
        );
        vi.mocked(useNotifications).mockReturnValue(store);
        const project = { path: 'example', is_new: true } as ProjectDetails;
        const cleared = { ...project, is_new: false };
        const options = {
            projects: [project],
            clearProjectNewStatus: async () => {
                if (operation === 'failed clear')
                    throw new Error('write failed');
                options.projects = [cleared];
                return { project: cleared, undoToken: 'undo' };
            },
            undoClearProjectNewStatus: async () => {
                options.projects = [project];
                return project;
            },
        };

        const clear = renderHook(useProjectNewStatus, options).clearNewStatus(
            project,
        );
        let pending: Promise<void> | void = clear;
        if (operation === 'undo') {
            await clear;
            const undo = store.getSnapshot()?.actions?.[0];
            if (!undo) throw new Error('Clear New did not offer Undo');
            pending = undo.onClick();
        }
        const latest = store.showNotification({ title: 'Group order saved' });
        await pending;
        expect(publish).toHaveBeenCalledExactlyOnceWith(
            expect.any(Number),
            expect.objectContaining({ title }),
        );
        expect(store.getSnapshot()?.id).toBe(latest);
    },
);
