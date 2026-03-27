"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { Download, FileImage, FileText, Paperclip, Pencil, Plus, Trash2, Upload, X, XCircle } from "lucide-react";
import { apiClient, buildApiUrl } from "@/lib/api-client";
import type { Board, Card, CardAttachment } from "@/lib/types";

const formatStorageSize = (bytes: number): string => {
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} Go`;
  }

  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`;
  }

  if (bytes >= 1024) {
    return `${(bytes / 1024).toFixed(1)} Ko`;
  }

  return `${bytes} o`;
};

const getAttachmentFileUrl = (attachmentId: string): string => {
  return buildApiUrl(`/attachments/${attachmentId}/file`);
};

interface CardModalProps {
  board: Board;
  card: Card;
  onClose: () => void;
  onBoardRefresh: () => Promise<void>;
}

export function CardModal({ board, card, onClose, onBoardRefresh }: CardModalProps) {
  const [title, setTitle] = useState(card.title);
  const [description, setDescription] = useState(card.description ?? "");
  const [dueDate, setDueDate] = useState(card.dueDate ? card.dueDate.slice(0, 10) : "");
  const [newChecklist, setNewChecklist] = useState("");
  const [newLabelName, setNewLabelName] = useState("");
  const [newLabelColor, setNewLabelColor] = useState("#1f6feb");
  const [itemDrafts, setItemDrafts] = useState<Record<string, string>>({});
  const [selectedMemberId, setSelectedMemberId] = useState("");
  const [selectedLabelId, setSelectedLabelId] = useState("");
  const [saving, setSaving] = useState(false);
  const [newNote, setNewNote] = useState("");
  const [noteSaving, setNoteSaving] = useState(false);
  const [noteError, setNoteError] = useState<string | null>(null);
  const [noteInfo, setNoteInfo] = useState<string | null>(null);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editingNoteContent, setEditingNoteContent] = useState("");
  const [selectedMentionAlias, setSelectedMentionAlias] = useState("");
  const [assignmentInfo, setAssignmentInfo] = useState<string | null>(null);
  const [assignmentError, setAssignmentError] = useState<string | null>(null);
  const [uploadingAttachments, setUploadingAttachments] = useState(false);
  const [deletingAttachmentId, setDeletingAttachmentId] = useState<string | null>(null);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [attachmentInfo, setAttachmentInfo] = useState<string | null>(null);

  const assignedIds = useMemo(() => new Set(card.assignees.map((assignee) => assignee.userId)), [card.assignees]);
  const attachedLabelIds = useMemo(() => new Set(card.labels.map((entry) => entry.labelId)), [card.labels]);
  const canManageAttachments = Boolean(board.myPermissions?.canManageCards);
  const attachmentUsagePercent = Math.min(
    (board.attachmentQuota.usedBytes / Math.max(board.attachmentQuota.limitBytes, 1)) * 100,
    100
  );

  const availableMembers = useMemo(
    () => board.members.filter((member) => !assignedIds.has(member.userId)),
    [assignedIds, board.members]
  );

  const availableLabels = useMemo(
    () => board.labels.filter((label) => !attachedLabelIds.has(label.id)),
    [attachedLabelIds, board.labels]
  );
  const mentionCandidates = useMemo(
    () =>
      board.members.map((member) => ({
        userId: member.userId,
        label: member.user.name,
        alias:
          member.user.githubUsername ??
          member.user.email.split("@")[0] ??
          member.user.name.toLowerCase().replace(/\s+/g, "")
      })),
    [board.members]
  );

  useEffect(() => {
    if (!selectedMemberId && availableMembers[0]) {
      setSelectedMemberId(availableMembers[0].userId);
    }
  }, [availableMembers, selectedMemberId]);

  useEffect(() => {
    if (!selectedLabelId && availableLabels[0]) {
      setSelectedLabelId(availableLabels[0].id);
    }
  }, [availableLabels, selectedLabelId]);

  useEffect(() => {
    if (!selectedMentionAlias && mentionCandidates[0]) {
      setSelectedMentionAlias(mentionCandidates[0].alias);
    }
  }, [mentionCandidates, selectedMentionAlias]);

  const saveCardDetails = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      await apiClient.patch(`/cards/${card.id}`, {
        title,
        description,
        dueDate: dueDate ? new Date(`${dueDate}T00:00:00`).toISOString() : null
      });
      await onBoardRefresh();
    } finally {
      setSaving(false);
    }
  };

  const assignMember = async () => {
    if (!selectedMemberId) {
      return;
    }

    setAssignmentInfo(null);
    setAssignmentError(null);
    try {
      const response = await apiClient.post<{
        githubSynced: boolean;
        githubSyncWarning: string | null;
      }>(`/cards/${card.id}/assignees`, { userId: selectedMemberId });
      await onBoardRefresh();

      if (response.githubSynced) {
        setAssignmentInfo("Affectation synchronisee sur GitHub.");
      } else if (response.githubSyncWarning) {
        setAssignmentInfo(`Affectation locale OK. GitHub: ${response.githubSyncWarning}`);
      } else {
        setAssignmentInfo("Affectation mise a jour.");
      }
    } catch (error) {
      setAssignmentError(error instanceof Error ? error.message : "Impossible d'affecter ce membre.");
    }
  };

  const unassignMember = async (userId: string) => {
    setAssignmentInfo(null);
    setAssignmentError(null);
    try {
      const response = await apiClient.delete<{
        success: boolean;
        githubSynced: boolean;
        githubSyncWarning: string | null;
      }>(`/cards/${card.id}/assignees/${userId}`);
      await onBoardRefresh();

      if (response.githubSynced) {
        setAssignmentInfo("Desaffectation synchronisee sur GitHub.");
      } else if (response.githubSyncWarning) {
        setAssignmentInfo(`Desaffectation locale OK. GitHub: ${response.githubSyncWarning}`);
      } else {
        setAssignmentInfo("Desaffectation mise a jour.");
      }
    } catch (error) {
      setAssignmentError(error instanceof Error ? error.message : "Impossible de desaffecter ce membre.");
    }
  };

  const attachExistingLabel = async () => {
    if (!selectedLabelId) {
      return;
    }

    await apiClient.post(`/cards/${card.id}/labels`, { labelId: selectedLabelId });
    await onBoardRefresh();
  };

  const detachLabel = async (labelId: string) => {
    await apiClient.delete(`/cards/${card.id}/labels/${labelId}`);
    await onBoardRefresh();
  };

  const createAndAttachLabel = async () => {
    if (!newLabelName.trim()) {
      return;
    }

    await apiClient.post(`/cards/${card.id}/labels`, {
      name: newLabelName,
      color: newLabelColor
    });

    setNewLabelName("");
    await onBoardRefresh();
  };

  const addChecklist = async () => {
    if (!newChecklist.trim()) {
      return;
    }

    await apiClient.post(`/cards/${card.id}/checklists`, {
      title: newChecklist
    });

    setNewChecklist("");
    await onBoardRefresh();
  };

  const renameChecklist = async (checklistId: string, currentTitle: string) => {
    const nextTitle = window.prompt("Nouveau titre de checklist", currentTitle);
    if (!nextTitle || nextTitle === currentTitle) {
      return;
    }

    await apiClient.patch(`/checklists/${checklistId}`, {
      title: nextTitle
    });
    await onBoardRefresh();
  };

  const deleteChecklist = async (checklistId: string) => {
    await apiClient.delete(`/checklists/${checklistId}`);
    await onBoardRefresh();
  };

  const addChecklistItem = async (checklistId: string) => {
    const draft = itemDrafts[checklistId]?.trim();
    if (!draft) {
      return;
    }

    await apiClient.post(`/checklists/${checklistId}/items`, {
      title: draft
    });

    setItemDrafts((state) => ({ ...state, [checklistId]: "" }));
    await onBoardRefresh();
  };

  const toggleChecklistItem = async (itemId: string, completed: boolean) => {
    await apiClient.patch(`/checklist-items/${itemId}`, {
      completed: !completed
    });
    await onBoardRefresh();
  };

  const deleteChecklistItem = async (itemId: string) => {
    await apiClient.delete(`/checklist-items/${itemId}`);
    await onBoardRefresh();
  };

  const addNote = async (event: FormEvent) => {
    event.preventDefault();
    if (!newNote.trim()) {
      return;
    }

    setNoteSaving(true);
    setNoteError(null);
    setNoteInfo(null);
    try {
      const response = await apiClient.post<{
        githubSynced: boolean;
        githubSyncWarning: string | null;
      }>(`/cards/${card.id}/notes`, {
        content: newNote
      });

      setNewNote("");
      await onBoardRefresh();

      if (response.githubSynced) {
        setNoteInfo("Note ajoutee et envoyee sur GitHub.");
      } else if (response.githubSyncWarning) {
        setNoteInfo(`Note ajoutee. GitHub: ${response.githubSyncWarning}`);
      } else {
        setNoteInfo("Note ajoutee.");
      }
    } catch (error) {
      setNoteError(error instanceof Error ? error.message : "Impossible d'ajouter la note.");
    } finally {
      setNoteSaving(false);
    }
  };

  const saveEditedNote = async (noteId: string) => {
    if (!editingNoteContent.trim()) {
      return;
    }

    setNoteSaving(true);
    setNoteError(null);
    setNoteInfo(null);
    try {
      const response = await apiClient.patch<{
        githubSynced: boolean;
        githubSyncWarning: string | null;
      }>(`/notes/${noteId}`, {
        content: editingNoteContent
      });

      setEditingNoteId(null);
      setEditingNoteContent("");
      await onBoardRefresh();

      if (response.githubSynced) {
        setNoteInfo("Note modifiee et mise a jour sur GitHub.");
      } else if (response.githubSyncWarning) {
        setNoteInfo(`Note modifiee. GitHub: ${response.githubSyncWarning}`);
      } else {
        setNoteInfo("Note modifiee.");
      }
    } catch (error) {
      setNoteError(error instanceof Error ? error.message : "Impossible de modifier la note.");
    } finally {
      setNoteSaving(false);
    }
  };

  const deleteNote = async (noteId: string) => {
    if (!window.confirm("Supprimer cette note ?")) {
      return;
    }

    setNoteSaving(true);
    setNoteError(null);
    setNoteInfo(null);
    try {
      const response = await apiClient.delete<{
        success: boolean;
        githubSynced: boolean;
        githubSyncWarning: string | null;
      }>(`/notes/${noteId}`);

      await onBoardRefresh();

      if (response.githubSynced) {
        setNoteInfo("Note supprimee ici et sur GitHub.");
      } else if (response.githubSyncWarning) {
        setNoteInfo(`Note supprimee. GitHub: ${response.githubSyncWarning}`);
      } else {
        setNoteInfo("Note supprimee.");
      }
    } catch (error) {
      setNoteError(error instanceof Error ? error.message : "Impossible de supprimer la note.");
    } finally {
      setNoteSaving(false);
    }
  };

  const appendMentionToNewNote = () => {
    if (!selectedMentionAlias) {
      return;
    }

    setNewNote((value) => `${value}${value.trim().length > 0 ? " " : ""}@${selectedMentionAlias} `);
  };

  const appendMentionToEditedNote = () => {
    if (!selectedMentionAlias) {
      return;
    }

    setEditingNoteContent((value) => `${value}${value.trim().length > 0 ? " " : ""}@${selectedMentionAlias} `);
  };

  const resolveAttachmentOwner = (attachment: CardAttachment) => {
    return board.members.find((member) => member.userId === attachment.createdById)?.user.name ?? "Membre";
  };

  const uploadAttachments = async (files: FileList | null) => {
    if (!files || files.length === 0 || !canManageAttachments) {
      return;
    }

    setUploadingAttachments(true);
    setAttachmentError(null);
    setAttachmentInfo(null);

    let uploadedCount = 0;

    try {
      for (const file of Array.from(files)) {
        const formData = new FormData();
        formData.append("file", file);
        await apiClient.post(`/cards/${card.id}/attachments`, formData);
        uploadedCount += 1;
      }

      await onBoardRefresh();
      setAttachmentInfo(uploadedCount > 1 ? `${uploadedCount} fichiers ajoutes.` : "Piece jointe ajoutee.");
    } catch (error) {
      if (uploadedCount > 0) {
        await onBoardRefresh();
        setAttachmentInfo(`${uploadedCount} fichier(x) ajoute(s) avant l'erreur.`);
      }

      setAttachmentError(error instanceof Error ? error.message : "Impossible d'ajouter cette piece jointe.");
    } finally {
      setUploadingAttachments(false);
    }
  };

  const deleteAttachment = async (attachmentId: string) => {
    if (!canManageAttachments) {
      return;
    }

    if (!window.confirm("Supprimer cette piece jointe ?")) {
      return;
    }

    setDeletingAttachmentId(attachmentId);
    setAttachmentError(null);
    setAttachmentInfo(null);
    try {
      await apiClient.delete(`/cards/${card.id}/attachments/${attachmentId}`);
      await onBoardRefresh();
      setAttachmentInfo("Piece jointe supprimee.");
    } catch (error) {
      setAttachmentError(error instanceof Error ? error.message : "Impossible de supprimer cette piece jointe.");
    } finally {
      setDeletingAttachmentId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/55 p-4 backdrop-blur-sm">
      <div className="surface-panel mx-auto max-h-[95vh] w-full max-w-5xl overflow-auto rounded-[1.7rem] p-5 md:p-6">
        <div className="mb-5 flex items-center justify-between border-b border-slate-200 pb-4">
          <div>
            <p className="text-xs uppercase tracking-[0.15em] text-slate-500">Edition carte</p>
            <h3 className="text-2xl font-bold text-gradient">Detail de la carte</h3>
            <p className="mt-1 text-sm muted-copy">Mets a jour les infos, membres, tags et checklists de cette carte.</p>
          </div>
          <button className="secondary-btn p-1.5 text-slate-500" onClick={onClose} type="button">
            <X size={18} />
          </button>
        </div>

        <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
          <div className="space-y-4">
            <section className="surface-muted rounded-2xl p-4">
              <form className="space-y-3" onSubmit={saveCardDetails}>
                <input className="soft-input" onChange={(event) => setTitle(event.target.value)} required value={title} />
                <textarea
                  className="soft-input h-32 resize-none"
                  onChange={(event) => setDescription(event.target.value)}
                  placeholder="Description"
                  value={description}
                />
                <label className="block text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">
                  Date limite
                  <input className="soft-input mt-1" onChange={(event) => setDueDate(event.target.value)} type="date" value={dueDate} />
                </label>
                <button className="primary-btn px-4 py-2 text-sm" disabled={saving} type="submit">
                  {saving ? "Sauvegarde..." : "Enregistrer"}
                </button>
              </form>
            </section>

            <section className="surface-muted rounded-2xl p-4">
              <h4 className="text-xs font-semibold uppercase tracking-[0.15em] text-slate-500">Notes</h4>
              <p className="mt-1 text-xs text-slate-500">
                Mentionne un membre avec <span className="font-semibold">@alias</span> (nom, email ou pseudo GitHub).
              </p>
              <div className="mt-3 space-y-2">
                {card.notes.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-slate-300 bg-white/70 px-3 py-2 text-xs text-slate-500">
                    Aucune note pour le moment.
                  </p>
                ) : null}

                {card.notes.map((note) => (
                  <article className="rounded-xl border border-slate-300 bg-white/90 px-3 py-2" key={note.id}>
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-slate-700">
                        {note.author.name}{" "}
                        {note.source === "GITHUB" ? (
                          <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-sky-700">
                            GitHub
                          </span>
                        ) : null}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        {new Date(note.createdAt).toLocaleString("fr-FR")}
                      </p>
                    </div>

                    {editingNoteId === note.id ? (
                      <div className="mt-2 space-y-2">
                        <textarea
                          className="soft-input h-24 resize-none"
                          maxLength={4000}
                          onChange={(event) => setEditingNoteContent(event.target.value)}
                          value={editingNoteContent}
                        />
                        <div className="flex flex-wrap gap-2">
                          <select className="soft-input max-w-[14rem]" onChange={(event) => setSelectedMentionAlias(event.target.value)} value={selectedMentionAlias}>
                            {mentionCandidates.map((member) => (
                              <option key={member.userId} value={member.alias}>
                                @{member.alias} ({member.label})
                              </option>
                            ))}
                          </select>
                          <button className="secondary-btn px-3 py-2 text-xs" onClick={appendMentionToEditedNote} type="button">
                            Ajouter @mention
                          </button>
                          <button className="primary-btn px-3 py-2 text-xs" disabled={noteSaving} onClick={() => void saveEditedNote(note.id)} type="button">
                            Enregistrer
                          </button>
                          <button
                            className="secondary-btn px-3 py-2 text-xs"
                            onClick={() => {
                              setEditingNoteId(null);
                              setEditingNoteContent("");
                            }}
                            type="button"
                          >
                            Annuler
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <p className="mt-1 whitespace-pre-wrap text-sm text-slate-700">{note.content}</p>
                        <div className="mt-2 flex items-center gap-2">
                          <button
                            className="secondary-btn inline-flex items-center gap-1 px-2 py-1 text-xs"
                            onClick={() => {
                              setEditingNoteId(note.id);
                              setEditingNoteContent(note.content);
                            }}
                            type="button"
                          >
                            <Pencil size={12} /> Editer
                          </button>
                          <button className="secondary-btn inline-flex items-center gap-1 px-2 py-1 text-xs" onClick={() => void deleteNote(note.id)} type="button">
                            <Trash2 size={12} /> Supprimer
                          </button>
                        </div>
                      </>
                    )}
                  </article>
                ))}
              </div>

              <form className="mt-3 space-y-2" onSubmit={addNote}>
                <textarea
                  className="soft-input h-24 resize-none"
                  maxLength={4000}
                  onChange={(event) => setNewNote(event.target.value)}
                  placeholder="Ajouter une note de contexte, decision ou suivi..."
                  value={newNote}
                />
                <div className="flex flex-wrap gap-2">
                  <select className="soft-input max-w-[14rem]" onChange={(event) => setSelectedMentionAlias(event.target.value)} value={selectedMentionAlias}>
                    {mentionCandidates.map((member) => (
                      <option key={member.userId} value={member.alias}>
                        @{member.alias} ({member.label})
                      </option>
                    ))}
                  </select>
                  <button className="secondary-btn px-3 py-2 text-xs" onClick={appendMentionToNewNote} type="button">
                    Ajouter @mention
                  </button>
                  <button className="secondary-btn px-3 py-2 text-sm" disabled={noteSaving} type="submit">
                    {noteSaving ? "Ajout..." : "Ajouter la note"}
                  </button>
                </div>
              </form>

              {noteError ? <p className="mt-2 text-xs font-semibold text-rose-600">{noteError}</p> : null}
              {noteInfo ? <p className="mt-2 text-xs font-semibold text-slate-700">{noteInfo}</p> : null}
            </section>

            <section className="surface-muted rounded-2xl p-4">
              <h4 className="text-xs font-semibold uppercase tracking-[0.15em] text-slate-500">Checklists</h4>
              <div className="mt-3 space-y-3">
                {card.checklists.map((checklist) => (
                  <article className="rounded-xl border border-slate-300 bg-white/90 p-3" key={checklist.id}>
                    <div className="mb-2 flex items-center justify-between">
                      <button className="text-sm font-semibold text-slate-800" onClick={() => void renameChecklist(checklist.id, checklist.title)} type="button">
                        {checklist.title}
                      </button>
                      <button className="text-xs font-medium text-rose-600" onClick={() => void deleteChecklist(checklist.id)} type="button">
                        Supprimer
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      {checklist.items.map((item) => (
                        <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-2 py-1.5" key={item.id}>
                          <label className="inline-flex items-center gap-2 text-sm text-slate-700">
                            <input checked={item.completed} onChange={() => void toggleChecklistItem(item.id, item.completed)} type="checkbox" />
                            <span className={item.completed ? "line-through text-slate-400" : ""}>{item.title}</span>
                          </label>

                          <button className="text-xs text-rose-600" onClick={() => void deleteChecklistItem(item.id)} type="button">
                            Retirer
                          </button>
                        </div>
                      ))}
                    </div>

                    <div className="mt-2 flex gap-2">
                      <input
                        className="soft-input text-xs"
                        onChange={(event) =>
                          setItemDrafts((state) => ({
                            ...state,
                            [checklist.id]: event.target.value
                          }))
                        }
                        placeholder="Nouvel item"
                        value={itemDrafts[checklist.id] ?? ""}
                      />
                      <button className="secondary-btn px-3 py-2 text-xs" onClick={() => void addChecklistItem(checklist.id)} type="button">
                        Ajouter
                      </button>
                    </div>
                  </article>
                ))}

                <div className="flex gap-2">
                  <input className="soft-input" onChange={(event) => setNewChecklist(event.target.value)} placeholder="Nouvelle checklist" value={newChecklist} />
                  <button className="secondary-btn inline-flex items-center gap-1 px-3 py-2 text-sm" onClick={() => void addChecklist()} type="button">
                    <Plus size={14} /> Ajouter
                  </button>
                </div>
              </div>
            </section>
          </div>

          <div className="space-y-4">
            <section className="surface-muted rounded-2xl p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h4 className="text-xs font-semibold uppercase tracking-[0.15em] text-slate-500">Pieces jointes</h4>
                  <p className="mt-1 text-xs text-slate-500">
                    Images et fichiers de la carte. Quota board: {formatStorageSize(board.attachmentQuota.usedBytes)} /{" "}
                    {formatStorageSize(board.attachmentQuota.limitBytes)} ({board.attachmentQuota.plan})
                  </p>
                </div>
                <span className="badge-pill">{card.attachments.length} fichier(s)</span>
              </div>

              <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-200">
                <div className="h-full rounded-full bg-sky-500" style={{ width: `${attachmentUsagePercent}%` }} />
              </div>

              {canManageAttachments ? (
                <label className="secondary-btn mt-3 inline-flex cursor-pointer items-center gap-2 px-3 py-2 text-sm">
                  <Upload size={14} />
                  {uploadingAttachments ? "Envoi en cours..." : "Ajouter des fichiers"}
                  <input
                    className="hidden"
                    multiple
                    onChange={(event) => {
                      const input = event.target;
                      void uploadAttachments(input.files).finally(() => {
                        input.value = "";
                      });
                    }}
                    type="file"
                  />
                </label>
              ) : (
                <p className="mt-3 text-xs text-slate-500">Permission requise: gestion des cartes.</p>
              )}

              {attachmentError ? <p className="mt-2 text-xs font-semibold text-rose-600">{attachmentError}</p> : null}
              {attachmentInfo ? <p className="mt-2 text-xs font-semibold text-slate-700">{attachmentInfo}</p> : null}

              <div className="mt-3 space-y-2">
                {card.attachments.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-slate-300 bg-white/70 px-3 py-2 text-xs text-slate-500">
                    Aucune piece jointe pour cette carte.
                  </p>
                ) : null}

                {card.attachments.map((attachment) => (
                  <article className="rounded-xl border border-slate-300 bg-white/90 p-3" key={attachment.id}>
                    <div className="flex gap-3">
                      {attachment.isImage ? (
                        <>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            alt={attachment.fileName}
                            className="h-16 w-16 rounded-xl border border-slate-200 object-cover"
                            src={getAttachmentFileUrl(attachment.id)}
                          />
                        </>
                      ) : (
                        <div className="grid h-16 w-16 place-items-center rounded-xl border border-slate-200 bg-slate-50 text-slate-500">
                          {attachment.mimeType.toLowerCase().startsWith("image/") ? (
                            <FileImage size={24} />
                          ) : (
                            <FileText size={24} />
                          )}
                        </div>
                      )}

                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-slate-800">{attachment.fileName}</p>
                            <p className="mt-0.5 text-[11px] text-slate-500">
                              <Paperclip className="mr-1 inline-block" size={12} />
                              {formatStorageSize(attachment.sizeBytes)} · Ajoute par {resolveAttachmentOwner(attachment)}
                            </p>
                            <p className="text-[11px] text-slate-400">
                              {new Date(attachment.createdAt).toLocaleString("fr-FR")}
                            </p>
                          </div>

                          {canManageAttachments ? (
                            <button
                              className="secondary-btn shrink-0 px-2 py-1 text-[11px]"
                              disabled={deletingAttachmentId === attachment.id}
                              onClick={() => void deleteAttachment(attachment.id)}
                              type="button"
                            >
                              {deletingAttachmentId === attachment.id ? "Suppression..." : "Retirer"}
                            </button>
                          ) : null}
                        </div>

                        <div className="mt-2 flex flex-wrap gap-2">
                          <a
                            className="secondary-btn inline-flex items-center gap-1 px-2 py-1 text-xs"
                            href={getAttachmentFileUrl(attachment.id)}
                            rel="noreferrer"
                            target="_blank"
                          >
                            <Download size={12} /> Ouvrir
                          </a>
                        </div>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            </section>

            <section className="surface-muted rounded-2xl p-4">
              <h4 className="text-xs font-semibold uppercase tracking-[0.15em] text-slate-500">Affecter un membre</h4>

              <div className="mt-3 flex flex-wrap gap-2">
                {card.assignees.length === 0 ? <p className="text-xs text-slate-500">Aucun membre assigne.</p> : null}
                {card.assignees.map((assignee) => (
                  <span
                    className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700"
                    key={assignee.userId}
                  >
                    {assignee.user.name}
                    <button className="text-emerald-700/80 transition hover:text-rose-600" onClick={() => void unassignMember(assignee.userId)} type="button">
                      <XCircle size={13} />
                    </button>
                  </span>
                ))}
              </div>

              <div className="mt-3 flex gap-2">
                <select className="soft-input" onChange={(event) => setSelectedMemberId(event.target.value)} value={selectedMemberId}>
                  <option value="">Selectionner un membre</option>
                  {availableMembers.map((member) => (
                    <option key={member.userId} value={member.userId}>
                      {member.user.name}
                    </option>
                  ))}
                </select>
                <button className="primary-btn px-3 py-2 text-sm" onClick={() => void assignMember()} type="button">
                  Assigner
                </button>
              </div>

              {assignmentError ? <p className="mt-2 text-xs font-semibold text-rose-600">{assignmentError}</p> : null}
              {assignmentInfo ? <p className="mt-2 text-xs font-semibold text-slate-700">{assignmentInfo}</p> : null}
            </section>

            <section className="surface-muted rounded-2xl p-4">
              <h4 className="text-xs font-semibold uppercase tracking-[0.15em] text-slate-500">Tags de la carte</h4>

              <div className="mt-3 flex flex-wrap gap-2">
                {card.labels.length === 0 ? <p className="text-xs text-slate-500">Aucun tag attache.</p> : null}
                {card.labels.map(({ label }) => (
                  <span
                    className="inline-flex items-center gap-1 rounded-full border border-white/40 px-3 py-1 text-xs font-semibold text-white"
                    key={label.id}
                    style={{ backgroundColor: label.color }}
                  >
                    {label.name}
                    <button className="text-white/85 transition hover:text-rose-100" onClick={() => void detachLabel(label.id)} type="button">
                      <XCircle size={13} />
                    </button>
                  </span>
                ))}
              </div>

              <div className="mt-3 flex gap-2">
                <select className="soft-input" onChange={(event) => setSelectedLabelId(event.target.value)} value={selectedLabelId}>
                  <option value="">Attacher un tag existant</option>
                  {availableLabels.map((label) => (
                    <option key={label.id} value={label.id}>
                      {label.name}
                    </option>
                  ))}
                </select>
                <button className="secondary-btn px-3 py-2 text-sm" onClick={() => void attachExistingLabel()} type="button">
                  Attacher
                </button>
              </div>

              <div className="mt-3 grid gap-2 md:grid-cols-[2fr_1fr_auto]">
                <input className="soft-input" onChange={(event) => setNewLabelName(event.target.value)} placeholder="Creer un nouveau tag" value={newLabelName} />
                <input className="h-10 w-full rounded-xl border border-slate-300 px-2" onChange={(event) => setNewLabelColor(event.target.value)} type="color" value={newLabelColor} />
                <button className="primary-btn inline-flex items-center justify-center gap-1 px-3 py-2 text-sm" onClick={() => void createAndAttachLabel()} type="button">
                  <Plus size={14} /> Creer
                </button>
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
