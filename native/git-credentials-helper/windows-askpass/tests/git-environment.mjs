import path from 'node:path';

/** Keeps Git and the helper inside the disposable profile.
 * @param {string} home Temporary working directory for this test.
 */
export function gitEnvironment(home) {
    const env = {
        HOME: home,
        USERPROFILE: home,
        TEMP: home,
        TMP: home,
        TMPDIR: home,
        GIT_CEILING_DIRECTORIES: path.dirname(home),
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_CONFIG_GLOBAL: path.join(home, '.gitconfig'),
        GIT_TERMINAL_PROMPT: '0',
    };
    for (const name of ['PATH', 'PATHEXT', 'SystemRoot', 'WINDIR']) {
        const value = process.env[name];
        if (value) env[name] = value;
    }
    if (process.platform === 'win32' && env.SystemRoot) {
        env.ComSpec = path.join(env.SystemRoot, 'System32', 'cmd.exe');
    }
    return env;
}
