import { createAdminClient } from '@/lib/supabase/server';

/** Private storage bucket for recordings uploaded in the lesson panel. */
export const RECORDINGS_BUCKET = 'lesson-recordings';

/**
 * Tells everyone actively enrolled in a lesson's course that its recording is
 * ready: the old `recording.ready` email trigger and the automatic reminder
 * "Recording is ready" (turning the reminder on switches the trigger off, so
 * nobody gets two). Both respect each client's message settings.
 *
 * Used by the Zoom webhook and by recordings added by hand in the lesson panel.
 * Never throws: a failed notice must not undo a saved recording.
 */
export async function notifyRecordingReady(input: {
  tenantId: string;
  lessonId: string;
  meetingId?: string | number | null;
  meetingTopic?: string | null;
  recordingFiles?: unknown[] | null;
  hostId?: string | null;
}): Promise<{ recipients: number }> {
  const { tenantId, lessonId } = input;
  const supabase = createAdminClient();
  try {
    const { processTriggerEvent } = await import('@/lib/email/triggerEngine');

    const { data: tenantPortal } = await supabase.from('tenants').select('portal_url').eq('id', tenantId).single();
    const portalBase = (tenantPortal?.portal_url || process.env.NEXT_PUBLIC_APP_URL || '').replace(/\/+$/, '');

    // `lessons` has no program_id / programs relation: listing them made this query return nothing.
    const { data: lesson, error: lessonError } = await supabase
      .from('lessons')
      .select('id, title, course_id, start_time, recording_url, courses ( id, title )')
      .eq('id', lessonId)
      .single();
    if (lessonError) console.error('[recording.ready] Failed to load lesson:', lessonError);
    if (!lesson?.course_id) return { recipients: 0 };
    const courseName = (lesson.courses as any)?.title || '';

    // enrollments → products(course_id). No users embed: it can silently return zero rows.
    const { data: products } = await supabase.from('products').select('id').eq('tenant_id', tenantId).eq('course_id', lesson.course_id);
    const productIds = (products ?? []).map((p) => p.id);
    if (!productIds.length) return { recipients: 0 };

    const { data: rows, error: enrollErr } = await supabase
      .from('enrollments')
      .select('user_id')
      .eq('tenant_id', tenantId)
      .eq('status', 'active')
      .in('product_id', productIds);
    if (enrollErr) console.error('[recording.ready] enrollments query failed:', enrollErr);
    const userIds = Array.from(new Set((rows ?? []).map((r) => r.user_id).filter(Boolean))) as string[];
    if (!userIds.length) return { recipients: 0 };

    const { data: users } = await supabase.from('users').select('id, email, first_name, preferred_language').in('id', userIds);
    const files = input.recordingFiles ?? [];

    for (const u of users ?? []) {
      await processTriggerEvent({
        eventType: 'recording.ready',
        tenantId,
        eventData: {
          lessonId: lesson.id,
          lessonTitle: lesson.title,
          courseId: lesson.course_id,
          courseName,
          meetingId: input.meetingId ?? null,
          meetingTopic: input.meetingTopic ?? lesson.title,
          recordingFiles: files,
          recordingCount: files.length,
          // The email's "Watch recording" button goes to the portal (behind sign-in),
          // never to the raw recording address.
          recordingUrl: `${portalBase}/courses/${lesson.course_id}`,
          userId: u.id,
          email: u.email,
          userName: u.first_name,
          languageCode: u.preferred_language || 'en',
        },
        userId: u.id,
        metadata: { zoomMeetingId: input.meetingId ?? null, hostId: input.hostId ?? null },
      });
    }

    const { fireEvent } = await import('@/lib/messaging/engine');
    await fireEvent(
      tenantId,
      'lesson.recording',
      userIds.map((userId) => ({
        subjectType: 'lesson',
        subjectId: lesson.id,
        userId,
        context: { lesson: lesson.title, course: courseName, courseId: lesson.course_id, lessonId: lesson.id },
      })),
    );
    return { recipients: userIds.length };
  } catch (e) {
    console.error('[recording.ready] notify failed:', e);
    return { recipients: 0 };
  }
}
