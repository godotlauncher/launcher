import type { ProjectLaunchArgument } from '@shared/contracts';
import type { TFunction } from 'i18next';
import { getGodotLaunchOptionName } from '../../../../../../main/src/projects/godot-launch-options.catalogue';
import { readProjectLaunchArguments } from '../../../../../../main/src/projects/project-launch-arguments.util';
import { Switch } from '../../../../components/ui/switch.component';

type InheritedLaunchArgumentsProps = {
    t: TFunction;
    defaults?: ProjectLaunchArgument[];
    rows: ProjectLaunchArgument[];
    skipped: string[];
    disabled: boolean;
    onOverride: (arguments_: ProjectLaunchArgument[]) => void;
    onSkippedChange: (options: string[]) => void;
};

const key = 'editProject.launch.arguments';

/** Shows global arguments and lets the project skip or override each option.
 * @param props - Global defaults, project rows and draft update callbacks.
 */
export function InheritedLaunchArguments({
    t,
    defaults,
    rows,
    skipped,
    disabled,
    onOverride,
    onSkippedChange,
}: InheritedLaunchArgumentsProps) {
    const defaultsByOption = new Map<string, ProjectLaunchArgument[]>();
    for (const argument of readProjectLaunchArguments(defaults)) {
        if (!argument.enabled || !argument.option.trim()) continue;
        const name = getGodotLaunchOptionName(argument.option);
        const group = defaultsByOption.get(name);
        if (group) group.push(argument);
        else defaultsByOption.set(name, [argument]);
    }
    if (!defaultsByOption.size) return null;

    const projectOptions = new Set(
        rows
            .filter(({ enabled }) => enabled)
            .map(({ option }) => getGodotLaunchOptionName(option)),
    );

    return (
        <section
            className="flex flex-col gap-2"
            aria-label={t(`${key}.inherited`)}
        >
            <h3 className="text-base font-semibold">{t(`${key}.inherited`)}</h3>
            <ul className="flex flex-col gap-2">
                {[...defaultsByOption].map(([name, arguments_]) => {
                    const overridden = projectOptions.has(name);
                    const enabled = !skipped.includes(name);
                    return (
                        <li
                            key={name}
                            className="flex flex-wrap items-center gap-3 rounded-box border border-base-300 p-3"
                        >
                            <div className="min-w-0 flex-1">
                                <code className="block whitespace-pre-wrap wrap-anywhere">
                                    {arguments_
                                        .map(({ option, value }) =>
                                            value
                                                ? `${option} ${value}`
                                                : option,
                                        )
                                        .join('\n')}
                                </code>
                                {overridden && (
                                    <span className="text-sm text-base-content/75">
                                        {t(`${key}.overridden`)}
                                    </span>
                                )}
                            </div>
                            {!overridden && (
                                <button
                                    type="button"
                                    className="btn btn-ghost btn-sm"
                                    disabled={disabled}
                                    aria-label={t(`${key}.overrideOption`, {
                                        option: name,
                                    })}
                                    onClick={() => onOverride(arguments_)}
                                >
                                    {t(`${key}.override`)}
                                </button>
                            )}
                            <Switch
                                role="switch"
                                aria-label={t(`${key}.useDefaultOption`, {
                                    option: name,
                                })}
                                checked={enabled && !overridden}
                                disabled={disabled || overridden}
                                onChange={({ currentTarget }) =>
                                    onSkippedChange(
                                        currentTarget.checked
                                            ? skipped.filter(
                                                  (option) => option !== name,
                                              )
                                            : [...skipped, name],
                                    )
                                }
                            />
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}
