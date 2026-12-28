import { type ReactNode, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Dialog, type DialogTone } from './dialog.component';
import { ExternalLinkMessage } from './external-link-message.component';
import { renderSettingsError } from './settings/settings-link.component';

interface AlertProps {
    tone?: DialogTone;
    icon?: React.ReactNode;
    title: string;
    message: string | ReactNode;
    onOk: () => void;
}

/**
 * Renders a dismissible application alert.
 *
 * @param props - Alert message, presentation, and dismissal callback.
 * @returns The alert dialog.
 */
export const Alert: React.FC<AlertProps> = ({
    message,
    onOk,
    title,
    icon,
    tone,
}) => {
    const { t } = useTranslation('common');
    const okButtonRef = useRef<HTMLButtonElement>(null);

    return (
        <Dialog
            tone={tone}
            icon={icon}
            title={title}
            initialFocusRef={okButtonRef}
            onRequestClose={onOk}
            footer={
                <button
                    ref={okButtonRef}
                    type="button"
                    data-testid="btnAlertOk"
                    onClick={onOk}
                    className="btn btn-primary text-base"
                >
                    {t('buttons.ok')}
                </button>
            }
        >
            <div className="flex flex-col gap-2">
                {typeof message === 'string'
                    ? message.split('\n').map((line) => (
                          <p key={`alert-message-${line.substring(0, 10)}`}>
                              <ExternalLinkMessage message={line}>
                                  {renderSettingsError(line, t, {
                                      onNavigate: (open) => {
                                          onOk();
                                          open();
                                      },
                                  })}
                              </ExternalLinkMessage>
                          </p>
                      ))
                    : message}
            </div>
        </Dialog>
    );
};
