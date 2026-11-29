import clsx from 'clsx';
import type { LucideIcon } from 'lucide-react';
import { type ReactNode, useRef } from 'react';

type VerticalTabMenuItem<Tab extends string> = {
    value: Tab;
    label: string;
    icon: LucideIcon;
    id?: string;
    panelId?: string;
    testId?: string;
    trailing?: ReactNode;
};

type VerticalTabMenuGroup<Tab extends string> = {
    id: string;
    label: string;
    items: readonly VerticalTabMenuItem<Tab>[];
};

type VerticalTabMenuProps<Tab extends string> = {
    ariaLabel: string;
    activeTab: Tab;
    onActiveTabChange: (tab: Tab) => void;
} & (
    | { items: readonly VerticalTabMenuItem<Tab>[]; groups?: never }
    | { items?: never; groups: readonly VerticalTabMenuGroup<Tab>[] }
);

/** Renders a compact vertical tab menu with local keyboard focus management.
 * @param props - Labelled tabs, optional indicators and controlled selection.
 */
export function VerticalTabMenu<Tab extends string>({
    ariaLabel,
    items,
    groups,
    activeTab,
    onActiveTabChange,
}: VerticalTabMenuProps<Tab>) {
    const buttons = useRef(new Map<Tab, HTMLButtonElement>());
    const orderedItems = items ?? groups.flatMap((group) => group.items);

    /** Renders one tab using the full menu order for keyboard navigation.
     * @param item - The page and its visual metadata.
     */
    const renderTab = (item: VerticalTabMenuItem<Tab>) => {
        const Icon = item.icon;
        return (
            <button
                key={item.value}
                ref={(button) => {
                    if (button) buttons.current.set(item.value, button);
                    else buttons.current.delete(item.value);
                }}
                id={item.id}
                type="button"
                role="tab"
                data-testid={item.testId}
                aria-selected={activeTab === item.value}
                aria-controls={item.panelId}
                tabIndex={activeTab === item.value ? 0 : -1}
                onClick={() => onActiveTabChange(item.value)}
                onKeyDown={(event) => {
                    const index = orderedItems.indexOf(item);
                    const nextIndex =
                        event.key === 'ArrowDown'
                            ? (index + 1) % orderedItems.length
                            : event.key === 'ArrowUp'
                              ? (index - 1 + orderedItems.length) %
                                orderedItems.length
                              : event.key === 'Home'
                                ? 0
                                : event.key === 'End'
                                  ? orderedItems.length - 1
                                  : undefined;
                    if (nextIndex === undefined) return;
                    event.preventDefault();
                    const next = orderedItems[nextIndex].value;
                    onActiveTabChange(next);
                    buttons.current.get(next)?.focus();
                }}
                className={clsx(
                    'flex shrink-0 items-center gap-3 rounded-md px-3 text-left text-base hover:bg-base-content/5',
                    groups ? 'py-1.5' : 'py-2',
                    activeTab === item.value &&
                        'bg-primary/10 text-primary font-semibold',
                )}
            >
                <Icon className="size-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-1">{item.label}</span>
                {item.trailing}
            </button>
        );
    };

    return (
        <div
            role="tablist"
            aria-orientation="vertical"
            aria-label={ariaLabel}
            className={clsx(
                'flex w-shell-settings-sidebar shrink-0 flex-col overflow-y-auto border-r border-base-content/10 p-3',
                groups ? 'gap-3' : 'gap-1',
            )}
        >
            {groups
                ? groups.map(({ id, label, items: groupItems }) => (
                      <fieldset
                          key={id}
                          className="flex min-w-0 shrink-0 flex-col gap-0.5"
                      >
                          <legend className="px-3 pb-1 text-sm text-base-content/60">
                              {label}
                          </legend>
                          {groupItems.map(renderTab)}
                      </fieldset>
                  ))
                : orderedItems.map(renderTab)}
        </div>
    );
}
