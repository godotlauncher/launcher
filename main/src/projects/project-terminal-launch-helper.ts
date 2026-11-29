import { spawnSync } from 'node:child_process';
import { readFileSync, unlinkSync } from 'node:fs';

// Apply configured values only to the editor, after the terminal shell starts.
const [, , environmentPath, executable, ...args] = process.argv;
try {
    if (environmentPath === undefined || executable === undefined)
        throw new Error('Missing Godot launch data');
    const host = { ...process.env };
    delete host.ELECTRON_RUN_AS_NODE;
    const payload = readFileSync(environmentPath, 'utf8');
    unlinkSync(environmentPath);
    const overrides: Record<string, string> = JSON.parse(payload);
    const result = spawnSync(executable, args, {
        env: { ...host, ...overrides },
        stdio: 'inherit',
    });
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
} catch {
    process.stderr.write('Could not start Godot.\n');
    process.exitCode = 1;
}
