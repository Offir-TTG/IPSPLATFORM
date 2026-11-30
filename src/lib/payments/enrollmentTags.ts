/**
 * An enrollment's CRM tags (copied from its product when the enrollment is
 * made) apply to the client only once the client completed the enrollment.
 * A draft or pending one, or one cancelled before it was completed, brings
 * no tags. One cancelled after it was completed keeps them.
 */
const COMPLETED = new Set(['active', 'suspended', 'completed']);

export type TaggedEnrollment = {
  status?: string | null;
  paid_amount?: number | string | null;
  payment_metadata?: Record<string, any> | null;
};

export function enrollmentTagsApply(e: TaggedEnrollment): boolean {
  if (COMPLETED.has(e.status ?? '')) return true;
  if (e.status !== 'cancelled') return false;
  const before = e.payment_metadata?.status_before_cancel;
  if (typeof before === 'string') return COMPLETED.has(before);
  // Cancelled before the status was kept: completed if anything was paid.
  return Number(e.paid_amount ?? 0) > 0;
}

/** The tags an enrollment brings to the client: none until it was completed. */
export function appliedEnrollmentTags(e: TaggedEnrollment, tags: string[] | null | undefined): string[] {
  return enrollmentTagsApply(e) && Array.isArray(tags) ? tags : [];
}
