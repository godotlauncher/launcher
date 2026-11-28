import type { TFunction } from 'i18next';
import { useId, useState } from 'react';
import { getGodotLaunchOption } from '../../../../../../main/src/projects/godot-launch-options.catalogue';
import { projectLaunchValueError } from '../../../../../../main/src/projects/project-launch-arguments.util';
import type { ProjectLaunchArgumentRow } from '../hooks/project-settings-form.hook';

type ProjectLaunchArgumentValueProps = {
    t: TFunction;
    row: ProjectLaunchArgumentRow;
    position: number;
    disabled: boolean;
    onChange: (value: string) => void;
};

/**
 * Renders a typed value field or a picker for options with fixed values.
 * @param props - The current option, its value and the draft update.
 */
export function ProjectLaunchArgumentValue({
    t,
    row,
    position,
    disabled,
    onChange,
}: ProjectLaunchArgumentValueProps) {
    const id = useId();
    const [touched, setTouched] = useState(false);
    const known = getGodotLaunchOption(row.option.trim());
    const error = projectLaunchValueError(row);
    const visibleError = error && (touched || error !== 'valueRequired');
    const key = 'editProject.launch.arguments';
    const required =
        row.enabled && known !== undefined && known.value !== 'none';
    const field = {
        id,
        disabled,
        value: row.value,
        'aria-label': t(`${key}.value`, { position }),
        'aria-required': required,
        'aria-invalid': Boolean(visibleError),
        'aria-describedby': visibleError ? `${id}-error` : undefined,
        onBlur: () => setTouched(true),
    };

    return (
        <>
            <div className="col-start-3 row-span-2 row-start-1 grid min-w-0 grid-rows-subgrid self-stretch">
                <label htmlFor={id} className="block text-sm font-medium">
                    {t(key + (known ? '.valueLabel' : '.optionalValue'))}
                </label>
                {known?.value === 'choice' ? (
                    <select
                        {...field}
                        className="select select-sm w-full min-w-0 font-mono text-base"
                        onChange={(event) =>
                            onChange(event.currentTarget.value)
                        }
                    >
                        <option value="">{t(`${key}.chooseValue`)}</option>
                        {row.value && !known.choices.includes(row.value) && (
                            <option value={row.value} disabled>
                                {row.value}
                            </option>
                        )}
                        {known.choices.map((choice) => (
                            <option key={choice} value={choice}>
                                {choice}
                            </option>
                        ))}
                    </select>
                ) : (
                    <input
                        {...field}
                        type="text"
                        inputMode={
                            known?.value === 'index' ? 'numeric' : undefined
                        }
                        autoComplete="off"
                        spellCheck={false}
                        className="input input-sm w-full min-w-0 font-mono text-base"
                        onChange={(event) =>
                            onChange(event.currentTarget.value)
                        }
                    />
                )}
            </div>
            {visibleError && (
                <p
                    id={`${id}-error`}
                    className="col-start-2 col-end-5 text-sm text-error-content dark:text-error"
                >
                    {t(`${key}.${error}`)}
                </p>
            )}
        </>
    );
}
