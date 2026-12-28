import type {
    GitIdentitySettings,
    ProjectGitIdentityPreset,
    ToolIntegrationSummary,
} from '@shared/contracts';
import logger from 'electron-log';
import { RotateCw } from 'lucide-react';
import type React from 'react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ContentDivider } from '../../components/ui/content-divider.component';
import { CopyBadge } from '../../components/ui/copy-badge.component';
import { Drawer } from '../../components/ui/drawer/drawer.component';
import { StatusBadge } from '../../components/ui/status-badge.component';
import { Switch } from '../../components/ui/switch.component';
import { TextField } from '../../components/ui/text-field.component';
import { useGit } from '../../hooks/git.hook';
import {
    createGitIdentitySettingsForm,
    type GitIdentityForm,
    type GitIdentitySettingsForm,
    normalizeGitIdentityForm,
    normalizeProjectGitIdentityPresetForm,
    type ProjectGitIdentityPresetForm,
} from './git-identity-settings/git-identity-settings.model';

type GitToolSettingsDrawerProps = {
    tool: ToolIntegrationSummary | null;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onRescan: (toolId: string) => Promise<boolean>;
};

type SaveTarget = 'global' | 'preset' | null;

/**
 * Focused Git installation and identity settings drawer.
 * @param props - Git summary, drawer state and rescan action.
 */
export const GitToolSettingsDrawer: React.FC<GitToolSettingsDrawerProps> = ({
    tool,
    open,
    onOpenChange,
    onRescan,
}) => {
    const { t } = useTranslation(['settings', 'common']);
    const {
        getIdentitySettings,
        saveGlobalIdentity,
        saveProjectIdentityPreset,
    } = useGit();
    const available = tool?.status === 'available';
    const [settings, setSettings] = useState<GitIdentitySettings | null>(null);
    const [form, setForm] = useState<GitIdentitySettingsForm | null>(null);
    const [loading, setLoading] = useState(false);
    const [loadError, setLoadError] = useState(false);
    const [saveTarget, setSaveTarget] = useState<SaveTarget>(null);
    const [globalError, setGlobalError] = useState<string | null>(null);
    const [presetError, setPresetError] = useState<string | null>(null);
    const [rescanning, setRescanning] = useState(false);
    const [rescanError, setRescanError] = useState(false);

    useEffect(() => {
        if (!open || tool?.id !== 'git') {
            setSettings(null);
            setForm(null);
            setLoadError(false);
            return;
        }

        let disposed = false;
        const load = async () => {
            setLoading(true);
            setLoadError(false);
            setGlobalError(null);
            setPresetError(null);
            try {
                const loaded = await getIdentitySettings();
                if (!disposed) {
                    setSettings(loaded);
                    setForm((current) => {
                        if (!current)
                            return createGitIdentitySettingsForm(loaded);
                        // A rescan can restore global Git access while the
                        // independent project preset has unsaved edits.
                        return available
                            ? {
                                  ...current,
                                  globalIdentity: loaded.globalIdentity,
                              }
                            : current;
                    });
                }
            } catch {
                logger.error('Failed to load Git identity settings');
                if (!disposed) {
                    setLoadError(true);
                }
            } finally {
                if (!disposed) {
                    setLoading(false);
                }
            }
        };

        void load();
        return () => {
            disposed = true;
        };
    }, [available, getIdentitySettings, open, tool?.id]);

    const updateGlobalForm = (update: Partial<GitIdentityForm>) => {
        setForm((current) =>
            current
                ? {
                      ...current,
                      globalIdentity: {
                          ...current.globalIdentity,
                          ...update,
                      },
                  }
                : current,
        );
        setGlobalError(null);
    };

    const updatePresetForm = (
        update: Partial<ProjectGitIdentityPresetForm>,
    ) => {
        setForm((current) =>
            current
                ? {
                      ...current,
                      projectPreset: {
                          ...current.projectPreset,
                          ...update,
                      },
                  }
                : current,
        );
        setPresetError(null);
    };

    const handleSaveGlobal = async () => {
        if (!form || saveTarget) {
            return;
        }
        const identity = normalizeGitIdentityForm(form.globalIdentity);
        if (!identity) {
            setGlobalError(t('tools.git.identity.errors.required'));
            return;
        }

        setSaveTarget('global');
        setGlobalError(null);
        try {
            const result = await saveGlobalIdentity(identity);
            setSettings((current) =>
                current
                    ? { ...current, globalIdentity: result.identity }
                    : current,
            );
            updateGlobalForm(result.identity);
            if (!result.success) {
                setGlobalError(t('tools.git.identity.errors.saveGlobal'));
            }
        } catch {
            logger.error('Failed to save global Git identity');
            setGlobalError(t('tools.git.identity.errors.saveGlobal'));
        } finally {
            setSaveTarget(null);
        }
    };

    const applyStoredPreset = (preset: ProjectGitIdentityPreset | null) => {
        setSettings((current) =>
            current ? { ...current, projectPreset: preset } : current,
        );
        setForm((current) =>
            current
                ? {
                      ...current,
                      projectPreset: preset
                          ? { ...preset }
                          : {
                                name: '',
                                email: '',
                                useForNewRepositories: false,
                            },
                  }
                : current,
        );
    };

    const savePreset = async (preset: ProjectGitIdentityPreset | null) => {
        setSaveTarget('preset');
        setPresetError(null);
        try {
            const result = await saveProjectIdentityPreset(preset);
            applyStoredPreset(result.preset);
            if (!result.success) {
                setPresetError(t('tools.git.identity.errors.savePreset'));
            }
        } catch {
            logger.error('Failed to save Git project identity preset');
            setPresetError(t('tools.git.identity.errors.savePreset'));
        } finally {
            setSaveTarget(null);
        }
    };

    const handleSavePreset = async () => {
        if (!form || saveTarget) {
            return;
        }
        const preset = normalizeProjectGitIdentityPresetForm(
            form.projectPreset,
        );
        if (!preset) {
            setPresetError(t('tools.git.identity.errors.required'));
            return;
        }
        await savePreset(preset);
    };

    const handleRescan = async () => {
        if (!tool || rescanning) {
            return;
        }
        setRescanning(true);
        setRescanError(false);
        try {
            setRescanError(!(await onRescan(tool.id)));
        } catch {
            logger.error('Failed to rescan Git integration');
            setRescanError(true);
        } finally {
            setRescanning(false);
        }
    };

    const unsupported =
        tool?.status === 'outdated' || tool?.status === 'unknown-version';
    const disabled = loading || Boolean(saveTarget);
    const statusKey = tool
        ? `tools.status.${tool.status === 'unchecked' ? 'unknown' : tool.status}`
        : 'tools.status.unknown';

    return (
        <Drawer
            open={open && tool?.id === 'git'}
            onOpenChange={onOpenChange}
            closeOnBackdrop={!saveTarget}
            closeOnEscape={!saveTarget}
            side="right"
            ariaLabel={t('tools.git.drawer.title')}
            width={560}
            panelClassName="max-w-[100vw]"
        >
            <Drawer.Header className="items-center">
                <Drawer.Title className="text-lg font-semibold">
                    {t('tools.git.drawer.title')}
                </Drawer.Title>
                <Drawer.CloseButton
                    className="btn-sm"
                    disabled={Boolean(saveTarget)}
                />
            </Drawer.Header>
            <Drawer.Body className="flex flex-col gap-[8px] text-base">
                <section className="flex flex-col gap-[12px]">
                    <div className="flex items-start justify-between gap-4">
                        <div className="flex flex-col gap-[4px]">
                            <h3 className="font-semibold">
                                {t('tools.git.installation.title')}
                            </h3>
                            <p className="text-base-content/75">
                                {t('tools.git.installation.description')}
                            </p>
                        </div>
                        <button
                            type="button"
                            className="btn btn-sm btn-ghost shrink-0 text-base"
                            onClick={() => void handleRescan()}
                            disabled={rescanning || Boolean(saveTarget)}
                        >
                            {rescanning ? (
                                <span className="loading loading-spinner loading-xs" />
                            ) : (
                                <RotateCw size={15} aria-hidden="true" />
                            )}
                            {rescanning
                                ? t('tools.actions.scanning')
                                : t('tools.actions.rescan')}
                        </button>
                    </div>
                    <div className="flex flex-col gap-[4px] bg-base-200/60 p-4">
                        {rescanError && (
                            <p className="text-error" role="alert">
                                {t('tools.errors.rescan')}
                            </p>
                        )}
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-base text-base-content/75">
                                {tool?.version || t('tools.status.unknown')}
                            </span>
                            <StatusBadge
                                tone={
                                    available
                                        ? 'success'
                                        : unsupported
                                          ? 'warning'
                                          : 'neutral'
                                }
                            >
                                {t(statusKey)}
                            </StatusBadge>
                        </div>
                        {tool?.executablePath ? (
                            <CopyBadge
                                value={tool.executablePath}
                                label={t('common:buttons.copyPath')}
                                copiedLabel={t('common:success')}
                                className="-ml-3 self-start"
                            />
                        ) : (
                            <span className="text-base-content/75">
                                {t('tools.status.unknownPath')}
                            </span>
                        )}
                    </div>
                </section>

                <ContentDivider />

                {loading && (
                    <div className="flex items-center gap-2" role="status">
                        <span className="loading loading-spinner loading-sm" />
                        {t('tools.git.identity.loading')}
                    </div>
                )}
                {!loading && loadError && (
                    <p className="text-error" role="alert">
                        {t('tools.git.identity.errors.load')}
                    </p>
                )}

                {!loading && !loadError && form && settings && (
                    <>
                        <section className="flex flex-col gap-[12px]">
                            <div className="flex flex-col gap-[4px]">
                                <h3 className="font-semibold">
                                    {t('tools.git.identity.global.title')}
                                </h3>
                                <p className="text-base-content/75">
                                    {t('tools.git.identity.global.description')}
                                </p>
                            </div>
                            {!available && (
                                <p className="text-[color:var(--color-warning-readable)]">
                                    {unsupported
                                        ? t('tools.minimumVersion', {
                                              tool: tool.displayName,
                                              version: tool.minimumVersion,
                                          })
                                        : t(
                                              'tools.git.identity.global.unavailable',
                                          )}
                                </p>
                            )}
                            {globalError && (
                                <p className="text-error" role="alert">
                                    {globalError}
                                </p>
                            )}
                            <TextField
                                id="globalGitIdentityName"
                                label={t('tools.git.identity.name')}
                                help={t('tools.git.identity.global.nameHelp')}
                                value={form.globalIdentity.name}
                                onChange={(name) => updateGlobalForm({ name })}
                                disabled={disabled || !available}
                            />
                            <TextField
                                id="globalGitIdentityEmail"
                                label={t('tools.git.identity.email')}
                                help={t('tools.git.identity.global.emailHelp')}
                                value={form.globalIdentity.email}
                                onChange={(email) =>
                                    updateGlobalForm({ email })
                                }
                                disabled={disabled || !available}
                            />
                            <button
                                type="button"
                                className="btn btn-primary self-end text-base"
                                disabled={disabled || !available}
                                onClick={() => void handleSaveGlobal()}
                            >
                                {saveTarget === 'global' && (
                                    <span className="loading loading-spinner loading-xs" />
                                )}
                                {saveTarget === 'global'
                                    ? t('tools.git.identity.actions.saving')
                                    : t(
                                          'tools.git.identity.actions.saveGlobal',
                                      )}
                            </button>
                        </section>

                        <ContentDivider />

                        <section className="flex flex-col gap-[12px]">
                            <div className="flex flex-col gap-[4px]">
                                <h3 className="font-semibold">
                                    {t('tools.git.identity.preset.title')}
                                </h3>
                                <p className="text-base-content/75">
                                    {t('tools.git.identity.preset.description')}
                                </p>
                            </div>
                            {presetError && (
                                <p className="text-error" role="alert">
                                    {presetError}
                                </p>
                            )}
                            <TextField
                                id="projectGitIdentityName"
                                label={t('tools.git.identity.name')}
                                help={t('tools.git.identity.preset.nameHelp')}
                                value={form.projectPreset.name}
                                onChange={(name) => updatePresetForm({ name })}
                                disabled={disabled}
                            />
                            <TextField
                                id="projectGitIdentityEmail"
                                label={t('tools.git.identity.email')}
                                help={t('tools.git.identity.preset.emailHelp')}
                                value={form.projectPreset.email}
                                onChange={(email) =>
                                    updatePresetForm({ email })
                                }
                                disabled={disabled}
                            />
                            <label
                                htmlFor="gitIdentityUseForNewRepositories"
                                className="flex items-start justify-between gap-4 bg-base-200/60 p-4"
                            >
                                <span>
                                    <span className="block font-semibold">
                                        {t(
                                            'tools.git.identity.preset.automaticTitle',
                                        )}
                                    </span>
                                    <span className="mt-[4px] block text-base-content/75">
                                        {t(
                                            'tools.git.identity.preset.automaticDescription',
                                        )}
                                    </span>
                                </span>
                                <span className="flex h-5 shrink-0 items-center">
                                    <Switch
                                        id="gitIdentityUseForNewRepositories"
                                        checked={
                                            form.projectPreset
                                                .useForNewRepositories
                                        }
                                        onChange={(event) =>
                                            updatePresetForm({
                                                useForNewRepositories:
                                                    event.currentTarget.checked,
                                            })
                                        }
                                        disabled={disabled}
                                    />
                                </span>
                            </label>
                            <div className="flex justify-end gap-2">
                                <button
                                    type="button"
                                    className="btn btn-ghost text-base"
                                    disabled={
                                        disabled || !settings.projectPreset
                                    }
                                    onClick={() => void savePreset(null)}
                                >
                                    {t(
                                        'tools.git.identity.actions.clearPreset',
                                    )}
                                </button>
                                <button
                                    type="button"
                                    className="btn btn-primary text-base"
                                    disabled={disabled}
                                    onClick={() => void handleSavePreset()}
                                >
                                    {saveTarget === 'preset' && (
                                        <span className="loading loading-spinner loading-xs" />
                                    )}
                                    {saveTarget === 'preset'
                                        ? t('tools.git.identity.actions.saving')
                                        : t(
                                              'tools.git.identity.actions.savePreset',
                                          )}
                                </button>
                            </div>
                        </section>
                    </>
                )}
            </Drawer.Body>
            <Drawer.Footer>
                <button
                    type="button"
                    className="btn btn-ghost text-base"
                    onClick={() => onOpenChange(false)}
                    disabled={Boolean(saveTarget)}
                >
                    {t('common:buttons.cancel')}
                </button>
            </Drawer.Footer>
        </Drawer>
    );
};
