/// <reference types="vitest" />

import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
    resolve: {
        alias: [
            {
                find: '#shared',
                replacement: fileURLToPath(new URL('./shared/src', import.meta.url)),
            },
            {
                find: '#launch',
                replacement: fileURLToPath(new URL('./shared/src/launch', import.meta.url)),
            },
            {
                find: '@shared/contracts',
                replacement: fileURLToPath(
                    new URL('./shared/src/contracts/index.d.ts', import.meta.url),
                ),
            },
        ],
    },
    test: {
        watch: false,
        setupFiles: ['./vitest.setup.ts'],
        onConsoleLog(log, type) {
            const method = type === 'stderr' ? 'error' : 'log';
            console[method](log);
        },
    },
});
