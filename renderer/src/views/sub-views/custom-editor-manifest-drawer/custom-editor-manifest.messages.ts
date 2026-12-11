import type { Translate } from '../../../i18n/translation.types';
import type { CustomEditorManifestValidationErrors } from './custom-editor-manifest.model';
import { validationMessageFieldOrder } from './custom-editor-manifest.model';

export function getFirstValidationMessage(
    errors: CustomEditorManifestValidationErrors,
    t: Translate<never>,
): string | undefined {
    const field = validationMessageFieldOrder.find((candidate) =>
        Boolean(errors[candidate]),
    );

    return field ? getFieldError(field, errors, t) : undefined;
}

export function getFieldError(
    field: string,
    errors: CustomEditorManifestValidationErrors,
    t: Translate<never>,
): string | undefined {
    const error = errors[field];

    if (!error) {
        return undefined;
    }

    if (field === 'platforms') {
        return t('customEditor.creator.validation.editorPath.required');
    }

    return t(
        `customEditor.creator.validation.${getValidationTranslationField(field)}.${error}`,
    );
}

export function getPathMissingMessage(
    field: string,
    t: Translate<never>,
): string {
    return t(
        `customEditor.creator.validation.${getValidationTranslationField(field)}.pathMissing`,
    );
}

function getValidationTranslationField(field: string): string {
    if (field.includes('.consolePath')) {
        return 'consolePath';
    }

    if (field.includes('.editorPath')) {
        return 'editorPath';
    }

    return field;
}
