import { memo } from "react";
import type { Activity } from "@/lib/types";

interface ActivityFeedProps {
  activities: Activity[];
}

export const ActivityFeed = memo(function ActivityFeed({ activities }: ActivityFeedProps) {
  return (
    <aside className="surface-panel w-full rounded-[1.4rem] bg-white/90 p-4 lg:w-80">
      <h3 className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">Activite recente</h3>
      <div className="kanban-scroll mt-3 max-h-[72vh] space-y-2 overflow-auto pr-1">
        {activities.length === 0 ? (
          <div className="surface-muted rounded-xl px-3 py-2 text-sm text-slate-600">Aucune activite pour le moment.</div>
        ) : null}
        {activities.map((activity) => (
          <article className="surface-muted rounded-xl px-3 py-2" key={activity.id}>
            <p className="text-sm text-slate-700">{activity.message}</p>
            <p className="mt-1 text-[11px] text-slate-400">{new Date(activity.createdAt).toLocaleString("fr-FR")}</p>
          </article>
        ))}
      </div>
    </aside>
  );
});
