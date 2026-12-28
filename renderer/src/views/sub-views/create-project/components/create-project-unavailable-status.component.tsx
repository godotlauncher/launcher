import type React from 'react';
import { StatusBadge } from '../../../../components/ui/status-badge.component';
import {
    Tooltip,
    type TooltipPlacement,
} from '../../../../components/ui/tooltip.component';

type CreateProjectUnavailableStatusProps = {
    label: string;
    help: string;
    placement?: TooltipPlacement;
};

/**
 * Renders inline availability guidance for a disabled Create Project option.
 *
 * @param props - Short status label and detailed recovery guidance.
 * @returns An inline warning status with an accessible tooltip.
 */
export const CreateProjectUnavailableStatus: React.FC<
    CreateProjectUnavailableStatusProps
> = ({ label, help, placement }) => (
    <Tooltip tip={help} placement={placement}>
        <button
            type="button"
            className="inline-flex cursor-help rounded-field focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            aria-label={`${label}. ${help}`}
        >
            <StatusBadge tone="warning">{label}</StatusBadge>
        </button>
    </Tooltip>
);
