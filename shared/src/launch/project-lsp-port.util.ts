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
