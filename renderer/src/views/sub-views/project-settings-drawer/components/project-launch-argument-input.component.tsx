import type { TFunction } from 'i18next';
import {
    GODOT_LAUNCH_OPTIONS,
    getGodotLaunchOption,
} from '../../../../../../main/src/projects/godot-launch-options.catalogue';
import { projectLaunchOptionError } from '../../../../../../main/src/projects/project-launch-arguments.util';
import type { ProjectLaunchArgumentRow } from '../hooks/project-settings-form.hook';
import { LaunchNameInput } from './launch-name-input.component';

type ProjectLaunchArgumentInputProps = {
    t: TFunction;
    row: ProjectLaunchArgumentRow;
    position: number;
    spanValueColumn: boolean;
    disabled: boolean;
    focus: { id: string } | undefined;
    onChange: (value: string) => void;
};

/**
 * Edits an option name and offers completions from the Godot manual.
 * @param props - The row, its accessible position and input actions.
 */
export function ProjectLaunchArgumentInput({
    t,
    row,
    position,
    spanValueColumn,
    disabled,
    focus,
    onChange,
}: ProjectLaunchArgumentInputProps) {
    const query = row.option.trimStart().toLowerCase();
    const key = 'editProject.launch.arguments';
    const matches = query.startsWith('-')
        ? [...GODOT_LAUNCH_OPTIONS]
              .filter(([flag]) => flag.startsWith(query) && flag !== query)
              .map(
                  ([flag, option]) =>
                      [
                          flag,
                          t(`${key}.options.${option.description}`),
                      ] as const,
              )
        : [];
    const error = projectLaunchOptionError(row);
    const known = getGodotLaunchOption(row.option.trim());
    return (
        <LaunchNameInput
            value={row.option}
            label={t(`${key}.optionLabel`)}
            accessibleLabel={t(`${key}.option`, { position })}
            suggestionsLabel={t(`${key}.suggestions`)}
            matches={matches}
            description={known && t(`${key}.options.${known.description}`)}
            error={error && t(`${key}.${error}`)}
            hideErrorUntilBlur={error === 'required'}
            placeholder="--verbose"
            spanValueColumn={spanValueColumn}
            disabled={disabled}
            focus={focus}
            onChange={onChange}
        />
    );
}
