import clsx from 'clsx';
import { Search } from 'lucide-react';
import {
    type KeyboardEvent,
    useCallback,
    useEffect,
    useId,
    useLayoutEffect,
    useRef,
    useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import {
    type SettingsSearchResult,
    searchSettings,
} from '../settings-search.model';

type SettingsSearchProps = {
    platform: string;
    onSelect: (result: SettingsSearchResult) => void;
    onActivate: () => void;
};

/** Shows local Settings matches and supports pointer and keyboard selection.
 * @param props - Platform filter, search activation and result navigation.
 */
export function SettingsSearch({
    platform,
    onSelect,
    onActivate,
}: SettingsSearchProps) {
    const { t, i18n } = useTranslation([
        'settings',
        'projects',
        'installs',
        'exportTemplates',
    ]);
    const [query, setQuery] = useState('');
    const [open, setOpen] = useState(false);
    const [activeIndex, setActiveIndex] = useState(0);
    const listId = useId();
    const input = useRef<HTMLInputElement>(null);
    const activeOption = useRef<HTMLButtonElement>(null);
    const results = searchSettings(query, t, platform, i18n.resolvedLanguage);
    const expanded = open && query.trim().length > 0;
    const hasOptions = expanded && results.length > 0;
    const empty = expanded && !results.length;
    const selected = expanded
        ? results[Math.min(activeIndex, results.length - 1)]
        : undefined;
    const selectedId = selected?.id;

    /** Opens search and cancels any pending jump to a previous result. */
    const activateSearch = useCallback(() => {
        onActivate();
        setOpen(true);
    }, [onActivate]);

    useEffect(() => {
        if (selectedId)
            activeOption.current?.scrollIntoView({ block: 'nearest' });
    }, [selectedId]);

    // Register the shortcut before the field advertises it on screen.
    useLayoutEffect(() => {
        /** Focuses search unless a dialog or popover owns the keyboard.
         * @param event - Keyboard event from the active window.
         */
        const focusSearch = (event: globalThis.KeyboardEvent) => {
            const modifier =
                platform === 'darwin'
                    ? event.metaKey && !event.ctrlKey
                    : event.ctrlKey && !event.metaKey;
            if (
                !modifier ||
                event.key.toLowerCase() !== 'k' ||
                event.defaultPrevented ||
                event.isComposing ||
                event.repeat ||
                event.altKey ||
                event.shiftKey
            )
                return;

            const blocked = Array.from(
                document.querySelectorAll<HTMLElement>(
                    'dialog[open], [role="dialog"], [role="alertdialog"], :popover-open',
                ),
            ).some(
                (element) =>
                    element.getClientRects().length > 0 &&
                    getComputedStyle(element).visibility !== 'hidden',
            );
            if (blocked) return;

            event.preventDefault();
            input.current?.focus({ preventScroll: true });
            input.current?.select();
            activateSearch();
        };

        window.addEventListener('keydown', focusSearch);
        return () => window.removeEventListener('keydown', focusSearch);
    }, [activateSearch, platform]);

    /** Opens a match and clears the search field.
     * @param result - The setting the user chose.
     */
    const choose = (result: SettingsSearchResult) => {
        setOpen(false);
        setQuery('');
        setActiveIndex(0);
        onSelect(result);
    };

    /** Navigates results while keeping focus in the search field.
     * @param event - Search field keyboard event.
     */
    const navigate = (event: KeyboardEvent<HTMLInputElement>) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Escape' && expanded) {
            event.preventDefault();
            event.stopPropagation();
            setOpen(false);
        } else if (event.key === 'Enter' && selected) {
            event.preventDefault();
            choose(selected);
        } else if (
            results.length &&
            (event.key === 'ArrowDown' || event.key === 'ArrowUp')
        ) {
            event.preventDefault();
            activateSearch();
            const step = event.key === 'ArrowDown' ? 1 : -1;
            setActiveIndex(
                expanded
                    ? (Math.min(activeIndex, results.length - 1) +
                          step +
                          results.length) %
                          results.length
                    : step === 1
                      ? 0
                      : results.length - 1,
            );
        }
    };

    const label = t('search.placeholder');
    return (
        <div className="group/search relative w-72 min-w-0 max-w-[65%]">
            <Search
                className="pointer-events-none absolute inset-y-0 left-3 z-10 my-auto size-4 text-base-content/65"
                aria-hidden="true"
            />
            <input
                ref={input}
                type="search"
                role="combobox"
                className={clsx(
                    'input input-sm w-full pl-9 text-base',
                    !query && 'pr-16',
                )}
                placeholder={label}
                aria-label={label}
                aria-keyshortcuts={
                    platform === 'darwin' ? 'Meta+K' : 'Control+K'
                }
                aria-autocomplete="list"
                aria-expanded={hasOptions}
                aria-controls={hasOptions ? listId : undefined}
                aria-activedescendant={
                    selected ? `${listId}-${selected.id}` : undefined
                }
                autoComplete="off"
                spellCheck={false}
                value={query}
                onFocus={activateSearch}
                onClick={activateSearch}
                onBlur={() => setOpen(false)}
                onChange={(event) => {
                    setQuery(event.currentTarget.value);
                    setActiveIndex(0);
                    activateSearch();
                }}
                onKeyDown={navigate}
            />
            {!query && (
                <kbd className="pointer-events-none absolute inset-y-0 right-2 my-auto h-fit rounded border border-base-content/15 px-1 text-xs text-base-content/65 group-focus-within/search:invisible">
                    {platform === 'darwin' ? '⌘ K' : 'Ctrl K'}
                </kbd>
            )}
            <span role="status" className="sr-only">
                {empty && t('search.noMatches')}
            </span>
            {expanded && (
                <div className="absolute inset-x-0 top-full z-30 mt-1 max-h-72 overflow-y-auto rounded-box border border-base-content/15 bg-base-100 p-1 shadow-lg">
                    {hasOptions ? (
                        <div id={listId} role="listbox" aria-label={label}>
                            {results.map((result) => (
                                <button
                                    key={result.id}
                                    type="button"
                                    id={`${listId}-${result.id}`}
                                    role="option"
                                    tabIndex={-1}
                                    aria-selected={selectedId === result.id}
                                    ref={
                                        selectedId === result.id
                                            ? activeOption
                                            : undefined
                                    }
                                    className={clsx(
                                        'w-full cursor-pointer rounded-md px-3 py-2 text-left hover:bg-base-content/5',
                                        selectedId === result.id &&
                                            'bg-primary/10',
                                    )}
                                    onMouseDown={(event) =>
                                        event.preventDefault()
                                    }
                                    onClick={() => choose(result)}
                                >
                                    <span className="block text-base font-medium">
                                        {result.label}
                                    </span>
                                    <span className="block text-sm text-base-content/75">
                                        {result.page}
                                    </span>
                                </button>
                            ))}
                        </div>
                    ) : (
                        <p
                            aria-hidden="true"
                            className="px-3 py-2 text-sm text-base-content/75"
                        >
                            {t('search.noMatches')}
                        </p>
                    )}
                </div>
            )}
        </div>
    );
}
