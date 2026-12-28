import type { ReactNode } from 'react';
import { Trans } from 'react-i18next';
import { useNavigate } from 'react-router';
import { appRoutePaths } from '../../app.routes';
import type { Translate } from '../../i18n/translation.types';

type SettingsTarget =
    | 'tools'
    | 'terminal'
    | 'editorEnvironment'
    | 'environment'
    | 'launchArguments';
type SettingsLinkOptions = {
    projectPath?: string;
    onNavigate?: (navigate: () => void) => void;
};

/** Opens the selected destination through the parent surface's close guard.
 * @param props - Settings path, target and surrounding navigation context.
 */
function SettingsLink({
    target,
    children,
    projectPath,
    onNavigate,
}: SettingsLinkOptions & {
    target: SettingsTarget;
    children?: ReactNode;
}) {
    const navigate = useNavigate();
    if (
        (target === 'environment' || target === 'launchArguments') &&
        !projectPath
    )
        return children;
    const open = () => {
        if (target === 'environment' || target === 'launchArguments') {
            navigate(appRoutePaths.projects, {
                state: {
                    projectSettingsPath: projectPath,
                    projectSettingsTab: target,
                },
            });
        } else if (target === 'terminal') {
            navigate(`${appRoutePaths.settingsTab('tools')}?terminal=true`);
        } else {
            navigate(appRoutePaths.settingsTab(target));
        }
    };
    return (
        <button
            type="button"
            className="link font-semibold underline-offset-2"
            onClick={() => (onNavigate ? onNavigate(open) : open())}
        >
            {children}
        </button>
    );
}

const errorGuidance = [
    ['projects:terminal.errors.disabled', 'settingsGuidance.terminalDisabled'],
    [
        'projects:terminal.errors.unavailable',
        'settingsGuidance.terminalUnavailable',
    ],
    [
        'createProject:errors.gitLfsUnavailable',
        'settingsGuidance.gitLfsUnavailable',
    ],
    [
        'projects:editProject.launch.arguments.invalid',
        'settingsGuidance.launchArguments',
    ],
    [
        'projects:editProject.launch.environment.invalid',
        'settingsGuidance.environment',
    ],
] as const;

type GuidanceKey =
    | (typeof errorGuidance)[number][1]
    | 'addProject.remote.errors.gitUnavailable'
    | 'editProject.sourceControl.identityUnavailableHelp';

/** Renders localised actions without nesting a button inside a menu item.
 * @param props - Translation key, surrounding navigation and project context.
 */
export function SettingsGuidance({
    i18nKey,
    menuLabel,
    ...options
}: SettingsLinkOptions & {
    i18nKey: GuidanceKey;
    menuLabel?: boolean;
}) {
    return (
        <Trans
            ns="projects"
            i18nKey={i18nKey}
            components={{
                tools: menuLabel ? (
                    <span className="link font-semibold text-base-content" />
                ) : (
                    <SettingsLink target="tools" {...options} />
                ),
                terminal: <SettingsLink target="terminal" {...options} />,
                editorEnvironment: (
                    <SettingsLink target="editorEnvironment" {...options} />
                ),
                environment: <SettingsLink target="environment" {...options} />,
                launchArguments: (
                    <SettingsLink target="launchArguments" {...options} />
                ),
            }}
        />
    );
}

/**
 * The main process supplies plain localised errors, sometimes prefixed by Electron.
 * Only known errors get a corresponding interactive translation.
 * @param message - Error text from the launcher.
 * @param t - Translator for the current locale.
 * @param options - Project context and dialog close guard.
 */
export function renderSettingsError(
    message: string,
    t: Translate,
    options: SettingsLinkOptions = {},
): ReactNode {
    const detail = message.replace(
        /^Error invoking remote method '[^']+': Error: /,
        '',
    );
    for (const [plainKey, richKey] of errorGuidance) {
        if (detail !== t(plainKey)) continue;
        if (
            !options.projectPath &&
            plainKey.startsWith('projects:editProject.')
        )
            return message;
        return (
            <span>
                <SettingsGuidance i18nKey={richKey} {...options} />
            </span>
        );
    }
    return message;
}
