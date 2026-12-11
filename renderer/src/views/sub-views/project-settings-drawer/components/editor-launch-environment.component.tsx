import type { EditorLaunchVariable } from '@shared/contracts';
import { ExternalLink, Plus, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import {
    editorEnvironmentKey,
    isEditorEnvironmentName,
    isEditorEnvironmentValue,
    readEditorEnvironment,
    readInheritedEditorEnvironment,
} from '#launch/editor-launch-environment.util';
import { Switch } from '../../../../components/ui/switch.component';
import { useAppNavigation } from '../../../../hooks/app-navigation.hook';
import type { Translate } from '../../../../i18n/translation.types';
import { LaunchNameInput } from './launch-name-input.component';
import { PendingChangesIndicator } from './pending-changes-indicator.component';

export type EditorEnvironmentRow = EditorLaunchVariable & { id: string };

export type EditorEnvironmentDraft = {
    rows: EditorEnvironmentRow[];
    skippedDefaults: string[];
};

/** Gives stored rows stable identities for editing.
 * @param input - Persisted environment variables.
 */
export function createEditorEnvironmentRows(
    input: unknown,
): EditorEnvironmentRow[] {
    return readEditorEnvironment(input).map((row) => ({
        ...row,
        id: crypto.randomUUID(),
    }));
}

type EditorLaunchEnvironmentProps = {
    t: Translate;
    draft: EditorEnvironmentDraft;
    onChange: (draft: EditorEnvironmentDraft) => void;
    platform: string;
    disabled: boolean;
    defaults?: EditorLaunchVariable[];
    title?: string;
    changed?: boolean;
};

const label = 'editProject.launch.environment';
const dotnetNames = [
    'DOTNET_ROOT',
    'DOTNET_ROOT_ARM64',
    'DOTNET_ROOT_X64',
] as const;
const dotnetReference =
    'https://learn.microsoft.com/en-us/dotnet/core/tools/dotnet-environment-variables#dotnet_root-dotnet_rootx86-dotnet_root_x86-dotnet_root_x64';

/** Edits editor environment variables and project inheritance.
 * @param props - The draft, platform, and optional inherited defaults.
 */
export function EditorLaunchEnvironment({
    t,
    draft,
    onChange,
    platform,
    disabled,
    defaults,
    title,
    changed,
}: EditorLaunchEnvironmentProps) {
    const { openExternalLink } = useAppNavigation();
    const { rows, skippedDefaults } = draft;
    const keys = rows.map(({ name }) => editorEnvironmentKey(name, platform));
    const [focusRow, setFocusRow] = useState<{
        id: string;
        field: 'name' | 'value';
    }>();
    const idPrefix = useId();
    const inherited = readInheritedEditorEnvironment(defaults, platform);
    const activeKeys = new Set(
        rows
            .filter((row) => row.enabled !== false)
            .map(({ name }) => editorEnvironmentKey(name, platform)),
    );

    /** Adds a variable and focuses the field the user will edit.
     * @param variable - Initial name and value.
     */
    function addRow(variable: EditorLaunchVariable) {
        const id = crypto.randomUUID();
        setFocusRow({ id, field: variable.name ? 'value' : 'name' });
        onChange({ ...draft, rows: [...rows, { ...variable, id }] });
    }

    /** Updates one variable while retaining its row identity.
     * @param id - Identity of the edited row.
     * @param change - Replacement field.
     */
    function updateRow(id: string, change: Partial<EditorLaunchVariable>) {
        onChange({
            ...draft,
            rows: rows.map((row) =>
                row.id === id ? { ...row, ...change } : row,
            ),
        });
    }

    return (
        <section className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 text-base font-semibold">
                    {title ?? t(`${label}.title`)}
                    {changed && <PendingChangesIndicator />}
                </h3>
                <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    disabled={disabled}
                    onClick={() => addRow({ name: '', value: '' })}
                >
                    <Plus size={16} aria-hidden="true" />
                    {t(`${label}.add`)}
                </button>
            </div>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
                <p className="text-base-content/75">{t(`${label}.help`)}</p>
                <button
                    type="button"
                    data-external-link=""
                    className="link inline-flex items-center gap-1 text-base-content/90 hover:text-base-content"
                    onClick={() => void openExternalLink(dotnetReference)}
                >
                    {t(`${label}.reference`)}
                    <ExternalLink size={13} aria-hidden="true" />
                </button>
            </div>
            {inherited.length > 0 && (
                <div className="flex flex-col gap-2">
                    <h4 className="font-semibold">{t(`${label}.inherited`)}</h4>
                    {inherited.map(({ name, value }) => {
                        const key = editorEnvironmentKey(name, platform);
                        const overridden = activeKeys.has(key);
                        const existingRow = rows.find(
                            (row) =>
                                editorEnvironmentKey(row.name, platform) ===
                                key,
                        );
                        const skipped = skippedDefaults.includes(key);
                        return (
                            <div
                                key={key}
                                className="flex flex-wrap items-center gap-3 rounded-box border border-base-300 p-3"
                            >
                                <code className="min-w-0 flex-1 whitespace-pre-wrap wrap-anywhere">
                                    {name}={value}
                                </code>
                                {overridden ? (
                                    <span className="text-sm text-base-content/75">
                                        {t(
                                            'editProject.launch.arguments.overridden',
                                        )}
                                    </span>
                                ) : (
                                    <button
                                        type="button"
                                        className="btn btn-ghost btn-sm"
                                        disabled={disabled}
                                        aria-label={t(
                                            'editProject.launch.arguments.overrideOption',
                                            { option: name },
                                        )}
                                        onClick={() => {
                                            if (existingRow) {
                                                updateRow(existingRow.id, {
                                                    enabled: true,
                                                });
                                                setFocusRow({
                                                    id: existingRow.id,
                                                    field: 'value',
                                                });
                                            } else {
                                                addRow({ name, value });
                                            }
                                        }}
                                    >
                                        {t(
                                            'editProject.launch.arguments.override',
                                        )}
                                    </button>
                                )}
                                <Switch
                                    role="switch"
                                    disabled={disabled || overridden}
                                    checked={!skipped && !overridden}
                                    aria-label={t(
                                        'editProject.launch.arguments.useDefaultOption',
                                        { option: name },
                                    )}
                                    onChange={(event) =>
                                        onChange({
                                            ...draft,
                                            skippedDefaults: event.currentTarget
                                                .checked
                                                ? skippedDefaults.filter(
                                                      (entry) => entry !== key,
                                                  )
                                                : [...skippedDefaults, key],
                                        })
                                    }
                                />
                            </div>
                        );
                    })}
                </div>
            )}
            {rows.length > 0 && (
                <ol className="flex list-none flex-col gap-2">
                    {rows.map(({ id, name, value, enabled }, index) => {
                        const position = index + 1;
                        const key = keys[index];
                        const query = name.trimStart().toUpperCase();
                        const description = t(`${label}.dotnetRoot`);
                        const matches = dotnetNames
                            .filter(
                                (entry) =>
                                    entry.startsWith(query) && entry !== name,
                            )
                            .map((entry) => [entry, description] as const);
                        const invalidName =
                            (name !== '' || value !== '') &&
                            (!isEditorEnvironmentName(name, platform) ||
                                keys.indexOf(key) !== keys.lastIndexOf(key));
                        const invalidValue = !isEditorEnvironmentValue(
                            name,
                            value,
                            platform,
                        );
                        const valueId = `${idPrefix}-${id}-value`;
                        const remove = t(`${label}.remove`, { position });
                        return (
                            <li
                                key={id}
                                className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)_auto] grid-rows-[auto_auto] items-start gap-x-2 gap-y-1 rounded-md bg-base-content/5 p-2"
                            >
                                <div className="col-start-1 row-start-2 flex h-8 items-center px-1">
                                    <Switch
                                        role="switch"
                                        aria-label={t(`${label}.enabled`, {
                                            position,
                                        })}
                                        checked={enabled !== false}
                                        disabled={disabled}
                                        onChange={(event) =>
                                            updateRow(id, {
                                                enabled:
                                                    event.currentTarget.checked,
                                            })
                                        }
                                    />
                                </div>
                                <LaunchNameInput
                                    value={name}
                                    label={t(`${label}.name`)}
                                    accessibleLabel={t(`${label}.name`)}
                                    suggestionsLabel={t(`${label}.suggestions`)}
                                    matches={matches}
                                    description={
                                        dotnetNames.some(
                                            (entry) => entry === name,
                                        )
                                            ? description
                                            : undefined
                                    }
                                    error={
                                        invalidName
                                            ? t(`${label}.invalidName`)
                                            : undefined
                                    }
                                    disabled={disabled}
                                    focus={
                                        focusRow?.id === id &&
                                        focusRow.field === 'name'
                                            ? focusRow
                                            : undefined
                                    }
                                    onChange={(name) => updateRow(id, { name })}
                                />
                                <div className="col-start-3 row-span-2 row-start-1 grid min-w-0 grid-rows-subgrid self-stretch">
                                    <label
                                        htmlFor={valueId}
                                        className="block text-sm font-medium"
                                    >
                                        {t(`${label}.value`)}
                                    </label>
                                    <input
                                        id={valueId}
                                        ref={(input) => {
                                            if (
                                                input &&
                                                focusRow?.id === id &&
                                                focusRow.field === 'value' &&
                                                document.activeElement !== input
                                            ) {
                                                input.focus();
                                                setFocusRow(undefined);
                                            }
                                        }}
                                        className="input input-sm w-full min-w-0 font-mono text-base"
                                        value={value}
                                        disabled={disabled}
                                        spellCheck={false}
                                        autoComplete="off"
                                        aria-invalid={invalidValue || undefined}
                                        aria-describedby={
                                            invalidValue
                                                ? `${valueId}-error`
                                                : undefined
                                        }
                                        onChange={(event) =>
                                            updateRow(id, {
                                                value: event.currentTarget
                                                    .value,
                                            })
                                        }
                                    />
                                </div>
                                <button
                                    type="button"
                                    className="btn btn-ghost btn-square btn-sm col-start-4 row-start-2"
                                    disabled={disabled}
                                    aria-label={remove}
                                    title={remove}
                                    onClick={() =>
                                        onChange({
                                            ...draft,
                                            rows: rows.filter(
                                                (row) => row.id !== id,
                                            ),
                                        })
                                    }
                                >
                                    <Trash2 size={16} aria-hidden="true" />
                                </button>
                                {invalidValue && (
                                    <p
                                        id={`${valueId}-error`}
                                        className="col-start-2 col-end-5 text-sm text-error-content dark:text-error"
                                    >
                                        {t(`${label}.invalidValue`)}
                                    </p>
                                )}
                            </li>
                        );
                    })}
                </ol>
            )}
        </section>
    );
}
