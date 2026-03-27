"use client";

import {
  DndContext,
  DragOverlay,
  type DragOverEvent,
  type DragStartEvent,
  PointerSensor,
  closestCenter,
  type DragEndEvent,
  useSensor,
  useSensors
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  horizontalListSortingStrategy,
  useSortable,
  verticalListSortingStrategy
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { CalendarDays, ChevronLeft, ChevronRight, GripVertical, Plus, Trash2 } from "lucide-react";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import clsx from "clsx";
import { apiClient } from "@/lib/api-client";
import type { Board, BoardList, Card } from "@/lib/types";

interface KanbanBoardProps {
  board: Board;
  filteredCardIds: Set<string> | null;
  onBoardUpdate: (board: Board) => void;
  onCardClick: (cardId: string) => void;
}

interface CardLocation {
  listIndex: number;
  cardIndex: number;
}

const normalizeBoard = (board: Board): Board => ({
  ...board,
  lists: [...board.lists]
    .sort((a, b) => a.position - b.position)
    .map((list) => ({
      ...list,
      cards: [...list.cards].sort((a, b) => a.position - b.position)
    }))
});

const findCardLocation = (lists: BoardList[], cardId: string): CardLocation | null => {
  for (let listIndex = 0; listIndex < lists.length; listIndex += 1) {
    const cardIndex = lists[listIndex].cards.findIndex((card) => card.id === cardId);
    if (cardIndex !== -1) {
      return { listIndex, cardIndex };
    }
  }
  return null;
};

const parseDnDId = (id: string): { type: "list" | "card"; entityId: string } => {
  const [type, entityId] = id.split(":");
  return { type: type as "list" | "card", entityId };
};

const getNextCardPosition = (cards: Card[], targetIndex: number): number => {
  if (cards.length <= 1) {
    return 1024;
  }

  if (targetIndex === 0) {
    return Math.max(cards[1].position / 2, 1);
  }

  if (targetIndex >= cards.length - 1) {
    return cards[cards.length - 2].position + 1024;
  }

  return (cards[targetIndex - 1].position + cards[targetIndex + 1].position) / 2;
};

const cloneLists = (lists: BoardList[]): BoardList[] =>
  lists.map((list) => ({
    ...list,
    cards: [...list.cards]
  }));

const dueDateFormatter = new Intl.DateTimeFormat("fr-FR");

const SortableColumn = memo(function SortableColumn({
  list,
  visibleCards,
  cardDraft,
  isFirst,
  isLast,
  onDraftChange,
  onAddCard,
  onMoveLeft,
  onMoveRight,
  onRenameList,
  onDeleteList,
  onCardClick
}: {
  list: BoardList;
  visibleCards: Card[];
  cardDraft: string;
  isFirst: boolean;
  isLast: boolean;
  onDraftChange: (listId: string, value: string) => void;
  onAddCard: (listId: string) => void;
  onMoveLeft: (listId: string) => void;
  onMoveRight: (listId: string) => void;
  onRenameList: (listId: string, currentTitle: string) => void;
  onDeleteList: (listId: string) => void;
  onCardClick: (cardId: string) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: `list:${list.id}`
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition
  };

  return (
    <section
      className={clsx(
        "surface-muted flex h-full w-[19rem] shrink-0 flex-col rounded-[1.2rem] p-3.5",
        isDragging && "opacity-55"
      )}
      ref={setNodeRef}
      style={style}
    >
      <header className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <button
            className="secondary-btn p-1 text-slate-600 disabled:opacity-40"
            disabled={isFirst}
            onClick={() => onMoveLeft(list.id)}
            type="button"
          >
            <ChevronLeft size={13} />
          </button>
          <button
            className="secondary-btn p-1 text-slate-600 disabled:opacity-40"
            disabled={isLast}
            onClick={() => onMoveRight(list.id)}
            type="button"
          >
            <ChevronRight size={13} />
          </button>
          <button
            className="inline-flex cursor-grab items-center gap-1 rounded-lg border border-slate-300 bg-white/90 px-1.5 py-1 text-slate-500 transition hover:text-slate-700"
            title="Glisser pour deplacer la liste"
            type="button"
            {...attributes}
            {...listeners}
          >
            <GripVertical size={15} />
          </button>
        </div>

        <button
          className="truncate text-left text-sm font-semibold text-slate-800 transition hover:text-slate-950"
          onClick={() => onRenameList(list.id, list.title)}
          type="button"
        >
          {list.title}
        </button>

        <button
          className="rounded-lg border border-slate-300 bg-white/90 p-1 text-slate-400 transition hover:border-rose-200 hover:text-rose-500"
          onClick={() => onDeleteList(list.id)}
          type="button"
        >
          <Trash2 size={14} />
        </button>
      </header>

      <SortableContext items={visibleCards.map((card) => `card:${card.id}`)} strategy={verticalListSortingStrategy}>
        <div className="kanban-scroll flex min-h-8 flex-1 flex-col gap-2 overflow-y-auto pr-1">
          {visibleCards.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-300 px-3 py-2 text-xs text-slate-500">
              Aucune carte dans cette liste
            </div>
          ) : null}
          {visibleCards.map((card) => (
            <SortableCard card={card} key={card.id} onClick={onCardClick} />
          ))}
        </div>
      </SortableContext>

      <div className="mt-3 space-y-2">
        <input
          className="soft-input text-xs"
          onChange={(event) => onDraftChange(list.id, event.target.value)}
          placeholder="Nouvelle carte"
          value={cardDraft}
        />
        <button
          className="secondary-btn inline-flex w-full items-center justify-center gap-2 px-3 py-2 text-xs"
          onClick={() => onAddCard(list.id)}
          type="button"
        >
          <Plus size={14} /> Ajouter une carte
        </button>
      </div>
    </section>
  );
});

const SortableCard = memo(function SortableCard({
  card,
  onClick
}: {
  card: Card;
  onClick: (cardId: string) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: `card:${card.id}`
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition
  };

  return (
    <article
      className={clsx(
        "rounded-xl border border-slate-200 bg-white px-3 py-2.5 shadow-sm transition hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-md",
        isDragging && "opacity-55"
      )}
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
    >
      <button className="w-full text-left" onClick={() => onClick(card.id)} type="button">
        <p className="text-sm font-semibold text-slate-800">{card.title}</p>

        {card.description ? <p className="mt-1 line-clamp-2 text-xs text-slate-500">{card.description}</p> : null}

        <div className="mt-2 flex flex-wrap gap-1">
          {card.labels.map(({ label }) => (
            <span
              className="rounded-full border border-white/30 px-2 py-0.5 text-[10px] font-semibold text-white shadow-sm"
              key={label.id}
              style={{ backgroundColor: label.color }}
            >
              {label.name}
            </span>
          ))}
        </div>

        <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
          <span>{card.assignees.length} assignes</span>
          {card.dueDate ? (
            <span className="inline-flex items-center gap-1">
              <CalendarDays size={12} />
              {dueDateFormatter.format(new Date(card.dueDate))}
            </span>
          ) : null}
        </div>
      </button>
    </article>
  );
});

const CardPreview = memo(function CardPreview({ card }: { card: Card }) {
  return (
    <article className="w-[17.25rem] rounded-xl border border-slate-200 bg-white px-3 py-2.5 shadow-xl">
      <p className="text-sm font-semibold text-slate-800">{card.title}</p>

      {card.description ? <p className="mt-1 line-clamp-2 text-xs text-slate-500">{card.description}</p> : null}

      <div className="mt-2 flex flex-wrap gap-1">
        {card.labels.map(({ label }) => (
          <span
            className="rounded-full border border-white/30 px-2 py-0.5 text-[10px] font-semibold text-white shadow-sm"
            key={label.id}
            style={{ backgroundColor: label.color }}
          >
            {label.name}
          </span>
        ))}
      </div>

      <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
        <span>{card.assignees.length} assignes</span>
        {card.dueDate ? (
          <span className="inline-flex items-center gap-1">
            <CalendarDays size={12} />
            {dueDateFormatter.format(new Date(card.dueDate))}
          </span>
        ) : null}
      </div>
    </article>
  );
});

export const KanbanBoard = memo(function KanbanBoard({
  board,
  filteredCardIds,
  onBoardUpdate,
  onCardClick
}: KanbanBoardProps) {
  const normalizedLists = useMemo(() => normalizeBoard(board).lists, [board]);
  const [lists, setLists] = useState<BoardList[]>(() => normalizedLists);
  const [listTitle, setListTitle] = useState("");
  const [cardDrafts, setCardDrafts] = useState<Record<string, string>>({});
  const [activeCard, setActiveCard] = useState<Card | null>(null);
  const listsRef = useRef<BoardList[]>(normalizedLists);
  const cardDraftsRef = useRef<Record<string, string>>({});
  const dragStartListsRef = useRef<BoardList[] | null>(null);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  useEffect(() => {
    setLists(normalizedLists);
    listsRef.current = normalizedLists;
  }, [normalizedLists]);

  const visibleLists = useMemo(
    () =>
      lists.map((list) => ({
        ...list,
        cards: filteredCardIds ? list.cards.filter((card) => filteredCardIds.has(card.id)) : list.cards
      })),
    [filteredCardIds, lists]
  );

  const emitBoardUpdate = useCallback(
    (nextLists: BoardList[]) => {
      onBoardUpdate({
        ...board,
        lists: nextLists
      });
    },
    [board, onBoardUpdate]
  );

  const applyLocalLists = useCallback((nextLists: BoardList[]) => {
    listsRef.current = nextLists;
    setLists(nextLists);
  }, []);

  const handleDraftChange = useCallback((listId: string, value: string) => {
    cardDraftsRef.current = {
      ...cardDraftsRef.current,
      [listId]: value
    };
    setCardDrafts((drafts) => (drafts[listId] === value ? drafts : { ...drafts, [listId]: value }));
  }, []);

  const onAddList = useCallback(async () => {
    const nextTitle = listTitle.trim();
    if (!nextTitle) {
      return;
    }

    const response = await apiClient.post<{ list: BoardList }>(`/boards/${board.id}/lists`, {
      title: nextTitle
    });

    const next = [...listsRef.current, { ...response.list, cards: [] }];
    applyLocalLists(next);
    emitBoardUpdate(next);
    setListTitle("");
  }, [applyLocalLists, board.id, emitBoardUpdate, listTitle]);

  const onRenameList = useCallback(
    async (listId: string, currentTitle: string) => {
      const nextTitle = window.prompt("Nouveau nom de la liste", currentTitle);
      if (!nextTitle || nextTitle === currentTitle) {
        return;
      }

      await apiClient.patch(`/lists/${listId}`, { title: nextTitle });
      const next = listsRef.current.map((list) =>
        list.id === listId ? { ...list, title: nextTitle } : list
      );
      applyLocalLists(next);
      emitBoardUpdate(next);
    },
    [applyLocalLists, emitBoardUpdate]
  );

  const onDeleteList = useCallback(
    async (listId: string) => {
      if (!window.confirm("Supprimer cette liste et toutes ses cartes ?")) {
        return;
      }

      await apiClient.delete(`/lists/${listId}`);
      const next = listsRef.current.filter((list) => list.id !== listId);
      applyLocalLists(next);
      emitBoardUpdate(next);
    },
    [applyLocalLists, emitBoardUpdate]
  );

  const onAddCard = useCallback(
    async (listId: string) => {
      const title = cardDraftsRef.current[listId]?.trim();
      if (!title) {
        return;
      }

      const response = await apiClient.post<{ card: Card }>(`/lists/${listId}/cards`, {
        title
      });

      const next = listsRef.current.map((list) =>
        list.id === listId
          ? {
              ...list,
              cards: [...list.cards, response.card]
            }
          : list
      );

      applyLocalLists(next);
      emitBoardUpdate(next);
      cardDraftsRef.current = { ...cardDraftsRef.current, [listId]: "" };
      setCardDrafts((drafts) => ({ ...drafts, [listId]: "" }));
    },
    [applyLocalLists, emitBoardUpdate]
  );

  const persistListOrder = useCallback(
    async (nextLists: BoardList[]) => {
      await apiClient.post(`/boards/${board.id}/lists/reorder`, {
        orderedListIds: nextLists.map((list) => list.id)
      });
    },
    [board.id]
  );

  const moveListByOffset = useCallback(
    async (listId: string, offset: -1 | 1) => {
      const currentLists = listsRef.current;
      const currentIndex = currentLists.findIndex((list) => list.id === listId);
      const nextIndex = currentIndex + offset;
      if (currentIndex === -1 || nextIndex < 0 || nextIndex >= currentLists.length) {
        return;
      }

      const next = arrayMove(currentLists, currentIndex, nextIndex).map((list, index) => ({
        ...list,
        position: (index + 1) * 1024
      }));

      applyLocalLists(next);
      emitBoardUpdate(next);
      await persistListOrder(next);
    },
    [applyLocalLists, emitBoardUpdate, persistListOrder]
  );

  const handleDragStart = useCallback((event: DragStartEvent) => {
    const activeInfo = parseDnDId(String(event.active.id));
    dragStartListsRef.current = cloneLists(listsRef.current);
    if (activeInfo.type !== "card") {
      setActiveCard(null);
      return;
    }

    const source = findCardLocation(listsRef.current, activeInfo.entityId);
    if (!source) {
      setActiveCard(null);
      return;
    }

    setActiveCard(listsRef.current[source.listIndex].cards[source.cardIndex] ?? null);
  }, []);

  const handleDragOver = useCallback(
    (event: DragOverEvent) => {
      const { active, over } = event;
      if (!over) {
        return;
      }

      const activeInfo = parseDnDId(String(active.id));
      if (activeInfo.type !== "card") {
        return;
      }

      const overInfo = parseDnDId(String(over.id));
      const currentLists = cloneLists(listsRef.current);
      const source = findCardLocation(currentLists, activeInfo.entityId);
      if (!source) {
        return;
      }

      let destinationListIndex = -1;
      let destinationCardIndex = -1;

      if (overInfo.type === "list") {
        destinationListIndex = currentLists.findIndex((list) => list.id === overInfo.entityId);
        destinationCardIndex = currentLists[destinationListIndex]?.cards.length ?? -1;
      } else {
        const destination = findCardLocation(currentLists, overInfo.entityId);
        if (!destination) {
          return;
        }
        destinationListIndex = destination.listIndex;
        destinationCardIndex = destination.cardIndex;
      }

      if (destinationListIndex === -1 || destinationCardIndex === -1) {
        return;
      }

      const adjustedIndex =
        source.listIndex === destinationListIndex && source.cardIndex < destinationCardIndex
          ? destinationCardIndex - 1
          : destinationCardIndex;

      if (source.listIndex === destinationListIndex && source.cardIndex === adjustedIndex) {
        return;
      }

      const [movedCard] = currentLists[source.listIndex].cards.splice(source.cardIndex, 1);
      if (!movedCard) {
        return;
      }

      currentLists[destinationListIndex].cards.splice(adjustedIndex, 0, movedCard);
      movedCard.listId = currentLists[destinationListIndex].id;
      applyLocalLists(currentLists);
    },
    [applyLocalLists]
  );

  const handleDragEnd = useCallback(
    async (event: DragEndEvent) => {
      const { active, over } = event;
      const activeInfo = parseDnDId(String(active.id));
      setActiveCard(null);

      if (activeInfo.type === "card") {
        const startLists = dragStartListsRef.current;
        dragStartListsRef.current = null;

        if (!startLists) {
          return;
        }

        if (!over) {
          applyLocalLists(startLists);
          return;
        }

        const endLists = cloneLists(listsRef.current);
        const startLocation = findCardLocation(startLists, activeInfo.entityId);
        const endLocation = findCardLocation(endLists, activeInfo.entityId);

        if (!startLocation || !endLocation) {
          return;
        }

        const moved =
          startLocation.listIndex !== endLocation.listIndex ||
          startLocation.cardIndex !== endLocation.cardIndex;
        if (!moved) {
          return;
        }

        const movedCard = endLists[endLocation.listIndex].cards[endLocation.cardIndex];
        if (!movedCard) {
          return;
        }

        const finalCards = endLists[endLocation.listIndex].cards;
        const finalPosition = getNextCardPosition(finalCards, endLocation.cardIndex);
        movedCard.listId = endLists[endLocation.listIndex].id;
        movedCard.position = finalPosition;

        applyLocalLists(endLists);
        emitBoardUpdate(endLists);

        await apiClient.patch(`/cards/${movedCard.id}`, {
          listId: movedCard.listId,
          position: movedCard.position
        });
        return;
      }

      if (!over) {
        dragStartListsRef.current = null;
        return;
      }

      const overInfo = parseDnDId(String(over.id));

      if (activeInfo.type === "list" && overInfo.type === "list") {
        const currentLists = listsRef.current;
        const oldIndex = currentLists.findIndex((list) => list.id === activeInfo.entityId);
        const newIndex = currentLists.findIndex((list) => list.id === overInfo.entityId);

        if (oldIndex === -1 || newIndex === -1 || oldIndex === newIndex) {
          dragStartListsRef.current = null;
          return;
        }

        const next = arrayMove(currentLists, oldIndex, newIndex).map((list, index) => ({
          ...list,
          position: (index + 1) * 1024
        }));

        applyLocalLists(next);
        emitBoardUpdate(next);
        await persistListOrder(next);
        dragStartListsRef.current = null;
      }
    },
    [applyLocalLists, emitBoardUpdate, persistListOrder]
  );

  const handleDragEndSync = useCallback(
    (event: DragEndEvent) => {
      void handleDragEnd(event);
    },
    [handleDragEnd]
  );

  const handleMoveLeft = useCallback(
    (listId: string) => {
      void moveListByOffset(listId, -1);
    },
    [moveListByOffset]
  );

  const handleMoveRight = useCallback(
    (listId: string) => {
      void moveListByOffset(listId, 1);
    },
    [moveListByOffset]
  );

  const handleDeleteListAction = useCallback(
    (listId: string) => {
      void onDeleteList(listId);
    },
    [onDeleteList]
  );

  const handleRenameListAction = useCallback(
    (listId: string, currentTitle: string) => {
      void onRenameList(listId, currentTitle);
    },
    [onRenameList]
  );

  const handleAddCardAction = useCallback(
    (listId: string) => {
      void onAddCard(listId);
    },
    [onAddCard]
  );

  const handleDragCancel = useCallback(() => {
    setActiveCard(null);
    if (dragStartListsRef.current) {
      applyLocalLists(dragStartListsRef.current);
      dragStartListsRef.current = null;
    }
  }, [applyLocalLists]);

  return (
    <section className="surface-panel rounded-[1.4rem] p-4 md:p-5">
      <header className="mb-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h2 className="text-2xl font-bold text-gradient">{board.title}</h2>
          <p className="text-xs uppercase tracking-[0.14em] text-slate-500">Vue Kanban collaborative</p>
        </div>

        <div className="flex w-full gap-2 md:w-auto">
          <input
            className="soft-input md:w-64"
            onChange={(event) => setListTitle(event.target.value)}
            placeholder="Nouvelle liste"
            value={listTitle}
          />
          <button className="primary-btn inline-flex items-center gap-2 px-4 py-2 text-sm" onClick={() => void onAddList()} type="button">
            <Plus size={16} /> Liste
          </button>
        </div>
      </header>

      <DndContext
        collisionDetection={closestCenter}
        onDragCancel={handleDragCancel}
        onDragEnd={handleDragEndSync}
        onDragOver={handleDragOver}
        onDragStart={handleDragStart}
        sensors={sensors}
      >
        <SortableContext items={visibleLists.map((list) => `list:${list.id}`)} strategy={horizontalListSortingStrategy}>
          <div className="kanban-scroll flex gap-3 overflow-x-auto pb-2">
            {visibleLists.map((list) => (
              <SortableColumn
                cardDraft={cardDrafts[list.id] ?? ""}
                isFirst={visibleLists[0]?.id === list.id}
                isLast={visibleLists[visibleLists.length - 1]?.id === list.id}
                key={list.id}
                list={list}
                onAddCard={handleAddCardAction}
                onCardClick={onCardClick}
                onDeleteList={handleDeleteListAction}
                onDraftChange={handleDraftChange}
                onMoveLeft={handleMoveLeft}
                onMoveRight={handleMoveRight}
                onRenameList={handleRenameListAction}
                visibleCards={list.cards}
              />
            ))}
            {visibleLists.length === 0 ? (
              <div className="surface-muted flex min-h-[16rem] w-full items-center justify-center rounded-xl border border-dashed border-slate-300 text-sm text-slate-600">
                Cree une premiere liste pour commencer.
              </div>
            ) : null}
          </div>
        </SortableContext>
        <DragOverlay>{activeCard ? <CardPreview card={activeCard} /> : null}</DragOverlay>
      </DndContext>
    </section>
  );
});
