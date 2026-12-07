'use client';

import { useState } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';
import { useAdminLanguage } from '@/context/AppContext';

interface DeleteUserDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  user: { user_id: string; users: { email: string; first_name: string; last_name: string } } | null;
  /** After the user is gone: close the drawer and refresh the list. */
  onDeleted: () => void;
}

/**
 * Deletes a user who has no activity. Only offered when the drawer's summary
 * says so; the server checks again and refuses if anything turned up since.
 */
export function DeleteUserDialog({ open, onOpenChange, user, onDeleted }: DeleteUserDialogProps) {
  const { t, direction } = useAdminLanguage();
  const [deleting, setDeleting] = useState(false);

  const remove = async (e: React.MouseEvent) => {
    // Keep the window open until the answer arrives.
    e.preventDefault();
    if (!user) return;
    setDeleting(true);
    try {
      const response = await fetch(`/api/admin/tenant/users/${user.user_id}`, { method: 'DELETE' });
      const result = await response.json().catch(() => ({}));
      if (response.ok && result.success) {
        toast.success(t('admin.users.delete.success', 'User deleted'));
        onOpenChange(false);
        onDeleted();
      } else if (response.status === 409) {
        toast.error(t('admin.users.delete.hasActivity', 'This user has activity, so they can only be deactivated.'));
      } else {
        toast.error(result.error || t('admin.users.delete.error', 'The user could not be deleted'));
      }
    } catch {
      toast.error(t('admin.users.delete.error', 'The user could not be deleted'));
    } finally {
      setDeleting(false);
    }
  };

  const name = `${user?.users.first_name ?? ''} ${user?.users.last_name ?? ''}`.trim() || user?.users.email || '';

  return (
    <AlertDialog open={open} onOpenChange={(v) => !deleting && onOpenChange(v)}>
      <AlertDialogContent dir={direction}>
        <AlertDialogHeader className="text-start">
          <AlertDialogTitle>{t('admin.users.delete.title', 'Delete {name}?').replace('{name}', name)}</AlertDialogTitle>
          <AlertDialogDescription>
            {t(
              'admin.users.delete.description',
              'This user has no enrollments, payments or other activity. Their account and sign-in will be removed for good. This cannot be undone.'
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="gap-2">
          <AlertDialogCancel disabled={deleting}>{t('admin.users.deactivate.cancel', 'Cancel')}</AlertDialogCancel>
          <AlertDialogAction onClick={remove} disabled={deleting} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
            {deleting && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
            {t('admin.users.delete.confirm', 'Delete user')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
