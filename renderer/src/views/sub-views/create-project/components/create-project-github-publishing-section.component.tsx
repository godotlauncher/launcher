import type {
    CreateProjectPublicationTarget,
    CreateProjectPublicationTargetFailureReason,
} from '@shared/contracts';
import type React from 'react';
import type { Translate } from '../../../../i18n/translation.types';
import {
    RepositoryCreationFields,
    type RepositoryNameAvailabilityState,
} from './repository-creation-fields.component';

type CreateProjectGitHubPublishingSectionProps = {
    t: Translate<Record<string, string>>;
    enabled: boolean;
    quietSuccess?: boolean;
    loading: boolean;
    targets: CreateProjectPublicationTarget[];
    targetFailure: CreateProjectPublicationTargetFailureReason | null;
    selectedTargetValue: string;
    repositoryName: string;
    availability: RepositoryNameAvailabilityState;
    repositoryNameError?: string;
    disabled: boolean;
    onTargetChange: (value: string) => void;
    onRepositoryNameChange: (name: string) => void;
    onOpenConnections: () => void;
    connectionButtonRef?: React.RefObject<HTMLButtonElement | null>;
};

/**
 * Renders the progressive private GitHub publishing choices and recovery.
 *
 * @param props - Controlled publishing state and actions.
 * @returns The GitHub publishing section.
 */
export const CreateProjectGitHubPublishingSection: React.FC<
    CreateProjectGitHubPublishingSectionProps
> = ({
    t,
    enabled,
    quietSuccess = false,
    loading,
    targets,
    targetFailure,
    selectedTargetValue,
    repositoryName,
    availability,
    repositoryNameError,
    disabled,
    onTargetChange,
    onRepositoryNameChange,
    onOpenConnections,
    connectionButtonRef,
}) => {
    const connectionProblem = targetFailure !== null;

    if (!enabled) return null;

    return (
        <section
            className={
                quietSuccess
                    ? 'pl-7 py-1 text-base'
                    : 'rounded-md bg-base-200/40 px-4 py-2 text-base'
            }
        >
            <div>
                {loading ? (
                    <div
                        className="flex items-center gap-2 text-base-content/75"
                        role="status"
                    >
                        <span
                            className="loading loading-spinner loading-sm"
                            aria-hidden="true"
                        />
                        {t('publishToGitHub.loadingOwners')}
                    </div>
                ) : connectionProblem ? (
                    <div
                        className="alert alert-warning alert-soft flex flex-wrap items-center justify-between gap-3 text-base text-warning-content dark:text-warning"
                        role="status"
                    >
                        <span>
                            {t(
                                `publishToGitHub.targetFailure.${targetFailure}`,
                            )}
                        </span>
                        <button
                            ref={connectionButtonRef}
                            type="button"
                            className="btn btn-ghost text-base"
                            onClick={onOpenConnections}
                        >
                            {t('publishToGitHub.openConnections')}
                        </button>
                    </div>
                ) : (
                    <RepositoryCreationFields
                        quietSuccess={quietSuccess}
                        availabilityBelow
                        t={t}
                        ownerId="selectCreateProjectGitHubOwner"
                        repositoryNameId="createProjectGitHubRepositoryName"
                        targets={targets}
                        selectedTargetValue={selectedTargetValue}
                        repositoryName={repositoryName}
                        availability={availability}
                        repositoryNameError={repositoryNameError}
                        disabled={disabled}
                        onTargetChange={onTargetChange}
                        onRepositoryNameChange={onRepositoryNameChange}
                    />
                )}
            </div>
        </section>
    );
};
