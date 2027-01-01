import { parse } from 'semver';
import { LAUNCHER_RELEASE_NOTES_URL } from '../app.constants';

/**
 * Builds the shared notes URL for a minor release, preserving older patch URLs.
 * @param version - Version supplied by the update service.
 */
export function getAppReleaseNotesUrl(
    version: string | undefined,
): string | undefined {
    if (!version || !/^[0-9]/.test(version) || version.trim() !== version) {
        return undefined;
    }
    const parsed = parse(version);
    if (!parsed) return undefined;
    const { major, minor, patch } = parsed;
    const sharedNotes = major > 1 || (major === 1 && minor >= 15);
    const notesVersion = sharedNotes
        ? `${major}.${minor}`
        : `${major}.${minor}.${patch}`;
    return `${LAUNCHER_RELEASE_NOTES_URL}${notesVersion}/`;
}
