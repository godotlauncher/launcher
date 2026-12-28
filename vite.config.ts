import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

import packageJson from './package.json' with { type: 'json' };

// https://vitejs.dev/config/
export default defineConfig({
    plugins: [tailwindcss(), react()],
    root: 'renderer',
    base: './',
    build: {
        outDir: '../dist-react',
        emptyOutDir: true,
        rolldownOptions: {
            output: {
                strictExecutionOrder: true,
                codeSplitting: {
                    groups: [
                        {
                            name: 'renderer',
                            test: /[\\/](?:node_modules|renderer[\\/]src)[\\/]/,
                            minSize: 150_000,
                            maxSize: 1_000_000,
                        },
                    ],
                },
            },
        },
    },
    server: {
        port: 5123,
        strictPort: true,
    },
    define: {
        'import.meta.env.VITE_APP_VERSION': JSON.stringify(packageJson.version),
    },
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
});
