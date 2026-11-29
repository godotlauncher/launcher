import type { EditorLaunchVariable } from '@shared/contracts';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { hasInvalidEditorEnvironment } from '#launch/editor-launch-environment.util';
import { SettingsSection } from '../../../components/settings/settings-section.component';
import {
    createEditorEnvironmentRows,
    type EditorEnvironmentDraft,
    EditorLaunchEnvironment,
} from '../../sub-views/project-settings-drawer/components/editor-launch-environment.component';
import { SettingsPanelSection } from './settings-panel-section.component';

type EditorEnvironmentSettingsPanelProps = {
    active: boolean;
    defaults?: EditorLaunchVariable[];
    onSave: (rows: EditorLaunchVariable[]) => Promise<void>;
    platform: string;
};

/** Edits the environment defaults applied to Godot editor launches.
 * @param props - Panel visibility, default variables and save operation.
 */
export function EditorEnvironmentSettingsPanel({
    active,
    defaults,
    onSave,
    platform,
}: EditorEnvironmentSettingsPanelProps) {
    const { t } = useTranslation(['projects', 'common', 'settings']);
    const [draft, setDraft] = useState<EditorEnvironmentDraft>();
    const [saving, setSaving] = useState(false);
    const [saveFailed, setSaveFailed] = useState(false);
    const saved = useMemo<EditorEnvironmentDraft>(
        () => ({
            rows: createEditorEnvironmentRows(defaults),
            skippedDefaults: [],
        }),
        [defaults],
    );
    const current = draft ?? saved;
    const variables = current.rows.map(({ name, value, enabled }) => ({
        name,
        value,
        ...(enabled === false ? { enabled } : {}),
    }));
    const changed =
        JSON.stringify(variables) !==
        JSON.stringify(defaults === undefined ? [] : defaults);

    /** Persists the saved global environment. */
    async function save() {
        setSaving(true);
        setSaveFailed(false);
        try {
            await onSave(variables);
            setDraft(undefined);
        } catch {
            setSaveFailed(true);
        } finally {
            setSaving(false);
        }
    }

    return (
        <SettingsPanelSection active={active}>
            <SettingsSection
                title={t('settings:tabs.editorEnvironment')}
                description={t('settings:editorEnvironment.description')}
                anchorId="settings-editor-launch-environment"
            >
                <EditorLaunchEnvironment
                    t={t}
                    title={t('settings:editorEnvironment.defaultsTitle')}
                    changed={changed}
                    draft={current}
                    onChange={setDraft}
                    platform={platform}
                    disabled={saving}
                />
                {saveFailed && <p role="alert">{t('common:error')}</p>}
                <div className="flex justify-end">
                    <button
                        type="button"
                        className="btn btn-primary"
                        disabled={
                            !changed ||
                            saving ||
                            hasInvalidEditorEnvironment(variables, platform)
                        }
                        onClick={() => void save()}
                    >
                        {t('settings:codeEditors.actions.save')}
                    </button>
                </div>
            </SettingsSection>
        </SettingsPanelSection>
    );
}
