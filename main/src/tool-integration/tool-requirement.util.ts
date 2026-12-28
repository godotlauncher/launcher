import semver from 'semver';
import type {
    ToolExecutionFailureReason,
    ToolVersionRequirement,
} from './tool-integration.types.js';

/**
 * Compares a detected release with the integration's minimum, keeping the
 * original version line available for Settings.
 * @param requirement - Version parser and minimum provided by the integration.
 * @param line - Version reported by the selected executable.
 */
export function getToolVersionStatus(
    requirement: ToolVersionRequirement,
    line: string | null,
): 'available' | 'outdated' | 'unknown-version' {
    const version = semver.valid(requirement.parseVersion(line));
    if (!version) return 'unknown-version';
    return semver.gte(version, requirement.minimumVersion)
        ? 'available'
        : 'outdated';
}

/**
 * Distinguishes an unavailable tool from a command that ran and failed.
 * @param reason - Failure returned by a command or streaming session.
 */
export function isToolUnavailable(
    reason: ToolExecutionFailureReason | 'cancelled',
): boolean {
    return (
        reason === 'disabled' ||
        reason === 'invalid' ||
        reason === 'unavailable'
    );
}
