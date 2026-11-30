import type { ProjectLspPreference } from '@shared/contracts';
import clsx from 'clsx';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { FormField } from '../../../../components/ui/form-field.component';
import { SelectField } from '../../../../components/ui/select-field.component';

const modes = ['default', 'automatic', 'manual'] as const;
type Mode = ProjectLspPreference['mode'];

type ProjectLspSettingsProps = {
    mode: Mode;
    port: string;
    invalid: boolean;
    supportedEditor: boolean;
    disabled: boolean;
    onModeChange: (mode: Mode) => void;
    onPortChange: (port: string) => void;
};

/** Shows the per-project language server mode and a fixed port when selected.
 * @param props - Current drawer values and change handlers.
 */
export function ProjectLspSettings({
    mode,
    port,
    invalid,
    supportedEditor,
    disabled,
    onModeChange,
    onPortChange,
}: ProjectLspSettingsProps) {
    const { t } = useTranslation('projects', {
        keyPrefix: 'editProject.codeEditor.lsp',
    });
    const id = useId();
    const portId = `${id}-port`;
    const errorId = `${portId}-error`;
    const helpId = `${id}-help`;
    const showError = invalid && supportedEditor;
    const portError = port.trim() === '' ? 'portRequired' : 'invalidPort';

    return (
        <div className="mt-2 flex flex-col gap-2">
            <SelectField
                id={id}
                label={t('label')}
                ariaDescribedBy={helpId}
                value={mode}
                size="sm"
                disabled={disabled}
                options={modes.map((option) => ({
                    value: option,
                    label: t(option),
                    disabled: option !== 'default' && !supportedEditor,
                }))}
                onChange={(value) => onModeChange(value as Mode)}
            />
            <p id={helpId} className="text-base-content/75">
                {t(supportedEditor ? `${mode}Help` : 'unsupportedEditor')}
            </p>
            {mode === 'manual' && (
                <FormField id={portId} label={t('port')}>
                    <input
                        id={portId}
                        type="text"
                        inputMode="numeric"
                        placeholder="1-65535"
                        value={port}
                        disabled={disabled || !supportedEditor}
                        aria-required={supportedEditor || undefined}
                        aria-invalid={showError || undefined}
                        aria-describedby={showError ? errorId : undefined}
                        title={showError ? t(portError) : undefined}
                        className={clsx(
                            'input input-sm w-full max-w-48 font-mono text-base placeholder:text-base-content/65',
                            showError && 'input-error',
                        )}
                        onChange={(event) =>
                            onPortChange(event.currentTarget.value)
                        }
                    />
                    {showError && (
                        <p id={errorId} role="alert" className="sr-only">
                            {t(portError)}
                        </p>
                    )}
                </FormField>
            )}
        </div>
    );
}
