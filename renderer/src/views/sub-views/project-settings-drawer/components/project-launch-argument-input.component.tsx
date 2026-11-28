import type { TFunction } from 'i18next';
import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import {
    GODOT_LAUNCH_OPTIONS,
    getGodotLaunchOption,
} from '../../../../../../main/src/projects/godot-launch-options.catalogue';
import { projectLaunchOptionError } from '../../../../../../main/src/projects/project-launch-arguments.util';
import type { ProjectLaunchArgumentRow } from '../hooks/project-settings-form.hook';

type ProjectLaunchArgumentInputProps = {
    t: TFunction;
    row: ProjectLaunchArgumentRow;
    position: number;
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
    disabled,
    focus,
    onChange,
}: ProjectLaunchArgumentInputProps) {
    const id = useId();
    const input = useRef<HTMLInputElement>(null);
    const suggestions = useRef<HTMLDivElement>(null);
    const activeOption = useRef<HTMLButtonElement>(null);
    const [showSuggestions, setShowSuggestions] = useState(false);
    const [touched, setTouched] = useState(false);
    const [highlight, setHighlight] = useState(-1);
    const query = row.option.trimStart().toLowerCase();
    const matches = query.startsWith('-')
        ? [...GODOT_LAUNCH_OPTIONS].filter(
              ([flag]) => flag.startsWith(query) && flag !== query,
          )
        : [];
    const expanded = !disabled && showSuggestions && matches.length > 0;
    const selected =
        expanded && highlight >= 0 ? matches[highlight] : undefined;
    const error = projectLaunchOptionError(row);
    const known = getGodotLaunchOption(row.option.trim());
    const visibleError = error && (touched || error !== 'required');
    const keyBase = 'editProject.launch.arguments';

    const descriptionIds = [
        known && !expanded ? `${id}-description` : undefined,
        visibleError ? `${id}-error` : undefined,
    ]
        .filter(Boolean)
        .join(' ');

    useEffect(() => {
        if (focus) input.current?.focus();
    }, [focus]);
    useEffect(() => {
        if (expanded)
            suggestions.current?.scrollIntoView?.({ block: 'nearest' });
    }, [expanded]);
    useEffect(() => {
        if (selected)
            activeOption.current?.scrollIntoView?.({ block: 'nearest' });
    }, [selected?.[0]]);

    /** @param option - Exact argument spelling selected from the list. */
    const select = (option: string) => {
        onChange(option);
        setShowSuggestions(false);
        setHighlight(-1);
    };

    /** @param event - Keyboard interaction with the editable combobox. */
    const navigate = (event: KeyboardEvent<HTMLInputElement>) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Escape' && expanded) {
            event.preventDefault();
            event.stopPropagation();
            setShowSuggestions(false);
        } else if (event.key === 'Enter') {
            event.preventDefault();
            if (selected) select(selected[0]);
        } else if (
            matches.length &&
            (event.key === 'ArrowDown' || event.key === 'ArrowUp')
        ) {
            event.preventDefault();
            setShowSuggestions(true);
            const direction = event.key === 'ArrowDown' ? 1 : -1;
            setHighlight(
                !expanded || highlight < 0
                    ? direction > 0
                        ? 0
                        : matches.length - 1
                    : (highlight + direction + matches.length) % matches.length,
            );
        }
    };

    return (
        <div className="min-w-0">
            <label
                htmlFor={`${id}-input`}
                className="mb-1 block text-sm font-medium"
            >
                {t(`${keyBase}.optionLabel`)}
            </label>
            <input
                id={`${id}-input`}
                ref={input}
                type="text"
                role="combobox"
                aria-label={t(`${keyBase}.option`, { position })}
                aria-autocomplete="list"
                aria-expanded={expanded}
                aria-controls={expanded ? id : undefined}
                aria-activedescendant={
                    selected ? `${id}-${highlight}` : undefined
                }
                aria-invalid={Boolean(visibleError)}
                aria-describedby={descriptionIds || undefined}
                autoComplete="off"
                spellCheck={false}
                className="input input-sm w-full min-w-0 font-mono text-base"
                value={row.option}
                placeholder="--verbose"
                disabled={disabled}
                onChange={(event) => {
                    onChange(event.currentTarget.value);
                    setShowSuggestions(true);
                    setHighlight(-1);
                }}
                onBlur={() => {
                    setTouched(true);
                    setShowSuggestions(false);
                    setHighlight(-1);
                }}
                onKeyDown={navigate}
            />
            {expanded && (
                <div
                    ref={suggestions}
                    id={id}
                    role="listbox"
                    aria-label={t(`${keyBase}.suggestions`)}
                    className="mt-1 max-h-40 w-full overflow-y-auto rounded-md border border-base-content/15 bg-base-100 p-1"
                >
                    {matches.map(([flag, option], index) => (
                        <button
                            key={flag}
                            ref={index === highlight ? activeOption : undefined}
                            id={`${id}-${index}`}
                            role="option"
                            type="button"
                            tabIndex={-1}
                            aria-selected={index === highlight}
                            className="flex w-full min-w-0 flex-col rounded px-2 py-1.5 text-start hover:bg-base-200 aria-selected:bg-primary/15"
                            onPointerDown={(event) => event.preventDefault()}
                            onClick={() => select(flag)}
                        >
                            <code className="break-all">{flag}</code>
                            <span className="text-sm text-base-content/80">
                                {t(`${keyBase}.options.${option.description}`)}
                            </span>
                        </button>
                    ))}
                </div>
            )}
            {known && !expanded && (
                <p
                    id={`${id}-description`}
                    className="mt-1 text-sm text-base-content/75"
                >
                    {t(`${keyBase}.options.${known.description}`)}
                </p>
            )}
            {visibleError && (
                <p
                    id={`${id}-error`}
                    className="mt-1 text-sm text-error-content dark:text-error"
                >
                    {t(`${keyBase}.${error}`)}
                </p>
            )}
        </div>
    );
}
