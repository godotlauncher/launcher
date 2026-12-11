import type {
    ProjectTagSelection,
    RemoteDiscoveredProject,
} from '@shared/contracts';
import { Code2, FolderSearch } from 'lucide-react';
import type { ReactNode } from 'react';
import { type RefObject, useEffect, useState } from 'react';
import { ProjectEntryTagField } from '../../../components/project-tags/project-entry-tag-field.component';
import { CopyBadge } from '../../../components/ui/copy-badge.component';
import {
    SelectField,
    type SelectFieldOption,
} from '../../../components/ui/select-field.component';
import type { Translate } from '../../../i18n/translation.types';
import type { LocalImportRow } from '../local-import-editor.model';
import type { RemoteProjectCodeEditorChoice } from '../remote-project-import.model';
import { getProjectDirectoryFromFilePath } from '../remote-project-import.model';
import {
    ProjectImportReviewList,
    type ProjectImportReviewListItem,
} from './project-import-review-list.component';

type RemoteProjectReviewProps = {
    downloadMissingEditors: boolean;
    onDownloadMissingEditorsChange: (enabled: boolean) => void;
    tagSelections: Record<string, ProjectTagSelection[]>;
    onTagsChange: (updates: Record<string, ProjectTagSelection[]>) => void;
    importNames: Record<string, string>;
    editorActionIds: Record<string, string>;
    conflicts: Record<string, string | undefined>;
    onNameChange: (file: string, name: string) => void;
    onEditingChange: (editing: boolean) => void;
    onGodotEditorChange: (file: string, editorActionId: string) => void;
    repositoryPath: string;
    headerContent?: ReactNode;
    emptyMessage?: string;
    lockUnavailable?: boolean;
    projects: RemoteDiscoveredProject[];
    rows: LocalImportRow[];
    selectedPaths: Set<string>;
    allSelected: boolean;
    codeEditorChoices: Record<string, RemoteProjectCodeEditorChoice>;
    codeEditorOptions: SelectFieldOption[];
    selectAllRef: RefObject<HTMLInputElement | null>;
    t: Translate;
    onToggleAll: (checked: boolean) => void;
    onToggleProject: (file: string, checked: boolean) => void;
    onCodeEditorChange: (
        file: string,
        choice: RemoteProjectCodeEditorChoice,
    ) => void;
};

/** Reviews remote and scanned projects with fixed context above the shared rows.
 * @param props - Inspected projects, current choices and controlled callbacks.
 */
export function RemoteProjectReview({
    downloadMissingEditors,
    onDownloadMissingEditorsChange,
    tagSelections,
    onTagsChange,
    repositoryPath,
    headerContent,
    emptyMessage,
    lockUnavailable = false,
    projects,
    rows,
    selectedPaths,
    allSelected,
    codeEditorChoices,
    codeEditorOptions,
    editorActionIds,
    selectAllRef,
    t,
    onToggleAll,
    onToggleProject,
    onCodeEditorChange,
    onGodotEditorChange,
    importNames,
    conflicts,
    onNameChange,
    onEditingChange,
}: RemoteProjectReviewProps) {
    const [editingId, setEditingId] = useState<string | null>(null);
    const [draft, setDraft] = useState('');
    useEffect(
        () => () => {
            onEditingChange(false);
        },
        [onEditingChange],
    );
    const rowByPath = new Map(rows.map((row) => [row.projectFilePath, row]));
    const items: ProjectImportReviewListItem[] = projects.flatMap((project) => {
        const row = rowByPath.get(project.projectFilePath);
        if (!row) return [];
        const selected = selectedPaths.has(project.projectFilePath);
        const unavailable =
            lockUnavailable && (!!row.registered || !!row.error);
        const codeEditorValue =
            codeEditorChoices[project.projectFilePath] ?? 'auto';
        return [
            {
                id: project.projectFilePath,
                row,
                disabled: unavailable,
                name: unavailable
                    ? importNames[project.projectFilePath] ||
                      row.name ||
                      project.name
                    : (importNames[project.projectFilePath] ?? row.name),
                selected,
                editorActionId:
                    editorActionIds[project.projectFilePath] ??
                    row.editorActionId,
                conflict: selected
                    ? conflicts[project.projectFilePath]
                    : undefined,
                path: lockUnavailable
                    ? (row.directory ??
                      getProjectDirectoryFromFilePath(project.projectFilePath))
                    : project.relativePath,
                tagSelection: tagSelections[project.projectFilePath] ?? [],
                tagControl: (
                    <ProjectEntryTagField
                        selection={tagSelections[project.projectFilePath] ?? []}
                        disabled={
                            !selected ||
                            unavailable ||
                            !!row.error ||
                            row.registered ||
                            conflicts[project.projectFilePath] === 'folder'
                        }
                        onChange={(tags) =>
                            onTagsChange({ [project.projectFilePath]: tags })
                        }
                    />
                ),
                secondaryControl: (
                    <SelectField
                        id={`selectRemoteProjectCodeEditor-${project.projectFilePath.replace(/[^a-zA-Z0-9_-]/g, '-')}`}
                        testId={`selectRemoteProjectCodeEditor-${projects.indexOf(project)}`}
                        appearance="ghost"
                        startIcon={<Code2 size={16} aria-hidden="true" />}
                        fitOptionContent
                        showSelectedCheck
                        disabled={!selected}
                        ariaLabel={`${project.name}: ${t('editProject.codeEditor.title')}`}
                        value={codeEditorValue}
                        onChange={(value) =>
                            onCodeEditorChange(
                                project.projectFilePath,
                                value as RemoteProjectCodeEditorChoice,
                            )
                        }
                        options={codeEditorOptions.map((option) => ({
                            ...option,
                            selectedLabel: `${t('editProject.codeEditor.title')}: ${option.label}`,
                        }))}
                    />
                ),
            },
        ];
    });

    return (
        <div className="flex h-full min-h-0 flex-col gap-4">
            <div className="shrink-0">
                <h2 className="text-base font-semibold">
                    {t('addProject.remote.review.title')}
                </h2>
                <p className="text-base text-base-content/75">
                    {t('addProject.editorReview.description')}
                </p>
            </div>
            <CopyBadge
                value={repositoryPath}
                label={t('common:buttons.copyPath')}
                copiedLabel={t('common:success')}
                className="shrink-0 self-start"
            />
            {headerContent}
            {projects.length === 0 ? (
                <div
                    role="status"
                    className="flex flex-col items-center gap-3 rounded-md bg-base-content/2 px-4 py-8 text-center text-base text-base-content/75"
                >
                    <FolderSearch
                        size={24}
                        className="text-base-content/60"
                        aria-hidden="true"
                    />
                    <p>{emptyMessage ?? t('addProject.remote.review.empty')}</p>
                </div>
            ) : (
                <div className="flex min-h-0 flex-1 flex-col">
                    <ProjectImportReviewList
                        items={items}
                        downloadMissingEditors={downloadMissingEditors}
                        onDownloadMissingEditorsChange={
                            onDownloadMissingEditorsChange
                        }
                        onTagsChange={onTagsChange}
                        groupByAvailability={lockUnavailable}
                        editingId={editingId}
                        draft={draft}
                        t={t}
                        selectAll={{
                            checked: allSelected,
                            inputRef: selectAllRef,
                            label: t('addProject.remote.review.selectAll'),
                            onChange: onToggleAll,
                        }}
                        onToggle={(file, selected) => {
                            onToggleProject(file, selected);
                            if (editingId === file) {
                                setEditingId(null);
                                onEditingChange(false);
                            }
                        }}
                        onEdit={(file) => {
                            const row = rowByPath.get(file);
                            setDraft(importNames[file] ?? row?.name ?? '');
                            setEditingId(file);
                            onEditingChange(true);
                        }}
                        onDraftChange={setDraft}
                        onSave={(file) => {
                            onNameChange(file, draft.trim());
                            setEditingId(null);
                            onEditingChange(false);
                        }}
                        onCancel={() => {
                            setEditingId(null);
                            onEditingChange(false);
                        }}
                        onEditorChange={onGodotEditorChange}
                    />
                </div>
            )}
        </div>
    );
}
