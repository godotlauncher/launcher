import { ExternalLink } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
    GITHUB_STATUS_HOST,
    GODOT_MIGRATION_GUIDE_URL,
} from '#shared/app.constants';
import { GITHUB_STATUS_URL } from '../app.constants';
import { useAppNavigation } from '../hooks/app-navigation.hook';
import { CopyButton } from './ui/copy-button.component';

const messageLinks = [
    {
        match: GITHUB_STATUS_HOST,
        url: GITHUB_STATUS_URL,
        label: GITHUB_STATUS_HOST,
    },
    {
        match: GODOT_MIGRATION_GUIDE_URL,
        url: GODOT_MIGRATION_GUIDE_URL,
        label: new URL(GODOT_MIGRATION_GUIDE_URL).hostname,
    },
];

/**
 * Links a recognised destination and offers the full address if opening fails.
 * @param props - Message and optional fallback for other guidance.
 */
export function ExternalLinkMessage({
    message,
    children,
}: {
    message: string;
    children?: ReactNode;
}) {
    const { t } = useTranslation('common');
    const { openExternalLink } = useAppNavigation();
    const [failedUrl, setFailedUrl] = useState<string>();
    const link = messageLinks.find(({ match }) => message.includes(match));
    if (!link) return children ?? message;

    /** Keeps the link available for another attempt after a browser failure. */
    const handleOpen = async () => {
        try {
            await openExternalLink(link.url);
            setFailedUrl(undefined);
        } catch {
            setFailedUrl(link.url);
        }
    };

    const linkIndex = message.indexOf(link.match);
    return (
        <>
            {message.slice(0, linkIndex)}
            <button
                type="button"
                data-external-link=""
                onClick={handleOpen}
                className="link inline-flex items-center gap-1 font-semibold text-base-content underline-offset-2"
            >
                {link.label}
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </button>
            {message.slice(linkIndex + link.match.length)}
            {failedUrl === link.url && (
                <span className="mt-2 block">
                    <span
                        role="alert"
                        className="text-error-content dark:text-error"
                    >
                        {t('notifications.openLinkFailed')}
                    </span>
                    <span className="mt-1 flex items-center gap-2 text-base-content">
                        <span className="min-w-0 select-text wrap-anywhere text-sm">
                            {link.url}
                        </span>
                        <CopyButton value={link.url} />
                    </span>
                </span>
            )}
        </>
    );
}
