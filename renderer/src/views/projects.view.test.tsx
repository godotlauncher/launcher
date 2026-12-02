import type { InstalledRelease, ProjectDetails } from '@shared/contracts';
import type React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectsView } from './projects.view.tsx';

const projectState = vi.hoisted(() => ({
    projects: [] as ProjectDetails[],
    loading: false,
}));
const releaseState = vi.hoisted(() => ({
    installedReleases: [] as InstalledRelease[],
    downloadingReleases: [] as Array<{ version: string; mono: boolean }>,
    loading: false,
    initialized: true,
}));
const navigate = vi.hoisted(() => vi.fn());
const tagFilterState = vi.hoisted(() => ({
    ids: [] as string[],
    loadFailed: false,
}));

vi.mock('react-router', async (importOriginal) => ({
    ...(await importOriginal<typeof import('react-router')>()),
    useNavigate: () => navigate,
    useLocation: () => ({ state: null }),
}));

vi.mock('../hooks/project-tags.hook', () => ({
    useProjectTags: () => ({
        snapshot: null,
        loadFailed: tagFilterState.loadFailed,
        reload: vi.fn(),
    }),
}));

vi.mock('../hooks/alerts.hook', () => ({
    useAlerts: () => ({
        addAlert: vi.fn(),
        addCustomConfirm: vi.fn(),
    }),
}));

vi.mock('../hooks/notifications.hook', () => ({
    useNotifications: () => ({
        showNotification: vi.fn(),
        dismissNotification: vi.fn(),
        replaceNotification: vi.fn(),
    }),
}));

vi.mock('../hooks/app-navigation.hook', () => ({
    useAppNavigation: () => ({
        setCurrentView: vi.fn(),
        openExternalLink: vi.fn(),
    }),
}));

vi.mock('../hooks/preferences.hook', () => ({
    usePreferences: () => ({
        preferences: {
            projects_location: '/Users/test/GodotProjects',
            projects_tag_filter: tagFilterState.ids,
            confirm_project_remove: true,
        },
        updatePreferences: vi.fn(),
    }),
}));

vi.mock('../hooks/release.hook', () => ({
    useRelease: () => ({
        installedReleases: releaseState.installedReleases,
        availableReleases: [],
        availablePrereleases: [],
        downloadingReleases: releaseState.downloadingReleases,
        installRelease: vi.fn(),
        isInstalledRelease: vi.fn(() => false),
        loading: releaseState.loading,
        initialized: releaseState.initialized,
        checkAllReleasesValid: vi.fn(),
    }),
}));

vi.mock('../hooks/projects.hook', () => ({
    useProjects: () => ({
        projects: projectState.projects,
        projectGitHubUrls: new Map(),
        codeEditorSettings: [],
        setProjectEditor: vi.fn(),
        setProjectWindowed: vi.fn(),
        setProjectPinned: vi.fn(),
        reorderPinnedProjects: vi.fn(),
        setProjectCodeEditor: vi.fn(),
        resetProjectCodeEditorConfig: vi.fn(),
        initializeProjectGit: vi.fn(),
        exportProjectEditorSettings: vi.fn(),
        importProjectEditorSettings: vi.fn(),
        addProject: vi.fn(),
        queueProjectEditorRepairs: vi.fn(),
        launchProject: vi.fn(),
        openProjectFolder: vi.fn(),
        openProjectEditorFolder: vi.fn(),
        renameProject: vi.fn(),
        getProjectGodotName: vi.fn(),
        removeProject: vi.fn(),
        refreshProjects: vi.fn(),
        loading: projectState.loading,
    }),
}));

vi.mock('./projects/hooks/project-actions.hook', () => ({
    useProjectActions: () => ({
        projectActionsMenu: null,
        setProjectActionsMenu: vi.fn(),
        onProjectMoreOptions: vi.fn(),
        runProjectAction: vi.fn(),
        showRecoveredCodeEditorConfigWarning: vi.fn(),
        handleToggleProjectPinned: vi.fn(),
        handleImportEditorSettings: vi.fn(),
        handleRemoveProject: vi.fn(),
        showProjectActionError: vi.fn(),
    }),
}));

vi.mock('./projects/hooks/add-project-workflow.hook', () => ({
    useAddProjectWorkflow: () => ({
        handleAddProjectResult: vi.fn(),
        onAddProject: vi.fn(),
        projectEditorInstallTargets: [],
    }),
}));

vi.mock('./projects/hooks/project-drop-import.hook', () => ({
    useProjectDropImport: () => ({
        isDraggingOver: false,
        loadingProgress: undefined,
        handleDragEnter: vi.fn(),
        handleDragOver: vi.fn(),
        handleDragLeave: vi.fn(),
        handleDrop: vi.fn(),
    }),
}));

vi.mock('./projects/components/project-actions-menu.component', () => ({
    ProjectActionsMenu: () => null,
}));
vi.mock('./projects/components/project-folders-menu.component', () => ({
    ProjectFoldersMenu: () => null,
}));
vi.mock('./sub-views/create-project-drawer.subview', () => ({
    CreateProjectDrawer: () => null,
}));
vi.mock('./sub-views/project-settings-drawer.subview', () => ({
    ProjectSettingsDrawer: () => null,
}));

vi.mock('react-i18next', () => {
    const dictionary: Record<string, string> = {
        'projects:title': 'Projects',
        'projects:search.placeholder': 'Search',
        'projects:buttons.add': 'Add',
        'projects:buttons.newProject': 'New Project',
        'projects:emptyState.welcome.heading': 'Add or create a project',
        'projects:emptyState.welcome.description':
            'Bring your existing work into Launcher, or start something new.',
        'projects:emptyState.welcome.newProject.action': 'Create project',
        'projects:addProject.manager.title': 'From Godot Project Manager',
        'projects:emptyState.welcome.tiles.scanTitle': 'Scan a folder',
        'projects:emptyState.welcome.tiles.fileTitle': 'Choose a project file',
        'projects:emptyState.welcome.existingProject.fromPublicGit':
            'From public Git URL',
        'projects:emptyState.welcome.existingProject.fromGitHub': 'From GitHub',
        'common:buttons.copyPath': 'Copy path',
        'common:success': 'Copied',
    };

    return {
        useTranslation: (namespaces?: string[]) => ({
            t: (key: string, opts?: { ns?: string }) => {
                const namespace =
                    opts?.ns ??
                    (Array.isArray(namespaces) ? namespaces[0] : namespaces);
                return dictionary[`${namespace}:${key}`] ?? key;
            },
            i18n: { resolvedLanguage: 'en', language: 'en' },
        }),
        Trans: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    };
});

describe('ProjectsView', () => {
    beforeEach(() => {
        navigate.mockClear();
        tagFilterState.ids = [];
        tagFilterState.loadFailed = false;
        projectState.projects = [];
        projectState.loading = false;
        releaseState.installedReleases = [];
        releaseState.downloadingReleases = [];
        releaseState.loading = false;
        releaseState.initialized = true;
    });

    it('keeps saved-filter recovery visible even without projects', () => {
        tagFilterState.ids = ['saved-tag'];
        tagFilterState.loadFailed = true;
        const html = renderToStaticMarkup(<ProjectsView />);
        expect(html).toContain('role="alert"');
        expect(html).toContain('tags.loadFailed');
        expect(html).toContain('tags.retry');
        expect(html).toContain('data-testid="btnProjectAdd"');
        expect(html).not.toContain('Add or create a project');
    });

    it('shows the editor-independent welcome experience when projects are empty', () => {
        const html = renderToStaticMarkup(<ProjectsView />);

        expect(html).toContain('Add or create a project');
        expect(html).toContain('From Godot Project Manager');
        expect(html).toContain('Scan a folder');
        expect(html).toContain('Create project');
        expect(html).toContain('Choose a project file');
        expect(html).toContain('From GitHub');
        expect(html).toContain('From public Git URL');
        expect(html).not.toContain('/Users/test/GodotProjects');
        expect(html).not.toContain('placeholder="Search"');
        expect(html).not.toContain('data-testid="projectsTitle"');
        expect(html).not.toContain('data-testid="btnProjectAdd"');
        expect(html).not.toContain('>New Project<');
        expect(html).not.toContain('No projects found');
    });

    it('keeps the Projects header outside the empty welcome state', () => {
        projectState.loading = true;

        const html = renderToStaticMarkup(<ProjectsView />);

        expect(html).toContain('>Projects<');
        expect(html).toContain('/Users/test/GodotProjects');
    });

    it('keeps welcome choices available without a header with an editor', () => {
        releaseState.installedReleases = [{} as InstalledRelease];

        const html = renderToStaticMarkup(<ProjectsView />);

        expect(html).toContain('Add or create a project');
        expect(html).toContain('Create project');
        expect(html).not.toContain('placeholder="Search"');
        expect(html).not.toContain('data-testid="projectsTitle"');
        expect(html).not.toContain('data-testid="btnProjectAdd"');
        expect(html).not.toContain('>New Project<');
    });

    it('keeps the welcome experience available with an invalid editor', () => {
        releaseState.installedReleases = [{ valid: false } as InstalledRelease];

        const html = renderToStaticMarkup(<ProjectsView />);

        expect(html).toContain('Add or create a project');
        expect(html).toContain('Create project');
    });

    it('keeps the welcome experience available while an editor downloads', () => {
        releaseState.downloadingReleases = [
            { version: '4.7-stable', mono: false },
        ];

        const html = renderToStaticMarkup(<ProjectsView />);

        expect(html).toContain('Add or create a project');
        expect(html).toContain('Create project');
        expect(html).not.toContain('placeholder="Search"');
        expect(html).not.toContain('data-testid="projectsTitle"');
        expect(html).not.toContain('>New Project<');
    });
});
