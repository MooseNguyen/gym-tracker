import { useState } from 'react'
import { QueryState } from '../../shared/ui/QueryState'
import { prCounts, useWorkoutPrs, useWorkouts } from './api'
import { readHistoryCollapsed, writeHistoryCollapsed } from './historyView'
import { WorkoutCard } from './WorkoutCard'

export function HistoryPage() {
  const q = useWorkouts()
  const workouts = q.data?.pages.flat() ?? []
  // A badge, not essential: the cards show without it while it loads or if it fails.
  const prs = prCounts(useWorkoutPrs(workouts.map((w) => w.id)).data)
  const [collapsedByDefault, setCollapsedByDefault] = useState(readHistoryCollapsed)
  // Cards opened or folded by hand, against the default; forgotten on leaving the page.
  const [flipped, setFlipped] = useState<ReadonlySet<string>>(() => new Set())
  const isOpen = (id: string) => collapsedByDefault === flipped.has(id)
  const allCollapsed = workouts.every((w) => !isOpen(w.id))

  function collapseAll(collapsed: boolean) {
    setCollapsedByDefault(collapsed)
    setFlipped(new Set())
    writeHistoryCollapsed(collapsed)
  }

  function setOpen(id: string, open: boolean) {
    setFlipped((prev) => {
      const next = new Set(prev)
      if (open === collapsedByDefault) next.add(id)
      else next.delete(id)
      return next
    })
  }

  return (
    <main className="page">
      <h1>History</h1>
      <QueryState
        isPending={q.isPending}
        error={q.error}
        onRetry={q.refetch}
        isEmpty={workouts.length === 0}
        empty={<p>No workouts yet. Finished workouts show up here.</p>}
      >
        {workouts.length > 1 && (
          <button
            type="button"
            className="btn small history-fold"
            onClick={() => collapseAll(!allCollapsed)}
          >
            {allCollapsed ? 'Expand all' : 'Collapse all'}
          </button>
        )}
        <ul className="list card-list">
          {workouts.map((w) => (
            <li key={w.id}>
              <WorkoutCard
                workout={w}
                prs={prs.get(w.id) ?? 0}
                open={isOpen(w.id)}
                onOpenChange={(open) => setOpen(w.id, open)}
              />
            </li>
          ))}
        </ul>
        {q.hasNextPage && (
          <button
            className="btn block"
            onClick={() => q.fetchNextPage()}
            disabled={q.isFetchingNextPage}
          >
            {q.isFetchingNextPage ? 'Loading…' : 'Load more'}
          </button>
        )}
      </QueryState>
    </main>
  )
}
