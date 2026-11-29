import type { ProjectDetails, ProjectLaunchArgument } from '@shared/contracts';
import { getGodotLaunchOptionName } from '#launch/godot-launch-options.catalogue';
import {
    normaliseProjectLaunchArguments,
    normaliseSkippedLaunchArguments,
} from '#launch/project-launch-arguments.util';

/** Keeps applicable defaults in order, followed by the enabled project rows.
 * @param defaults - Saved global arguments.
 * @param launch - Saved project arguments and skipped defaults.
 */
export function resolveProjectLaunchArguments(
    defaults: unknown,
    launch: ProjectDetails['launch'],
): ProjectLaunchArgument[] {
    const projectArguments = normaliseProjectLaunchArguments(
        launch?.arguments,
    ).filter(({ enabled }) => enabled);
    const { skippedDefaultArguments = [] } = launch ?? {};
    const excluded = new Set(
        normaliseSkippedLaunchArguments(skippedDefaultArguments),
    );
    for (const { option } of projectArguments) {
        excluded.add(getGodotLaunchOptionName(option));
    }
    return [
        ...normaliseProjectLaunchArguments(defaults).filter(
            ({ option, enabled }) =>
                enabled && !excluded.has(getGodotLaunchOptionName(option)),
        ),
        ...projectArguments,
    ];
}
