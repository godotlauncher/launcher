import type { ToolVersionRequirement } from '../../tool-integration.types.js';

/**
 * One minimum for all Git operations. Publishing needs Git to clear earlier
 * remote.origin.pushurl values when given an empty value. This release also
 * supports http.curloptResolve for public imports and submodules.
 * @see https://git-scm.com/docs/git-config/2.46.0
 */
export const GIT_VERSION_REQUIREMENT = {
    minimumVersion: '2.46.0',
    parseVersion: parseGitVersion,
} as const satisfies ToolVersionRequirement;

/**
 * Reads only the leading Git release, preserving release candidates and
 * ignoring vendor build suffixes such as .windows.1 and (Apple Git-155).
 *
 * @param line - The first line reported by git --version.
 */
function parseGitVersion(line: string | null): string | null {
    const match =
        /^git version\s+(\d+\.\d+\.\d+)(?:[.-](rc\d+))?(?:\.windows\.\d+|\.msysgit\.\d+|\.\d+\.g[\da-f]+)?(?:\s+\([^)]+\))?$/iu.exec(
            line ?? '',
        );
    if (!match) return null;
    return match[2] ? `${match[1]}-${match[2]}` : match[1];
}
