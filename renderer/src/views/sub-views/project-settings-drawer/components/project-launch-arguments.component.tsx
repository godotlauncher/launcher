import type { TFunction } from 'i18next';
import {
    ChevronDown,
    ChevronUp,
    ExternalLink,
    Plus,
    Trash2,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
    GODOT_COMMAND_LINE_REFERENCE,
    getGodotLaunchOption,
} from '../../../../../../main/src/projects/godot-launch-options.catalogue';
import { Switch } from '../../../../components/ui/switch.component';
import { useAppNavigation } from '../../../../hooks/app-navigation.hook';
import type { ProjectLaunchArgumentRow } from '../hooks/project-settings-form.hook';
import { PendingChangesIndicator } from './pending-changes-indicator.component';
import { ProjectLaunchArgumentInput } from './project-launch-argument-input.component';
import { ProjectLaunchArgumentValue } from './project-launch-argument-value.component';

type ProjectLaunchArgumentsProps = {
    t: TFunction;
    rows: ProjectLaunchArgumentRow[];
    changed: boolean;
    disabled: boolean;
    onChange: (rows: ProjectLaunchArgumentRow[]) => void;
    title?: string;
    requestedFocus?: { id: string };
};

/**
 * Renders the editable, ordered argument list inside the Launch tab.
 * @param props - Draft rows and their update callback.
 */
export function ProjectLaunchArguments({
    t,
    rows,
    changed,
    disabled,
    onChange,
    title,
    requestedFocus,
}: ProjectLaunchArgumentsProps) {
    const [focusRow, setFocusRow] = useState<{ id: string }>();
    const addButton = useRef<HTMLButtonElement>(null);
    const { openExternalLink } = useAppNavigation();
    const key = 'editProject.launch.arguments';

    useEffect(() => {
        if (requestedFocus) setFocusRow(requestedFocus);
    }, [requestedFocus]);

    /** Creates and focuses a new enabled argument row. */
    const addArgument = () => {
        const row = {
            id: crypto.randomUUID(),
            option: '',
            value: '',
            enabled: true,
        };
        onChange([...rows, row]);
        setFocusRow({ id: row.id });
    };

    /**
     * Moves a row one place while preserving its input and focus.
     * @param index - The current row index.
     * @param distance - Direction of the move.
     */
    const move = (index: number, distance: -1 | 1) => {
        const next = [...rows];
        const destination = index + distance;
        [next[index], next[destination]] = [next[destination], next[index]];
        onChange(next);
        setFocusRow({ id: next[destination].id });
    };

    /** @param index - Index of the row to remove. */
    const removeArgument = (index: number) => {
        const next = rows.filter((_, current) => current !== index);
        onChange(next);
        const neighbour = next[index] ?? next[next.length - 1];
        if (neighbour) setFocusRow({ id: neighbour.id });
        else addButton.current?.focus();
    };

    return (
        <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <h3 className="flex items-center gap-2 text-base font-semibold">
                    {title ?? t(`${key}.title`)}
                    {changed && <PendingChangesIndicator />}
                </h3>
                <button
                    ref={addButton}
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={addArgument}
                    disabled={disabled}
                >
                    <Plus size={16} aria-hidden="true" />
                    {t(`${key}.add`)}
                </button>
            </div>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
                <p className="text-base-content/75">{t(`${key}.help`)}</p>
                <button
                    type="button"
                    data-external-link=""
                    className="link inline-flex items-center gap-1 text-base-content/90 hover:text-base-content"
                    onClick={() =>
                        void openExternalLink(GODOT_COMMAND_LINE_REFERENCE)
                    }
                >
                    {t(`${key}.reference`)}
                    <ExternalLink size={13} aria-hidden="true" />
                </button>
            </div>
            {rows.length > 0 && (
                <ol className="flex list-none flex-col gap-2">
                    {rows.map((row, index) => {
                        const position = index + 1;
                        const takesNoValue =
                            getGodotLaunchOption(row.option.trim())?.value ===
                            'none';
                        const showValue = !takesNoValue || Boolean(row.value);
                        const up = t(`${key}.moveUp`, { position });
                        const down = t(`${key}.moveDown`, { position });
                        const remove = t(`${key}.remove`, { position });
                        return (
                            <li
                                className="flex min-w-0 items-start gap-2 rounded-md bg-base-content/5 p-2"
                                key={row.id}
                            >
                                <div className="mt-6 flex h-8 items-center px-1">
                                    <Switch
                                        aria-label={t(`${key}.enabled`, {
                                            position,
                                        })}
                                        disabled={disabled}
                                        checked={row.enabled}
                                        onChange={(event) => {
                                            const enabled =
                                                event.currentTarget.checked;
                                            onChange(
                                                rows.map((item) =>
                                                    item.id === row.id
                                                        ? { ...item, enabled }
                                                        : item,
                                                ),
                                            );
                                        }}
                                    />
                                </div>
                                <div
                                    className={
                                        showValue
                                            ? 'grid min-w-0 flex-1 grid-cols-2 gap-2'
                                            : 'min-w-0 flex-1'
                                    }
                                >
                                    <ProjectLaunchArgumentInput
                                        t={t}
                                        row={row}
                                        position={position}
                                        disabled={disabled}
                                        focus={
                                            focusRow?.id === row.id
                                                ? focusRow
                                                : undefined
                                        }
                                        onChange={(option) =>
                                            onChange(
                                                rows.map((item) =>
                                                    item.id === row.id
                                                        ? { ...item, option }
                                                        : item,
                                                ),
                                            )
                                        }
                                    />
                                    {showValue && (
                                        <ProjectLaunchArgumentValue
                                            key={row.option.trim()}
                                            t={t}
                                            row={row}
                                            position={position}
                                            disabled={disabled}
                                            onChange={(value) => {
                                                onChange(
                                                    rows.map((item) =>
                                                        item.id === row.id
                                                            ? { ...item, value }
                                                            : item,
                                                    ),
                                                );
                                                if (takesNoValue && !value)
                                                    setFocusRow({ id: row.id });
                                            }}
                                        />
                                    )}
                                </div>
                                <div className="mt-6 flex shrink-0 items-center">
                                    <button
                                        type="button"
                                        className="btn btn-ghost btn-square btn-sm"
                                        disabled={disabled || index === 0}
                                        aria-label={up}
                                        title={up}
                                        onClick={() => move(index, -1)}
                                    >
                                        <ChevronUp
                                            size={16}
                                            aria-hidden="true"
                                        />
                                    </button>
                                    <button
                                        type="button"
                                        className="btn btn-ghost btn-square btn-sm"
                                        disabled={
                                            disabled || position === rows.length
                                        }
                                        aria-label={down}
                                        title={down}
                                        onClick={() => move(index, 1)}
                                    >
                                        <ChevronDown
                                            size={16}
                                            aria-hidden="true"
                                        />
                                    </button>
                                    <button
                                        type="button"
                                        className="btn btn-ghost btn-square btn-sm"
                                        disabled={disabled}
                                        aria-label={remove}
                                        title={remove}
                                        onClick={() => removeArgument(index)}
                                    >
                                        <Trash2 size={16} aria-hidden="true" />
                                    </button>
                                </div>
                            </li>
                        );
                    })}
                </ol>
            )}
        </div>
    );
}
