import { useConfirm } from '../../shared/ui/confirmContext'
import { useDeleteWorkout } from './api'

/** Deletes a workout after asking; used by the History card and the detail page. */
export function useRemoveWorkout() {
  const confirm = useConfirm()
  const del = useDeleteWorkout()

  async function remove(id: string, onDeleted?: () => void) {
    const ok = await confirm({
      title: 'Delete this workout?',
      message: 'It is removed permanently, with all its sets.',
      confirmLabel: 'Delete',
      danger: true,
    })
    if (ok) del.mutate(id, { onSuccess: onDeleted })
  }

  return { remove, isPending: del.isPending, error: del.error }
}
