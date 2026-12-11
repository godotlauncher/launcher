import type { ProjectLaunchArgument } from '@shared/contracts';
import { useState } from 'react';
import type { Translate } from '../../../../i18n/translation.types';
import {
    createLaunchArgumentRows,
    type ProjectLaunchArgumentRow,
} from '../hooks/project-settings-form.hook';
import { InheritedLaunchArguments } from './inherited-launch-arguments.component';
import { ProjectLaunchArguments } from './project-launch-arguments.component';

type ProjectSettingsLaunchArgumentsSectionProps = {
    t: Translate;
    rows: ProjectLaunchArgumentRow[];
    defaults?: ProjectLaunchArgument[];
    skippedDefaults: string[];
    onSkippedDefaultsChange: (options: string[]) => void;
    changed: boolean;
    disabled: boolean;
    onChange: (rows: ProjectLaunchArgumentRow[]) => void;
};

/** Edits project arguments and inherited defaults.
 * @param props - Staged argument rows and inheritance controls.
 */
export function ProjectSettingsLaunchArgumentsSection({
    t,
    rows,
    defaults,
    skippedDefaults,
    onSkippedDefaultsChange,
    changed,
    disabled,
    onChange,
}: ProjectSettingsLaunchArgumentsSectionProps) {
    const [requestedFocus, setRequestedFocus] = useState<{ id: string }>();

    /** Copies inherited options to the project and focuses the first copy.
     * @param arguments_ - Defaults matching the option being overridden.
     */
    function override(arguments_: ProjectLaunchArgument[]) {
        const overrides = createLaunchArgumentRows(arguments_);
        onChange([...rows, ...overrides]);
        setRequestedFocus({ id: overrides[0].id });
    }

    return (
        <section className="flex flex-col gap-3">
            <InheritedLaunchArguments
                t={t}
                defaults={defaults}
                rows={rows}
                skipped={skippedDefaults}
                disabled={disabled}
                onOverride={override}
                onSkippedChange={onSkippedDefaultsChange}
            />
            <ProjectLaunchArguments
                t={t}
                rows={rows}
                changed={changed}
                disabled={disabled}
                onChange={onChange}
                requestedFocus={requestedFocus}
            />
        </section>
    );
}
