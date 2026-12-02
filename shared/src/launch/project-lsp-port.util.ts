import type { ProjectDetails, ProjectLspPreference } from '@shared/contracts';

/** Checks the usable range of a fixed TCP port.
 * @param port - Candidate port.
 */
export function isProjectLspPort(port: unknown): port is number {
    return (
        typeof port === 'number' &&
        Number.isInteger(port) &&
        port >= 1 &&
        port <= 65535
    );
}
export const projectDebugPortRoles = [
    'debugAdapter',
    'remoteDebugger',
] as const;

export const projectPortRoles = ['lsp', ...projectDebugPortRoles] as const;
type ProjectPortRole = (typeof projectPortRoles)[number];
export type ProjectPortIssue =
    | 'invalidPort'
    | 'alternateLspPort'
    | 'distinctPorts';

/** Checks the range, reserved LSP port and distinctness of Custom ports.
 * @param ports - Candidate values in their numeric form.
 */
export function getProjectPortIssues(ports: Record<ProjectPortRole, unknown>) {
    const issues: Partial<Record<ProjectPortRole, ProjectPortIssue>> = {};
    for (const role of projectPortRoles) {
        const port = ports[role];
        if (!isProjectLspPort(port)) issues[role] = 'invalidPort';
        else if (role === 'lsp' && port === 6008)
            issues[role] = 'alternateLspPort';
        else if (
            projectPortRoles.some(
                (other) => other !== role && ports[other] === port,
            )
        )
            issues[role] = 'distinctPorts';
    }
    return issues;
}

/** Checks whether removing the project will restore settings in Godot.
 * @param project - Project whose saved port assignment will be removed.
 */
export function hasOwnedGodotPorts(project: ProjectDetails): boolean {
    const assignment = project.codeEditorLspAssignment;
    return Boolean(
        assignment?.editorSettings ||
            projectDebugPortRoles.some(
                (role) => assignment?.debugPorts?.[role]?.editorSettings,
            ),
    );
}

/** Resolves all fixed ports, including preferences saved before debug ports were available.
 * @param preference - Project's fixed port preference.
 */
export function getCustomProjectPorts(
    preference: Extract<ProjectLspPreference, { mode: 'manual' }>,
) {
    const lsp = preference.port;
    const debugAdapter =
        preference.debugAdapter ?? (lsp === 6006 ? 6009 : 6006);
    const remoteDebugger =
        preference.remoteDebugger ??
        [6007, 6009, 6011].find(
            (port) => port !== lsp && port !== debugAdapter,
        ) ??
        6011;
    return { lsp, debugAdapter, remoteDebugger };
}
