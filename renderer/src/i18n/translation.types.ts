/** Mirrors i18next's separate calls with and without translation options. Use Translate<never> for key-only callbacks. */
export interface Translate<Options extends object = Record<string, unknown>> {
    (key: string): string;
    (key: string, options: Options): string;
}
