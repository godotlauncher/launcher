import { describe, expect, it } from 'vitest';
import { getToolVersionStatus } from '../../tool-requirement.util.js';
import { GIT_VERSION_REQUIREMENT } from './git-requirements.util.js';

describe('Git minimum version', () => {
    it.each([
        ['git version 2.39.1.windows.1', 'outdated'],
        ['git version 2.45.9 (Apple Git-154)', 'outdated'],
        ['git version 2.46.0-rc0', 'outdated'],
        ['git version 2.46.0.rc1.windows.1', 'outdated'],
        ['git version 2.46.0', 'available'],
        ['git version 2.46.0.windows.1', 'available'],
        ['git version 2.50.1 (Apple Git-155)', 'available'],
        ['git version 2.100.0', 'available'],
        ['git version unknown (Apple Git-155)', 'unknown-version'],
        ['git version 2.46.0-unknown', 'unknown-version'],
        ['git version 2.46', 'unknown-version'],
        [null, 'unknown-version'],
    ] as const)('evaluates %s', (version, status) => {
        expect(getToolVersionStatus(GIT_VERSION_REQUIREMENT, version)).toBe(
            status,
        );
    });
});
