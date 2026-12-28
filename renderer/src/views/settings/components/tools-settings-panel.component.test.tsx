import type { ToolIntegrationSummary } from '@shared/contracts';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ToolsSettingsPanel } from './tools-settings-panel.component';

const git: ToolIntegrationSummary = {
    id: 'git',
    displayName: 'Git',
    status: 'available',
    version: 'git version 2.51.0',
    executablePath: '/usr/bin/git',
};

const gitLfs: ToolIntegrationSummary = {
    id: 'git-lfs',
    displayName: 'Git LFS',
    status: 'missing',
    version: null,
    executablePath: null,
};

/**
 * Renders a Tools panel with stable test translations.
 * @param overrides - Props to vary for the state under test.
 * @returns Static panel markup.
 */
function renderPanel(
    overrides: Partial<React.ComponentProps<typeof ToolsSettingsPanel>> = {},
): string {
    return renderToStaticMarkup(
        <ToolsSettingsPanel
            active
            t={(key, options?: Record<string, unknown>) =>
                options?.version
                    ? `${String(options.tool)} ${String(options.version)}`
                    : options?.tool
                      ? `${key}: ${String(options.tool)}`
                      : key
            }
            tools={[git]}
            loading={false}
            loadError={false}
            pendingToolId={null}
            actionErrors={{}}
            onEdit={vi.fn()}
            onDownloadGit={vi.fn()}
            onRescan={vi.fn(async () => true)}
            {...overrides}
        />,
    );
}

describe('ToolsSettingsPanel', () => {
    it('shows a disabled terminal without claiming its executable is unavailable', () => {
        const html = renderPanel({
            tools: [
                {
                    id: 'terminal',
                    displayName: 'Terminal',
                    status: 'disabled',
                    executablePath: null,
                    version: null,
                },
            ],
        });
        expect(html).toContain('tools.status.disabled');
        expect(html).not.toContain('tools.status.unknownPath');
        expect(html).not.toContain('tools.status.invalid');
        expect(html).not.toContain('tools.status.missing');
    });
    it('renders a generic tool card with display-safe installation data', () => {
        const html = renderPanel({ tools: [git, gitLfs] });

        expect(html).toContain('Git');
        expect(html).toContain('Git LFS');
        expect(html).toContain('/usr/bin/git');
        expect(html).toContain('git version 2.51.0');
        expect(html).toContain('tools.status.available');
        expect(html).not.toContain('tools.git.download');
        expect(html).toContain('aria-label="tools.actions.rescanTool: Git"');
        expect(html).toContain('aria-label="tools.actions.editTool: Git"');
    });

    it.each(['outdated', 'unknown-version'] as const)(
        'shows a detected but unsupported Git installation (%s)',
        (status) => {
            const version =
                status === 'outdated'
                    ? 'git version 2.39.1.windows.1'
                    : 'git version unknown';
            const html = renderPanel({
                tools: [{ ...git, status, version, minimumVersion: '2.46.0' }],
            });
            expect(html).toContain(`tools.status.${status}`);
            expect(html).toContain('/usr/bin/git');
            expect(html).toContain(version);
            expect(html).toContain('Git 2.46.0');
            expect(html).toContain('tools.git.download');
            expect(html).not.toContain('tools.status.missing');
        },
    );

    it('renders missing, loading, error, and pending states', () => {
        expect(
            renderPanel({
                tools: [
                    {
                        ...git,
                        status: 'missing',
                        executablePath: null,
                        version: null,
                    },
                ],
            }),
        ).toContain('tools.status.unknownPath');
        expect(renderPanel({ tools: [], loading: true })).toContain(
            'tools.actions.loading',
        );
        expect(renderPanel({ loadError: true })).toContain('tools.errors.load');
        const pending = renderPanel({ pendingToolId: 'git' });
        expect(pending).toContain('role="status"');
        expect(pending.match(/disabled=""/g)?.length).toBe(2);
    });

    it('keeps existing tools visible while refreshing', () => {
        const html = renderPanel({ loading: true });

        expect(html).toContain('git version 2.51.0');
        expect(html).not.toContain('tools.actions.loading');
    });

    it('renders an isolated row action error', () => {
        expect(
            renderPanel({ actionErrors: { git: 'Unable to rescan Git.' } }),
        ).toContain('Unable to rescan Git.');
    });
});
