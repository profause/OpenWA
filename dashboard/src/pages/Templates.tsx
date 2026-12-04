import { useEffect, useMemo, useRef, useState } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { AlertCircle, Copy, FileText, Loader2, Plus, Search, Trash2 } from 'lucide-react';
import { type MessageTemplate, type TemplatePayload } from '../services/api';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { useRole } from '../hooks/useRole';
import { useToast } from '../hooks/useToast';
import {
  useCreateTemplateMutation,
  useDeleteTemplateMutation,
  useSessionsQuery,
  useTemplatesQuery,
  useUpdateTemplateMutation,
} from '../hooks/queries';
import { PageHeader } from '../components/PageHeader';
import { Modal } from '../components/Modal';
import { copyToClipboard } from '../utils/clipboard';
import { captionLength } from '../utils/bulkMedia';
import { extractPlaceholders, PLACEHOLDER_PATTERN } from '../utils/templatePlaceholders';
import './Templates.css';

type TemplateKind = 'text' | 'list' | 'buttons';

type TemplateFormRow = { id: string; title: string; description: string };
type TemplateFormSection = { title: string; rows: TemplateFormRow[] };
type TemplateFormButton = { id: string; body: string };

type TemplateForm = {
  name: string;
  type: TemplateKind;
  header: string;
  body: string;
  footer: string;
  /** `list` only: the label of the button that opens the list. */
  buttonText: string;
  /** `list` only. */
  sections: TemplateFormSection[];
  /** `buttons` only. */
  buttons: TemplateFormButton[];
};

const emptyRow = (): TemplateFormRow => ({ id: '', title: '', description: '' });
const emptySection = (): TemplateFormSection => ({ title: '', rows: [emptyRow()] });
const emptyButton = (): TemplateFormButton => ({ id: '', body: '' });

const emptyForm = (type: TemplateKind = 'text'): TemplateForm => ({
  name: '',
  type,
  header: '',
  body: '',
  footer: '',
  buttonText: '',
  sections: type === 'list' ? [emptySection()] : [],
  buttons: type === 'buttons' ? [emptyButton()] : [],
});

/** Only the fields the chosen type uses: the gateway refuses a template carrying another type's fields. */
function toPayload(form: TemplateForm): TemplatePayload {
  const common = {
    name: form.name.trim(),
    type: form.type,
    header: form.header.trim() || null,
    body: form.body.trim(),
    footer: form.footer.trim() || null,
  };
  if (form.type === 'list') {
    return {
      ...common,
      buttonText: form.buttonText.trim(),
      sections: form.sections.map(section => ({
        ...(section.title.trim() ? { title: section.title.trim() } : {}),
        rows: section.rows.map(row => ({
          ...(row.id.trim() ? { id: row.id.trim() } : {}),
          title: row.title.trim(),
          ...(row.description.trim() ? { description: row.description.trim() } : {}),
        })),
      })),
    };
  }
  if (form.type === 'buttons') {
    return {
      ...common,
      buttons: form.buttons.map(button => ({
        ...(button.id.trim() ? { id: button.id.trim() } : {}),
        body: button.body.trim(),
      })),
    };
  }
  return common;
}

/** Load a stored template into the editor; an older gateway's row has no `type` and is text. */
function formFromTemplate(template: MessageTemplate): TemplateForm {
  const type: TemplateKind = template.type === 'list' || template.type === 'buttons' ? template.type : 'text';
  return {
    name: template.name,
    type,
    header: template.header || '',
    body: template.body,
    footer: template.footer || '',
    buttonText: template.buttonText || '',
    sections: (template.sections ?? []).map(section => ({
      title: section.title || '',
      rows: (section.rows ?? []).map(row => ({
        id: row.id || '',
        title: row.title,
        description: row.description || '',
      })),
    })),
    buttons: (template.buttons ?? []).map(button => ({ id: button.id || '', body: button.body })),
  };
}

// The gateway's limits (template.dto.ts / template.service.ts), past which it answers a bare "Bad Request"
// naming no field. The name is counted in code points, the other fields the way class-validator's MaxLength
// counts them; the interactive limits are whatsapp-web.js/WhatsApp's.
const NAME_MAX_LENGTH = 100;
const BODY_MAX_LENGTH = 4096;
const HEADER_FOOTER_MAX_LENGTH = 1024;
const INTERACTIVE_TITLE_MAX_LENGTH = 60;
const INTERACTIVE_FOOTER_MAX_LENGTH = 60;
const LIST_BUTTON_TEXT_MAX_LENGTH = 20;
const SECTION_TITLE_MAX_LENGTH = 24;
const ROW_TITLE_MAX_LENGTH = 24;
const ROW_DESCRIPTION_MAX_LENGTH = 72;
const ID_MAX_LENGTH = 200;
const SECTIONS_MAX = 10;
const ROWS_TOTAL_MAX = 10;
const BUTTONS_MAX = 3;
const BUTTON_BODY_MAX_LENGTH = 20;

// A preview value the operator gave for this placeholder. The gateway fills only own properties, so a placeholder named
// like an inherited member (constructor, toString, __proto__) must not read that member.
const ownValue = (values: Record<string, string>, key: string): string | undefined =>
  Object.hasOwn(values, key) ? values[key] : undefined;

/**
 * Everything the gateway would refuse, in the operator's words, so Save can say why it is off. Length overflows are
 * reported under their own field instead, by the caller's limit hints.
 */
function formProblems(form: TemplateForm, t: TFunction): string[] {
  const problems: string[] = [];
  if (form.type === 'text') return problems;

  if ([...form.header.trim()].length > INTERACTIVE_TITLE_MAX_LENGTH) {
    problems.push(t('templates.errors.interactiveTitleTooLong', { max: INTERACTIVE_TITLE_MAX_LENGTH }));
  }
  if ([...form.footer.trim()].length > INTERACTIVE_FOOTER_MAX_LENGTH) {
    problems.push(t('templates.errors.interactiveFooterTooLong', { max: INTERACTIVE_FOOTER_MAX_LENGTH }));
  }

  if (form.type === 'list') {
    if (!form.buttonText.trim()) problems.push(t('templates.errors.listNeedsButtonText'));
    if (form.sections.length === 0) problems.push(t('templates.errors.listNeedsSection'));
    if (form.sections.some(section => section.rows.length === 0)) {
      problems.push(t('templates.errors.listSectionNeedsRow'));
    }
    if (form.sections.some(section => section.rows.some(row => !row.title.trim()))) {
      problems.push(t('templates.errors.listRowNeedsTitle'));
    }
    if (form.sections.length > 1 && form.sections.some(section => !section.title.trim())) {
      problems.push(t('templates.errors.listSectionNeedsTitle'));
    }
    const rows = form.sections.reduce((count, section) => count + section.rows.length, 0);
    if (rows > ROWS_TOTAL_MAX) problems.push(t('templates.errors.listTooManyRows', { max: ROWS_TOTAL_MAX }));
  }

  if (form.type === 'buttons') {
    if (form.buttons.length === 0) problems.push(t('templates.errors.buttonsNeedsButton'));
    if (form.buttons.length > BUTTONS_MAX) problems.push(t('templates.errors.buttonsTooMany', { max: BUTTONS_MAX }));
    if (form.buttons.some(button => !button.body.trim())) problems.push(t('templates.errors.buttonNeedsBody'));
  }

  return problems;
}

/** Fill `{{variables}}` in a rendered part; an unfilled placeholder stays as written, as the gateway leaves it. */
function fillPlaceholders(text: string, values: Record<string, string>): string {
  return text.replace(
    PLACEHOLDER_PATTERN,
    (match, doubleKey: string | undefined, singleKey: string | undefined) =>
      ownValue(values, doubleKey ?? singleKey!) || match,
  );
}

function renderPreview(template: TemplateForm, values: Record<string, string>) {
  // An unfilled placeholder stays as written, as the gateway leaves it.
  return fillPlaceholders([template.header, template.body, template.footer].filter(Boolean).join('\n\n'), values);
}

export function Templates() {
  const { t } = useTranslation();
  useDocumentTitle(t('templates.title'));
  const { canWrite } = useRole();
  const { data: sessions = [], isLoading: loadingSessions, error: sessionsError } = useSessionsQuery();
  // A failed read is not "no sessions": the gateway may simply be restarting. A failed background refetch keeps
  // the cached list, so only a read that never produced one counts.
  const sessionsFailed = !!sessionsError && sessions.length === 0;
  const [selectedSessionId, setSelectedSessionId] = useState('');
  const [form, setForm] = useState<TemplateForm>(emptyForm);
  // The draft on screen now, read by a save that resolves after the operator may have moved on.
  const formRef = useRef(form);
  useEffect(() => {
    formRef.current = form;
  }, [form]);
  // Bumped whenever the editor starts another draft (new, opened or session switched), unlike edits to the same one.
  const draftRef = useRef(0);
  const [editingTemplate, setEditingTemplate] = useState<MessageTemplate | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MessageTemplate | null>(null);
  const toast = useToast();
  const [previewValues, setPreviewValues] = useState<Record<string, string>>({});
  const [searchTerm, setSearchTerm] = useState('');

  // The template list route is OPERATOR-only and the gateway records every refusal as a failed authentication,
  // so a key that cannot write is not sent it.
  const {
    data: templates = [],
    isLoading: loadingTemplates,
    error: templatesError,
  } = useTemplatesQuery(selectedSessionId, canWrite && !!selectedSessionId);
  const createMutation = useCreateTemplateMutation();
  const updateMutation = useUpdateTemplateMutation();
  const deleteMutation = useDeleteTemplateMutation();

  const selectedSession = sessions.find(session => session.id === selectedSessionId);
  // Only the fields the chosen type sends: a value left over from another type is neither rendered nor previewed.
  const placeholderSource = useMemo(
    () => ({
      header: form.header,
      body: form.body,
      footer: form.footer,
      ...(form.type === 'list' ? { buttonText: form.buttonText, sections: form.sections } : {}),
      ...(form.type === 'buttons' ? { buttons: form.buttons } : {}),
    }),
    [form],
  );
  const placeholders = useMemo(() => extractPlaceholders(placeholderSource), [placeholderSource]);
  const preview = useMemo(() => renderPreview(form, previewValues), [form, previewValues]);
  const previewList = useMemo(
    () =>
      form.type === 'list'
        ? {
            buttonText: fillPlaceholders(form.buttonText, previewValues),
            sections: form.sections.map(section => ({
              title: fillPlaceholders(section.title, previewValues),
              rows: section.rows
                .filter(row => row.title.trim() || row.description.trim())
                .map(row => ({
                  title: fillPlaceholders(row.title, previewValues),
                  description: fillPlaceholders(row.description, previewValues),
                })),
            })),
          }
        : null,
    [form, previewValues],
  );
  const previewButtons = useMemo(
    () =>
      form.type === 'buttons'
        ? form.buttons.map(button => fillPlaceholders(button.body, previewValues)).filter(Boolean)
        : [],
    [form, previewValues],
  );
  const filteredTemplates = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    if (!query) return templates;
    return templates.filter(template =>
      [template.name, template.header, template.body, template.footer, t(`templates.types.${template.type ?? 'text'}`)]
        .filter(Boolean)
        .some(value => value!.toLowerCase().includes(query)),
    );
  }, [searchTerm, t, templates]);
  const isSaving = createMutation.isPending || updateMutation.isPending;
  // Measured on what a save sends (trimmed), each with its gateway limit. An interactive template's header is the
  // message title and its footer is short, so both take the smaller interactive limit.
  const sent = toPayload(form);
  const titleMax = form.type === 'text' ? HEADER_FOOTER_MAX_LENGTH : INTERACTIVE_TITLE_MAX_LENGTH;
  const footerMax = form.type === 'text' ? HEADER_FOOTER_MAX_LENGTH : INTERACTIVE_FOOTER_MAX_LENGTH;
  const limits = {
    name: [[...sent.name].length, NAME_MAX_LENGTH],
    header: [captionLength(sent.header ?? ''), titleMax],
    body: [captionLength(sent.body), BODY_MAX_LENGTH],
    footer: [captionLength(sent.footer ?? ''), footerMax],
  } as const;
  const totalRows = form.type === 'list' ? form.sections.reduce((count, section) => count + section.rows.length, 0) : 0;
  // Over-limit payload fields are named under their own input; this only stops the save.
  const overLimit =
    Object.values(limits).some(([count, max]) => count > max) ||
    (form.type === 'list' &&
      (captionLength(form.buttonText.trim()) > LIST_BUTTON_TEXT_MAX_LENGTH ||
        form.sections.some(
          section =>
            captionLength(section.title.trim()) > SECTION_TITLE_MAX_LENGTH ||
            section.rows.some(
              row =>
                captionLength(row.title.trim()) > ROW_TITLE_MAX_LENGTH ||
                captionLength(row.description.trim()) > ROW_DESCRIPTION_MAX_LENGTH ||
                captionLength(row.id.trim()) > ID_MAX_LENGTH,
            ),
        ))) ||
    (form.type === 'buttons' &&
      form.buttons.some(
        button =>
          captionLength(button.body.trim()) > BUTTON_BODY_MAX_LENGTH || captionLength(button.id.trim()) > ID_MAX_LENGTH,
      ));
  const problems = useMemo(() => formProblems(form, t), [form, t]);
  const limitHint = ([count, max]: readonly [number, number]) => (
    <span className="field-error" role="status">
      {count > max ? t('common.fieldTooLong', { max, count }) : ''}
    </span>
  );
  // The row whose update is in flight: the list shows its pre-save values until the update settles, and
  // reopening it then would load them into the editor to be saved back. Every other row is current.
  const updatingId = updateMutation.isPending ? updateMutation.variables?.id : undefined;

  // Select the first session, and again once the selected one is gone (deleted elsewhere): a stale id
  // matches no option, so the select would show another session while every read and write still
  // went to the deleted one.
  useEffect(() => {
    if (sessions.some(session => session.id === selectedSessionId)) return;
    const next = sessions[0]?.id ?? '';
    if (next === selectedSessionId) return;
    setSelectedSessionId(next);
    draftRef.current += 1;
    setForm(emptyForm());
    setEditingTemplate(null);
    setPreviewValues({});
  }, [selectedSessionId, sessions]);

  useEffect(() => {
    // Built as own entries: an assignment to `__proto__` would set the prototype instead of a value.
    setPreviewValues(current => Object.fromEntries(placeholders.map(({ key }) => [key, ownValue(current, key) || ''])));
  }, [placeholders]);

  const resetForm = () => {
    draftRef.current += 1;
    setForm(emptyForm());
    setEditingTemplate(null);
    setPreviewValues({});
  };

  const openEdit = (template: MessageTemplate) => {
    draftRef.current += 1;
    setEditingTemplate(template);
    setForm(formFromTemplate(template));
    // An explicit smooth ignores the CSS scroll-behavior, so the preference is asked for here.
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
  };

  // Switching type keeps what the operator already typed for the others (it is simply not sent), and seeds a
  // blank payload for a type that has never had one so its editor is not empty.
  const changeType = (type: TemplateKind) => {
    setForm(current => ({
      ...current,
      type,
      sections: type === 'list' && current.sections.length === 0 ? [emptySection()] : current.sections,
      buttons: type === 'buttons' && current.buttons.length === 0 ? [emptyButton()] : current.buttons,
    }));
  };

  const updateSection = (index: number, patch: Partial<TemplateFormSection>) => {
    setForm(current => ({
      ...current,
      sections: current.sections.map((section, at) => (at === index ? { ...section, ...patch } : section)),
    }));
  };

  const updateRow = (sectionIndex: number, rowIndex: number, patch: Partial<TemplateFormRow>) => {
    setForm(current => ({
      ...current,
      sections: current.sections.map((section, at) =>
        at === sectionIndex
          ? { ...section, rows: section.rows.map((row, i) => (i === rowIndex ? { ...row, ...patch } : row)) }
          : section,
      ),
    }));
  };

  const updateButton = (index: number, patch: Partial<TemplateFormButton>) => {
    setForm(current => ({
      ...current,
      buttons: current.buttons.map((button, at) => (at === index ? { ...button, ...patch } : button)),
    }));
  };

  const handleSave = async () => {
    if (!selectedSessionId || !form.name.trim() || !form.body.trim() || problems.length > 0) return;
    const savedForm = form;
    const draft = draftRef.current;

    try {
      let saved: MessageTemplate;
      if (editingTemplate) {
        saved = await updateMutation.mutateAsync({
          sessionId: selectedSessionId,
          id: editingTemplate.id,
          data: toPayload(form),
        });
        toast.success(t('templates.toasts.updated'));
      } else {
        saved = await createMutation.mutateAsync({
          sessionId: selectedSessionId,
          data: toPayload(form),
        });
        toast.success(t('templates.toasts.created'));
      }
      // Edits typed into this draft while the save was in flight stay on screen; point them at the saved
      // row so the next save updates it (a second create would fail the unique name check) and the
      // editor header reflects the stored name.
      if (draftRef.current === draft && formRef.current !== savedForm) setEditingTemplate(saved);
      // Every edit, template switch and session switch replaces the form object, so a save that
      // resolves after any of them must leave the newer draft alone.
      if (formRef.current === savedForm) resetForm();
    } catch (err) {
      toast.error(
        t(editingTemplate ? 'templates.toasts.updateFailed' : 'templates.toasts.createFailed', {
          message: err instanceof Error ? err.message : t('common.unknownError'),
        }),
      );
    }
  };

  const handleDelete = async () => {
    if (!selectedSessionId || !deleteTarget) return;
    const draft = draftRef.current;
    try {
      await deleteMutation.mutateAsync({ sessionId: selectedSessionId, id: deleteTarget.id });
      toast.success(t('templates.toasts.deleted'));
      if (draftRef.current === draft && editingTemplate?.id === deleteTarget.id) resetForm();
      setDeleteTarget(current => (current === deleteTarget ? null : current));
    } catch (err) {
      toast.error(
        t('templates.toasts.deleteFailed', {
          message: err instanceof Error ? err.message : t('common.unknownError'),
        }),
      );
    }
  };

  const copyName = async (name: string) => {
    if (await copyToClipboard(name)) {
      toast.success(t('templates.toasts.copied'));
    } else toast.error(t('common.copyFailed'));
  };

  if (loadingSessions) {
    return (
      <div className="templates-page templates-loading">
        <Loader2 className="animate-spin" size={32} />
      </div>
    );
  }

  return (
    <div className="templates-page">
      <PageHeader
        title={t('templates.title')}
        subtitle={t('templates.subtitle')}
        actions={
          <select
            className="templates-session-select"
            aria-label={t('templates.sessionSelect')}
            value={selectedSessionId}
            onChange={event => {
              setSelectedSessionId(event.target.value);
              resetForm();
            }}
          >
            {sessions.length === 0 && (
              <option value="">{t(sessionsFailed ? 'dashboard.loadError' : 'templates.noSessions')}</option>
            )}
            {sessions.map(session => (
              <option key={session.id} value={session.id}>
                {session.name}
              </option>
            ))}
          </select>
        }
      />

      {sessionsFailed ? (
        <div className="templates-empty-page" role="alert">
          <AlertCircle size={48} strokeWidth={1} />
          <h3>{t('dashboard.loadError')}</h3>
          <p>{sessionsError.message}</p>
        </div>
      ) : sessions.length === 0 ? (
        <div className="templates-empty-page">
          <FileText size={48} strokeWidth={1} />
          <h3>{t('templates.empty.noSessionsTitle')}</h3>
          <p>{t('templates.empty.noSessionsDesc')}</p>
        </div>
      ) : (
        <div className="templates-workspace">
          <aside className="templates-library">
            <div className="templates-library-header">
              <div>
                <h2>{t('templates.savedTitle')}</h2>
                <span>{t('templates.count', { count: templates.length })}</span>
              </div>
              <button className="btn-primary templates-new-btn" onClick={resetForm} disabled={!canWrite}>
                <Plus size={16} />
                {t('templates.newTemplate')}
              </button>
            </div>

            <div className="templates-search">
              <Search size={16} />
              <input
                type="text"
                value={searchTerm}
                onChange={event => setSearchTerm(event.target.value)}
                placeholder={t('common.search')}
              />
            </div>

            {/* No session selected yet means the first-session effect has not run: the read is still to start. */}
            {loadingTemplates || !selectedSessionId ? (
              <div className="templates-loading-inline">
                <Loader2 className="animate-spin" size={24} />
              </div>
            ) : (templatesError || !canWrite) && templates.length === 0 ? (
              // A failed read is not an empty library: a key below operator is refused here (the route is
              // OPERATOR-only, so it is never sent), and a gateway error would otherwise read as "no templates
              // saved". The 403 branch stays for a key whose role the page took for a writer's.
              <div className="templates-empty-list" role="alert">
                <AlertCircle size={40} strokeWidth={1} />
                {!canWrite || (templatesError as { status?: number } | null)?.status === 403 ? (
                  <>
                    <h3>{t('templates.empty.forbiddenTitle')}</h3>
                    <p>{t('templates.empty.forbiddenDesc')}</p>
                  </>
                ) : (
                  <>
                    <h3>{t('templates.empty.loadErrorTitle')}</h3>
                    <p>{templatesError?.message}</p>
                  </>
                )}
              </div>
            ) : templates.length === 0 ? (
              <div className="templates-empty-list">
                <FileText size={40} strokeWidth={1} />
                <h3>{t('templates.empty.title')}</h3>
                <p>{t('templates.empty.description')}</p>
              </div>
            ) : filteredTemplates.length === 0 ? (
              <div className="templates-empty-list compact">
                <Search size={32} strokeWidth={1.5} />
                <h3>{t('templates.empty.noMatch', 'No templates match your search.')}</h3>
              </div>
            ) : (
              <div className="template-list" role="list">
                {filteredTemplates.map(template => {
                  const templatePlaceholders = extractPlaceholders(template);
                  const isSelected = editingTemplate?.id === template.id;
                  return (
                    <div
                      key={template.id}
                      className={`template-list-row ${canWrite ? 'deletable' : ''}`}
                      role="listitem"
                    >
                      <button
                        className={`template-list-item ${isSelected ? 'selected' : ''}`}
                        aria-current={isSelected ? 'true' : undefined}
                        onClick={() => openEdit(template)}
                        disabled={template.id === updatingId}
                        type="button"
                      >
                        <span className="template-list-heading">
                          <span className="template-list-title">{template.name}</span>
                          <span className="template-list-type">{t(`templates.types.${template.type ?? 'text'}`)}</span>
                        </span>
                        <span className="template-list-body">{template.body}</span>
                        <span className="template-list-meta">
                          {templatePlaceholders.length > 0
                            ? templatePlaceholders.map(({ token }) => token).join(' ')
                            : t('templates.noPlaceholders')}
                        </span>
                      </button>
                      {canWrite && (
                        <button
                          className="icon-btn danger template-list-delete"
                          title={t('common.delete')}
                          aria-label={t('common.delete')}
                          onClick={() => setDeleteTarget({ ...template })}
                          type="button"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </aside>

          <section className="template-editor">
            <div className="template-editor-header">
              <div>
                <h2>{editingTemplate ? t('templates.editTitle') : t('templates.createTitle')}</h2>
                <p>{selectedSession ? t('templates.sessionHint', { name: selectedSession.name }) : ''}</p>
              </div>
              <div className="template-header-actions">
                {editingTemplate && (
                  <button
                    className="icon-btn"
                    title={t('templates.actions.copyName')}
                    onClick={() => void copyName(editingTemplate.name)}
                    type="button"
                  >
                    <Copy size={16} />
                  </button>
                )}
                {editingTemplate && canWrite && (
                  <button
                    className="icon-btn danger"
                    title={t('common.delete')}
                    onClick={() => setDeleteTarget({ ...editingTemplate })}
                    type="button"
                  >
                    <Trash2 size={16} />
                  </button>
                )}
              </div>
            </div>

            <div className="template-form">
              <div className="form-group">
                <label htmlFor="tpl-1">{t('common.name')}</label>
                <input
                  type="text"
                  id="tpl-1"
                  value={form.name}
                  onChange={event => setForm({ ...form, name: event.target.value })}
                  placeholder={t('templates.namePlaceholder')}
                  disabled={!canWrite}
                />
                {limitHint(limits.name)}
              </div>

              <div className="form-group">
                <span className="template-field-label" id="tpl-type-label">
                  {t('templates.type')}
                </span>
                <div className="template-type-toggle" role="group" aria-labelledby="tpl-type-label">
                  {(['text', 'list', 'buttons'] as const).map(kind => (
                    <button
                      key={kind}
                      type="button"
                      className={form.type === kind ? 'active' : ''}
                      aria-pressed={form.type === kind}
                      onClick={() => changeType(kind)}
                      disabled={!canWrite}
                    >
                      {t(`templates.types.${kind}`)}
                    </button>
                  ))}
                </div>
                <p className="template-type-hint">{t(`templates.typeHints.${form.type}`)}</p>
              </div>

              <div className="template-message-fields">
                <div className="form-group">
                  <label htmlFor="tpl-2">{t(form.type === 'text' ? 'templates.header' : 'templates.titleField')}</label>
                  <input
                    type="text"
                    id="tpl-2"
                    value={form.header}
                    onChange={event => setForm({ ...form, header: event.target.value })}
                    placeholder={t(form.type === 'text' ? 'templates.headerPlaceholder' : 'templates.titlePlaceholder')}
                    disabled={!canWrite}
                  />
                  {limitHint(limits.header)}
                </div>

                <div className="form-group body-field">
                  <label htmlFor="tpl-3">{t('templates.body')}</label>
                  <textarea
                    id="tpl-3"
                    value={form.body}
                    onChange={event => setForm({ ...form, body: event.target.value })}
                    placeholder={t('templates.bodyPlaceholder')}
                    rows={10}
                    disabled={!canWrite}
                  />
                  {limitHint(limits.body)}
                </div>

                <div className="form-group">
                  <label htmlFor="tpl-4">{t('templates.footer')}</label>
                  <input
                    type="text"
                    id="tpl-4"
                    value={form.footer}
                    onChange={event => setForm({ ...form, footer: event.target.value })}
                    placeholder={t('templates.footerPlaceholder')}
                    disabled={!canWrite}
                  />
                  {limitHint(limits.footer)}
                </div>
              </div>

              {form.type === 'list' && (
                <div className="template-interactive">
                  <div className="form-group">
                    <label htmlFor="tpl-list-button">{t('templates.listButton')}</label>
                    <input
                      type="text"
                      id="tpl-list-button"
                      value={form.buttonText}
                      onChange={event => setForm({ ...form, buttonText: event.target.value })}
                      placeholder={t('templates.listButtonPlaceholder')}
                      disabled={!canWrite}
                    />
                    {limitHint([captionLength(form.buttonText.trim()), LIST_BUTTON_TEXT_MAX_LENGTH])}
                  </div>

                  <div className="template-section-heading">
                    <span>{t('templates.sections')}</span>
                    <button
                      className="btn-secondary template-add-btn"
                      onClick={() => setForm({ ...form, sections: [...form.sections, emptySection()] })}
                      disabled={!canWrite || form.sections.length >= SECTIONS_MAX}
                      type="button"
                    >
                      <Plus size={14} />
                      {t('templates.addSection')}
                    </button>
                  </div>

                  {form.sections.map((section, sectionIndex) => (
                    <div className="template-section-card" key={sectionIndex}>
                      <div className="template-section-card-header">
                        <div className="form-group">
                          <label htmlFor={`tpl-section-${sectionIndex}`}>{t('templates.sectionTitle')}</label>
                          <input
                            type="text"
                            id={`tpl-section-${sectionIndex}`}
                            value={section.title}
                            onChange={event => updateSection(sectionIndex, { title: event.target.value })}
                            placeholder={t('templates.sectionTitlePlaceholder')}
                            disabled={!canWrite}
                          />
                          {limitHint([captionLength(section.title.trim()), SECTION_TITLE_MAX_LENGTH])}
                        </div>
                        <button
                          className="icon-btn danger"
                          title={t('templates.removeSection')}
                          aria-label={t('templates.removeSection')}
                          onClick={() =>
                            setForm({ ...form, sections: form.sections.filter((_, at) => at !== sectionIndex) })
                          }
                          disabled={!canWrite}
                          type="button"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>

                      {section.rows.map((row, rowIndex) => (
                        <div className="template-row" key={rowIndex}>
                          <div className="template-row-fields">
                            <div className="form-group">
                              <label htmlFor={`tpl-row-title-${sectionIndex}-${rowIndex}`}>
                                {t('templates.rowTitle')}
                              </label>
                              <input
                                type="text"
                                id={`tpl-row-title-${sectionIndex}-${rowIndex}`}
                                value={row.title}
                                onChange={event => updateRow(sectionIndex, rowIndex, { title: event.target.value })}
                                placeholder={t('templates.rowTitlePlaceholder')}
                                disabled={!canWrite}
                              />
                              {limitHint([captionLength(row.title.trim()), ROW_TITLE_MAX_LENGTH])}
                            </div>
                            <div className="form-group">
                              <label htmlFor={`tpl-row-desc-${sectionIndex}-${rowIndex}`}>
                                {t('templates.rowDescription')}
                              </label>
                              <input
                                type="text"
                                id={`tpl-row-desc-${sectionIndex}-${rowIndex}`}
                                value={row.description}
                                onChange={event =>
                                  updateRow(sectionIndex, rowIndex, { description: event.target.value })
                                }
                                placeholder={t('templates.rowDescriptionPlaceholder')}
                                disabled={!canWrite}
                              />
                              {limitHint([captionLength(row.description.trim()), ROW_DESCRIPTION_MAX_LENGTH])}
                            </div>
                            <div className="form-group">
                              <label htmlFor={`tpl-row-id-${sectionIndex}-${rowIndex}`}>{t('templates.rowId')}</label>
                              <input
                                type="text"
                                id={`tpl-row-id-${sectionIndex}-${rowIndex}`}
                                value={row.id}
                                onChange={event => updateRow(sectionIndex, rowIndex, { id: event.target.value })}
                                placeholder={t('templates.idPlaceholder')}
                                disabled={!canWrite}
                              />
                              {limitHint([captionLength(row.id.trim()), ID_MAX_LENGTH])}
                            </div>
                          </div>
                          <button
                            className="icon-btn danger"
                            title={t('templates.removeRow')}
                            aria-label={t('templates.removeRow')}
                            onClick={() =>
                              updateSection(sectionIndex, {
                                rows: section.rows.filter((_, at) => at !== rowIndex),
                              })
                            }
                            disabled={!canWrite}
                            type="button"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      ))}

                      <button
                        className="btn-secondary template-add-btn"
                        onClick={() => updateSection(sectionIndex, { rows: [...section.rows, emptyRow()] })}
                        disabled={!canWrite || totalRows >= ROWS_TOTAL_MAX}
                        type="button"
                      >
                        <Plus size={14} />
                        {t('templates.addRow')}
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {form.type === 'buttons' && (
                <div className="template-interactive">
                  <div className="template-section-heading">
                    <span>{t('templates.buttons')}</span>
                    <button
                      className="btn-secondary template-add-btn"
                      onClick={() => setForm({ ...form, buttons: [...form.buttons, emptyButton()] })}
                      disabled={!canWrite || form.buttons.length >= BUTTONS_MAX}
                      type="button"
                    >
                      <Plus size={14} />
                      {t('templates.addButton')}
                    </button>
                  </div>

                  {form.buttons.map((button, index) => (
                    <div className="template-row" key={index}>
                      <div className="template-row-fields">
                        <div className="form-group">
                          <label htmlFor={`tpl-button-body-${index}`}>{t('templates.buttonLabel')}</label>
                          <input
                            type="text"
                            id={`tpl-button-body-${index}`}
                            value={button.body}
                            onChange={event => updateButton(index, { body: event.target.value })}
                            placeholder={t('templates.buttonPlaceholder')}
                            disabled={!canWrite}
                          />
                          {limitHint([captionLength(button.body.trim()), BUTTON_BODY_MAX_LENGTH])}
                        </div>
                        <div className="form-group">
                          <label htmlFor={`tpl-button-id-${index}`}>{t('templates.buttonId')}</label>
                          <input
                            type="text"
                            id={`tpl-button-id-${index}`}
                            value={button.id}
                            onChange={event => updateButton(index, { id: event.target.value })}
                            placeholder={t('templates.idPlaceholder')}
                            disabled={!canWrite}
                          />
                          {limitHint([captionLength(button.id.trim()), ID_MAX_LENGTH])}
                        </div>
                      </div>
                      <button
                        className="icon-btn danger"
                        title={t('templates.removeButton')}
                        aria-label={t('templates.removeButton')}
                        onClick={() => setForm({ ...form, buttons: form.buttons.filter((_, at) => at !== index) })}
                        disabled={!canWrite}
                        type="button"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {problems.length > 0 && (
                <div className="template-form-problems" role="alert">
                  <p>{t('templates.errors.title')}</p>
                  <ul>
                    {problems.map(problem => (
                      <li key={problem}>{problem}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="template-editor-actions">
                <button className="btn-secondary" onClick={resetForm} disabled={isSaving} type="button">
                  {t('common.cancel')}
                </button>
                <button
                  className="btn-primary"
                  onClick={handleSave}
                  disabled={
                    !canWrite ||
                    isSaving ||
                    !selectedSessionId ||
                    !form.name.trim() ||
                    !form.body.trim() ||
                    overLimit ||
                    problems.length > 0
                  }
                  type="button"
                >
                  {isSaving ? <Loader2 size={18} className="animate-spin" /> : <Plus size={18} />}
                  {canWrite
                    ? t(editingTemplate ? 'templates.saveChanges' : 'templates.createTemplate')
                    : t('templates.viewOnly')}
                </button>
              </div>
            </div>
          </section>

          <aside className="template-preview">
            <div className="template-preview-header">
              <h2>{t('templates.previewTitle')}</h2>
              <span>{placeholders.length}</span>
            </div>
            <div className="template-preview-message">
              <pre>{preview || t('templates.previewEmpty')}</pre>
              {previewList && (
                <div className="template-preview-interactive">
                  <span className="template-preview-button">{previewList.buttonText || t('templates.listButton')}</span>
                  <div className="template-preview-sections">
                    {previewList.sections.map((section, index) => (
                      <div className="template-preview-section" key={index}>
                        {section.title && <span className="template-preview-section-title">{section.title}</span>}
                        {section.rows.map((row, rowIndex) => (
                          <div className="template-preview-row" key={rowIndex}>
                            <span>{row.title || t('templates.rowTitle')}</span>
                            {row.description && <small>{row.description}</small>}
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {previewButtons.length > 0 && (
                <div className="template-preview-interactive template-preview-buttons">
                  {previewButtons.map((label, index) => (
                    <span className="template-preview-button" key={index}>
                      {label}
                    </span>
                  ))}
                </div>
              )}
            </div>
            <div className="template-variable-panel">
              {placeholders.length > 0 ? (
                <div className="placeholder-list">
                  {placeholders.map(({ key, token }) => (
                    <label key={key}>
                      <span>{token}</span>
                      <input
                        type="text"
                        value={ownValue(previewValues, key) || ''}
                        onChange={event => setPreviewValues({ ...previewValues, [key]: event.target.value })}
                        placeholder={t('templates.previewValuePlaceholder')}
                      />
                    </label>
                  ))}
                </div>
              ) : (
                <p className="template-muted">{t('templates.noPlaceholders')}</p>
              )}
            </div>
          </aside>
        </div>
      )}

      {deleteTarget && (
        <Modal
          open
          onClose={() => setDeleteTarget(null)}
          title={t('templates.deleteTitle')}
          className="modal-sm"
          closeLabel={t('common.close')}
          footer={
            <>
              <button className="btn-secondary" onClick={() => setDeleteTarget(null)}>
                {t('common.cancel')}
              </button>
              <button className="btn-danger" onClick={handleDelete} disabled={deleteMutation.isPending}>
                {deleteMutation.isPending ? <Loader2 size={18} className="animate-spin" /> : <Trash2 size={18} />}
                {t('common.delete')}
              </button>
            </>
          }
        >
          <p>{t('templates.deleteConfirm', { name: deleteTarget.name })}</p>
        </Modal>
      )}
    </div>
  );
}
