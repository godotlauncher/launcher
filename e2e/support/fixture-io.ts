import type { Page } from '@playwright/test';

/** Allows only a genuinely missing fixture.
 * @param error - Error from a filesystem operation.
 */
export function missingFile(error: NodeJS.ErrnoException): null {
    if (error.code !== 'ENOENT') throw error;
    return null;
}

/** Captures renderer writes without touching the desktop clipboard.
 * @param page - Electron page that performs the copy.
 */
export async function captureClipboard(page: Page) {
    await page.evaluate(() => {
        let text = '';
        Object.defineProperties(navigator.clipboard, {
            writeText: {
                configurable: true,
                value: async (value: string) => {
                    text = value;
                },
            },
            readText: { configurable: true, value: async () => text },
        });
    });
    return () => page.evaluate(() => navigator.clipboard.readText());
}
