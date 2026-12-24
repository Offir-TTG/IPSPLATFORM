import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireStaff } from '@/lib/auth/requireStaff';
import { lessonService } from '@/lib/lms/lessonService.server';

export const dynamic = 'force-dynamic';

// ============================================================================
// GET /api/lms/lessons/[id]
// Get a single lesson by ID
// ============================================================================

export async function GET(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    // Course content is for staff here; students read it through /api/user/courses, which checks enrollment.
    const denied = await requireStaff();
    if (denied) return denied;

    const supabase = await createClient();

    // Check authentication
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized' },
        { status: 401 }
      );
    }

    // Get query params
    const searchParams = request.nextUrl.searchParams;
    const includeTopics = searchParams.get('include_topics') === 'true';

    const result = await lessonService.getLessonById(params.id, includeTopics);

    if (!result.success) {
      return NextResponse.json(
        { success: false, error: result.error },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      data: result.data,
    });
  } catch (error) {
    console.error('Error fetching lesson:', error);
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    );
  }
}

// ============================================================================
// PATCH /api/lms/lessons/[id]
// Update a lesson
// ============================================================================

export async function PATCH(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    // Students can't change course content.
    const denied = await requireStaff();
    if (denied) return denied;

    const supabase = await createClient();

    // Check authentication
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized' },
        { status: 401 }
      );
    }

    // Get request body
    const body = await request.json();

    // Update lesson
    const result = await lessonService.updateLesson(params.id, body);

    if (!result.success) {
      return NextResponse.json(
        { success: false, error: result.error },
        { status: 400 }
      );
    }

    // Log audit event
    await supabase.from('audit_events').insert({
      user_id: user.id,
      event_type: 'UPDATE',
      event_category: 'EDUCATION',
      resource_type: 'lessons',
      resource_id: params.id,
      action: 'Updated lesson',
      new_values: body,
      risk_level: 'low',
    });

    return NextResponse.json({
      success: true,
      data: result.data,
      message: result.message,
    });
  } catch (error) {
    console.error('Error updating lesson:', error);
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    );
  }
}

// ============================================================================
// DELETE /api/lms/lessons/[id]
// Delete a lesson
// ============================================================================

export async function DELETE(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    // Students can't change course content.
    const denied = await requireStaff();
    if (denied) return denied;

    console.log('[DELETE /api/lms/lessons/[id]] Starting delete for lesson:', params.id);
    const supabase = await createClient();

    // Check authentication
    const {
      data: { user },
    } = await supabase.auth.getUser();

    console.log('[DELETE /api/lms/lessons/[id]] User authenticated:', user ? user.id : 'NO USER');

    if (!user) {
      console.log('[DELETE /api/lms/lessons/[id]] 401 - No user found');
      return NextResponse.json(
        { success: false, error: 'Unauthorized' },
        { status: 401 }
      );
    }

    console.log('[DELETE /api/lms/lessons/[id]] Calling lessonService.deleteLesson');
    // Delete lesson
    // ?keep_meeting=1: the admin chose to keep the Zoom meeting in Zoom.
    const keepMeeting = request.nextUrl.searchParams.get('keep_meeting') === '1';
    const result = await lessonService.deleteLesson(params.id, { keepMeeting });
    console.log('[DELETE /api/lms/lessons/[id]] Delete result:', result);

    if (!result.success) {
      return NextResponse.json(
        { success: false, error: result.error },
        { status: 400 }
      );
    }

    // Log audit event
    await supabase.from('audit_events').insert({
      user_id: user.id,
      event_type: 'DELETE',
      event_category: 'EDUCATION',
      resource_type: 'lessons',
      resource_id: params.id,
      action: 'Deleted lesson',
      description: `Deleted lesson ${params.id}`,
      risk_level: 'medium',
    });

    return NextResponse.json({
      success: true,
      message: result.message,
    });
  } catch (error) {
    console.error('Error deleting lesson:', error);
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    );
  }
}
