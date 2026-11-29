import type { ProjectLaunchArgument } from '@shared/contracts';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { projectLaunchArgumentError } from '#launch/project-launch-arguments.util';
import { SettingsSection } from '../../../components/settings/settings-section.component';
import { ProjectLaunchArguments } from '../../sub-views/project-settings-drawer/components/project-launch-arguments.component';
import { createLaunchArgumentRows } from '../../sub-views/project-settings-drawer/hooks/project-settings-form.hook';
import { SettingsPanelSection } from './settings-panel-section.component';

type EditorLaunchSettingsPanelProps = {
    active: boolean;
    defaults?: ProjectLaunchArgument[];
    onSave: (rows: ProjectLaunchArgument[]) => Promise<void>;
};

/** Edits the defaults used when starting Godot editors for projects.
 * @param props - Panel visibility, current preferences and save operation.
 */
export function EditorLaunchSettingsPanel({
    active,
    defaults,
    onSave,
}: EditorLaunchSettingsPanelProps) {
    const { t } = useTranslation(['projects', 'common', 'settings']);
    const [draft, setDraft] =
        useState<ReturnType<typeof createLaunchArgumentRows>>();
    const [saving, setSaving] = useState(false);
    const [saveFailed, setSaveFailed] = useState(false);
    const savedRows = useMemo(
        () => createLaunchArgumentRows(defaults),
        [defaults],
    );
    const rows = draft ?? savedRows;
    const arguments_ = rows.map(({ option, value, enabled }) => ({
        option,
        value,
        enabled,
    }));
    const changed =
        JSON.stringify(arguments_) !==
        JSON.stringify(defaults === undefined ? [] : defaults);
    const invalid = arguments_.some(projectLaunchArgumentError);

    /** Persists the draft and reads the normalised arguments from preferences. */
    async function save() {
        setSaving(true);
        setSaveFailed(false);
        try {
            await onSave(arguments_);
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
                title={t('settings:tabs.editorLaunch')}
                description={t('settings:editorLaunch.description')}
            >
                <ProjectLaunchArguments
                    headingId="settings-default-godot-arguments"
                    t={t}
                    title={t('editProject.launch.arguments.defaultsTitle')}
                    rows={rows}
                    changed={changed}
                    disabled={saving}
                    onChange={setDraft}
                />
                {saveFailed && <p role="alert">{t('common:error')}</p>}
                <div className="flex justify-end">
                    <button
                        type="button"
                        className="btn btn-primary"
                        disabled={!changed || invalid || saving}
                        onClick={() => void save()}
                    >
                        {t('settings:codeEditors.actions.save')}
                    </button>
                </div>
            </SettingsSection>
        </SettingsPanelSection>
    );
}
