import * as fs from 'node:fs';
import path from 'node:path';
import {
    applyEdits,
    createScanner,
    findNodeAtLocation,
    modify,
    type Node,
    type ParseError,
    parse,
    parseTree,
    SyntaxKind,
} from 'jsonc-parser';
import { atomicJsonFileAdapter } from '../../json-store/json-store.runtime.js';

export type JSONObject = Record<string, unknown>;

export type JSONCConfig<T extends JSONObject> = {
    parsed: T | null;
    raw: string | null;
    recoveredFiles: string[];
};

export function isJSONObject(value: unknown): value is JSONObject {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function jsonValuesEqual(left: unknown, right: unknown): boolean {
    return JSON.stringify(left) === JSON.stringify(right);
}

export async function readJSONCConfig<T extends JSONObject>(
    filePath: string,
    validator: (value: unknown) => value is T,
    onInvalid: (parseErrorCount: number) => void,
): Promise<JSONCConfig<T>> {
    if (!fs.existsSync(filePath)) {
        return { parsed: null, raw: null, recoveredFiles: [] };
    }

    const raw = await fs.promises.readFile(filePath, 'utf-8');
    const errors: ParseError[] = [];
    const parsed = parse(raw.replace(/^\uFEFF/, ''), errors, {
        allowTrailingComma: true,
        disallowComments: false,
    });

    if (errors.length === 0 && validator(parsed)) {
        return { parsed, raw, recoveredFiles: [] };
    }

    onInvalid(errors.length);
    const backupPath = `${filePath}.${Date.now()}.bad`;
    await fs.promises.rename(filePath, backupPath);
    return { parsed: null, raw: null, recoveredFiles: [backupPath] };
}

/** Checks that neither a workspace file nor its directory is a link.
 * @param filename - Workspace file path.
 */
export async function isRegularWorkspaceFile(
    filename: string,
): Promise<boolean> {
    try {
        if (!(await fs.promises.lstat(path.dirname(filename))).isDirectory())
            throw new Error('Invalid code editor workspace directory');
        if (!(await fs.promises.lstat(filename)).isFile())
            throw new Error('Invalid code editor workspace file');
        return true;
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
        throw error;
    }
}

/** Reads an existing workspace file without following links.
 * @param filename - Workspace file path.
 */
export async function readRegularWorkspaceFile(
    filename: string,
): Promise<string | null> {
    if (!(await isRegularWorkspaceFile(filename))) return null;
    return fs.promises
        .readFile(filename, 'utf8')
        .catch((error: NodeJS.ErrnoException) => {
            if (error.code === 'ENOENT') return null;
            throw error;
        });
}

/** Replaces valid JSONC only if the workspace file still matches the expected text.
 * @param filename - Workspace file path.
 * @param expected - Previously read contents, or null for a new file.
 * @param updated - Complete replacement JSONC.
 */
export async function writeGuardedWorkspaceFile(
    filename: string,
    expected: string | null,
    updated: string,
): Promise<void> {
    const errors: ParseError[] = [];
    const root = parseTree(updated.replace(/^\uFEFF/, ' '), errors, {
        allowTrailingComma: true,
    });
    if (errors.length || root?.type !== 'object')
        throw new Error('Code editor workspace edit generated invalid JSONC');
    await atomicJsonFileAdapter.write(filename, updated, {
        preserveMode: true,
        beforeReplace: async () => {
            if ((await readRegularWorkspaceFile(filename)) !== expected)
                throw new Error(
                    'Code editor workspace settings changed during update',
                );
        },
    });
}

export function setJSONCValue(
    text: string,
    keyPath: (string | number)[],
    value: unknown,
): string {
    return applyEdits(
        text,
        modify(text, keyPath, value, {
            formattingOptions: {
                insertSpaces: true,
                tabSize: 4,
                eol: '\n',
            },
        }),
    );
}

export function insertJSONCValues(
    text: string,
    keyPath: (string | number)[],
    startIndex: number,
    values: unknown[],
): string {
    return values.reduce<string>(
        (updatedText, value, index) =>
            applyEdits(
                updatedText,
                modify(updatedText, [...keyPath, startIndex + index], value, {
                    formattingOptions: {
                        insertSpaces: true,
                        tabSize: 4,
                        eol: '\n',
                    },
                    isArrayInsertion: true,
                }),
            ),
        text,
    );
}

/** Removes a JSONC member and one separator without removing adjacent comments.
 * @param text - Original JSONC text.
 * @param member - The property or array item to remove, including its value.
 */
export function removeJSONCMember(text: string, member: Node): string {
    const siblings = member.parent?.children ?? [];
    const index = siblings.indexOf(member);
    const end = member.offset + member.length;
    const after = createScanner(text, true);
    after.setPosition(end);
    let comma: number | undefined;
    if (after.scan() === SyntaxKind.CommaToken) {
        comma = after.getTokenOffset();
    } else if (index > 0) {
        const previous = siblings[index - 1];
        const before = createScanner(text, true);
        before.setPosition(previous.offset + previous.length);
        if (before.scan() === SyntaxKind.CommaToken)
            comma = before.getTokenOffset();
    }
    const edits = [
        { offset: member.offset, length: member.length, content: '' },
    ];
    if (comma !== undefined)
        edits.push({ offset: comma, length: 1, content: '' });
    return applyEdits(text, edits);
}

/** Appends to a JSONC array or object after its existing trailing comments.
 * @param text - Original JSONC text.
 * @param containerPath - Path of the existing array or object.
 * @param value - New member value.
 * @param key - Property name when appending to an object.
 */
export function appendJSONCMember(
    text: string,
    containerPath: string[],
    value: unknown,
    key?: string,
): string {
    const root = parseTree(text);
    const container = root && findNodeAtLocation(root, containerPath);
    if (
        !container ||
        container.type !== (key === undefined ? 'array' : 'object')
    ) {
        throw new Error('Missing JSONC container');
    }
    const close = container.offset + container.length - 1;
    const last = container.children?.at(-1);
    const end = last ? last.offset + last.length : container.offset + 1;
    const trailing = text.slice(end, close);
    const eol = text.includes('\r\n') ? '\r\n' : '\n';
    const indent = /[\t ]*$/.exec(trailing)?.[0] ?? '';
    const trivia = trailing.slice(0, trailing.length - indent.length);
    const padding = `${indent}    `;
    const entry = JSON.stringify(value, null, 4).replaceAll(
        '\n',
        eol + padding,
    );
    const assignment =
        key === undefined ? entry : `${JSON.stringify(key)}: ${entry}`;
    const comma =
        last && createScanner(trailing, true).scan() !== SyntaxKind.CommaToken
            ? ','
            : '';
    return (
        text.slice(0, end) +
        comma +
        trivia +
        (trivia.endsWith('\n') ? '' : eol) +
        padding +
        assignment +
        eol +
        indent +
        text.slice(close)
    );
}
