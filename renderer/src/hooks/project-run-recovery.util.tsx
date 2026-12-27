import type { ProjectDetails, RunProjectResult } from '@shared/contracts';
import { CopyButton } from '../components/ui/copy-button.component';
import type { Translate } from '../i18n/translation.types';
import type { useAlerts } from './alerts.hook';

type RunFailureReason = Extract<
    RunProjectResult,
    { launched: false }
>['reason'];
type RunRecoveryOptions = {
    project: ProjectDetails;
    reason: RunFailureReason;
    afterStartup?: boolean;
    diagnosticWarning?: boolean;
    diagnostic?: string;
    t: Translate;
    addCustomConfirm: ReturnType<typeof useAlerts>['addCustomConfirm'];
    onEditProject: (project: ProjectDetails) => unknown;
};

/** Offers copyable diagnostics and editor recovery for project runs.
 * @param options - Failed project, translated feedback and editor recovery.
 */
export function showProjectRunRecovery({
    project,
    reason,
    afterStartup = false,
    diagnosticWarning = false,
    diagnostic,
    t,
    addCustomConfirm,
    onEditProject,
}: RunRecoveryOptions): void {
    addCustomConfirm(
        t(
            diagnosticWarning
                ? 'runProject.diagnosticTitle'
                : afterStartup
                  ? 'runProject.runtimeFailureTitle'
                  : 'runProject.failureTitle',
            { project: project.name },
        ),
        <div className="flex flex-col gap-3 text-base">
            <p>
                {t(
                    diagnosticWarning
                        ? 'runProject.diagnosticWarning'
                        : afterStartup
                          ? 'runProject.runtimeFailure'
                          : `runProject.reasons.${reason}`,
                )}
            </p>
            {diagnostic && (
                <div className="flex items-start gap-2 rounded-box bg-base-200 p-2">
                    <pre className="min-w-0 flex-1 max-h-48 select-text overflow-auto whitespace-pre-wrap wrap-break-word p-1 text-sm">
                        <code>{diagnostic}</code>
                    </pre>
                    <CopyButton value={diagnostic} />
                </div>
            )}
        </div>,
        [
            {
                isCancel: true,
                typeClass: 'btn-ghost',
                text: t('runProject.close'),
                onClick: () => true,
            },
            ...(reason === 'project_unavailable' ||
            reason === 'editor_unavailable'
                ? []
                : [
                      {
                          typeClass: 'btn-primary',
                          text: t('card.editInGodot'),
                          onClick: async () => {
                              await onEditProject(project);
                              return true;
                          },
                      },
                  ]),
        ],
        undefined,
        diagnosticWarning ? 'warning' : 'error',
    );
}
