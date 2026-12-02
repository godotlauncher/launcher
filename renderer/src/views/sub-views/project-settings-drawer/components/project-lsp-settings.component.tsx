import type { ProjectDetails, ProjectLspPreference } from '@shared/contracts';
import clsx from 'clsx';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import {
    type ProjectPortIssue,
    projectPortRoles as roles,
} from '#launch/project-lsp-port.util';
import { SelectField } from '../../../../components/ui/select-field.component';

const modes = ['default', 'automatic', 'manual'] as const;
type Role = (typeof roles)[number];
type Mode = ProjectLspPreference['mode'];

type ProjectLspSettingsProps = {
    mode: Mode;
    ports: Record<Role, string>;
    touched: Partial<Record<Role, boolean>>;
    issues: Partial<Record<Role, ProjectPortIssue>>;
    supportedEditor: boolean;
    unsupportedReason?: string;
    assignment?: ProjectDetails['codeEditorLspAssignment'];
    disabled: boolean;
    onModeChange: (mode: Mode) => void;
    onPortsChange: (ports: Record<Role, string>) => void;
    onTouchedChange: (touched: Partial<Record<Role, boolean>>) => void;
};

/** Shows the same three project port rows in every mode.
 * @param props - Drawer values and change handlers.
 */
export function ProjectLspSettings({
    mode,
    ports,
    touched,
    issues,
    supportedEditor,
    unsupportedReason,
    assignment,
    disabled,
    onModeChange,
    onPortsChange,
    onTouchedChange,
}: ProjectLspSettingsProps) {
    const { t } = useTranslation('projects', {
        keyPrefix: 'editProject.codeEditor.lsp',
    });
    const id = useId();
    const helpId = `${id}-help`;
    const rangeId = `${id}-range`;
    const custom = mode === 'manual';
    const automatic = mode === 'automatic';
    const unassignedKey = supportedEditor ? 'pendingAssignment' : 'notAssigned';
    const assigned =
        automatic && assignment?.mode === 'automatic' ? assignment : undefined;
    const labels = {
        lsp: t('port'),
        debugAdapter: t('debugAdapter'),
        remoteDebugger: t('remoteDebugger'),
    };
    const descriptions = {
        lsp: t('lspDescription'),
        debugAdapter: t('debugAdapterDescription'),
        remoteDebugger: t('remoteDebuggerDescription'),
    };

    return (
        <section aria-labelledby={`${id}-heading`} className="@container mt-2">
            <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 pb-3">
                <h3
                    id={`${id}-heading`}
                    className="font-semibold text-base-content"
                >
                    {t('label')}
                </h3>
                <SelectField
                    id={id}
                    label={t('mode')}
                    ariaDescribedBy={supportedEditor ? undefined : helpId}
                    value={mode}
                    size="sm"
                    width="auto"
                    minWidth="8rem"
                    disabled={disabled}
                    options={modes.map((option) => ({
                        value: option,
                        label: t(option),
                        disabled: option !== 'default' && !supportedEditor,
                    }))}
                    onChange={(value) => {
                        onTouchedChange({});
                        onModeChange(value as Mode);
                    }}
                />
            </div>
            {!supportedEditor && (
                <p id={helpId} className="pb-3 text-base-content/75">
                    {unsupportedReason ?? t('unsupportedEditor')}
                </p>
            )}
            <dl>
                {roles.map((role) => {
                    const fieldId = `${id}-${role}`;
                    const errorId = `${fieldId}-error`;
                    const descriptionId = `${fieldId}-description`;
                    const value = ports[role];
                    const issue = issues[role];
                    const error =
                        custom && touched[role] && supportedEditor && issue
                            ? t(value.trim() ? issue : 'portRequired')
                            : undefined;
                    const assignedPort =
                        role === 'lsp'
                            ? assigned?.port
                            : assigned?.debugPorts?.[role]?.port;

                    return (
                        <div
                            key={role}
                            className="grid items-center gap-x-4 gap-y-1 border-base-content/15 border-t py-3 @sm:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)]"
                        >
                            <dt>
                                {custom ? (
                                    <label
                                        htmlFor={fieldId}
                                        className="font-medium"
                                    >
                                        {labels[role]}
                                    </label>
                                ) : (
                                    <span className="font-medium">
                                        {labels[role]}
                                    </span>
                                )}
                                <p
                                    id={descriptionId}
                                    className="text-base-content/75"
                                >
                                    {descriptions[role]}
                                </p>
                            </dt>
                            <dd className="min-w-0">
                                {custom ? (
                                    <>
                                        <input
                                            id={fieldId}
                                            type="text"
                                            inputMode="numeric"
                                            value={value}
                                            placeholder="1-65535"
                                            disabled={
                                                disabled || !supportedEditor
                                            }
                                            required
                                            aria-invalid={
                                                Boolean(error) || undefined
                                            }
                                            aria-describedby={[
                                                descriptionId,
                                                rangeId,
                                                error && errorId,
                                            ]
                                                .filter(Boolean)
                                                .join(' ')}
                                            className={clsx(
                                                'input input-sm w-full max-w-48 font-mono text-base',
                                                error && 'input-error',
                                            )}
                                            onBlur={() =>
                                                onTouchedChange({
                                                    ...touched,
                                                    [role]: true,
                                                })
                                            }
                                            onChange={(event) => {
                                                const next =
                                                    event.currentTarget.value;
                                                if (
                                                    value.trim() &&
                                                    !next.trim()
                                                )
                                                    onTouchedChange({
                                                        ...touched,
                                                        [role]: true,
                                                    });
                                                onPortsChange({
                                                    ...ports,
                                                    [role]: next,
                                                });
                                            }}
                                        />
                                        {error && (
                                            <p
                                                id={errorId}
                                                role="alert"
                                                className="mt-1 text-base-content"
                                            >
                                                {error}
                                            </p>
                                        )}
                                    </>
                                ) : role === 'remoteDebugger' ? (
                                    <>
                                        <p>{t('godotSettings')}</p>
                                        <p className="text-base-content/75">
                                            {t('godotRemotePortPath')}
                                        </p>
                                    </>
                                ) : assignedPort !== undefined ? (
                                    <>
                                        <code>{assignedPort}</code>
                                        <p className="text-base-content/75">
                                            {t('assignedByLauncher')}
                                        </p>
                                    </>
                                ) : (
                                    <p>
                                        {t(
                                            automatic
                                                ? unassignedKey
                                                : 'existingSettings',
                                        )}
                                    </p>
                                )}
                            </dd>
                        </div>
                    );
                })}
            </dl>
            {custom && (
                <p id={rangeId} className="text-base-content/75">
                    {t('invalidPort')}
                </p>
            )}
        </section>
    );
}
