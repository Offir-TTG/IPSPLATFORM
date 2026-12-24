import { fillNameCodes } from '@/lib/lms/nameCodes';
import { utcToWallTime } from '@/lib/datetime/timezone';
/**
 * Smart Bulk Lesson Creation API
 * Handles intelligent lesson series creation with proper Zoom integration
 */

import { NextRequest, NextResponse } from 'next/server';
import { lessonService } from '@/lib/lms/lessonService.server';
import { ZoomService } from '@/lib/zoom/zoomService';
import { dailyService, loadDailyIntegrationForCurrentUser } from '@/lib/daily/dailyService';
import { createAdminClient } from '@/lib/supabase/server';
import { verifyTenantAdmin } from '@/lib/tenant/auth';

/**
 * The name of a recurring meeting: the pattern with the series and course
 * names filled in. Codes that change per session (number, date, time) are
 * dropped with the dashes or commas around them, since Zoom gives every
 * session the same name. Falls back to the series name.
 */
function seriesMeetingName(pattern: string | null | undefined, seriesName: string, courseName: string): string {
  const name = String(pattern ?? '')
    .replace(/\{series_name\}/g, seriesName)
    .replace(/\{course_name\}/g, courseName)
    .replace(/\s*[-–,|:·]?\s*\{[a-z_0-9]+\}/g, '')
    .replace(/^[\s\-–,|:·]+|[\s\-–,|:·]+$/g, '')
    .trim();
  return (name || seriesName || courseName || 'Live Session').slice(0, 200);
}

/**
 * A name pattern filled for one lesson (Zoom topics, Daily room names), the
 * same way as lesson names: dates and times in the lesson's time zone.
 */
function replaceAllTokens(
  pattern: string,
  lessonNumber: number,
  seriesName: string,
  courseName: string,
  startTime: Date | null,
  timezone: string
): string {
  const wall = startTime ? utcToWallTime(startTime.toISOString(), timezone || 'UTC') : '';
  return fillNameCodes(pattern, { n: lessonNumber, seriesName, courseName, day: wall.slice(0, 10), time: wall.slice(11, 16) });
}

export async function POST(request: NextRequest) {
  try {
    // Admins only; this ran for anyone before, with the service key.
    const auth = await verifyTenantAdmin(request);
    if (!auth) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 403 });
    }

    const body = await request.json();
    const {
      course_id,
      module_id,
      series_name,
      lesson_dates, // Array of ISO date strings (optional if using calculated dates)
      // New fields for automatic date calculation
      start_date, // First lesson date (ISO string or date)
      start_time, // Time of day (e.g., "19:00")
      number_of_sessions, // How many lessons
      recurrence_pattern, // 'weekly' or 'daily'
      day_of_week, // 0-6 (Sunday=0) for weekly pattern
      // Original fields
      title_pattern,
      duration_minutes,
      timezone,
      starting_order,
      // Video meeting platform
      meeting_platform = 'zoom', // 'zoom' or 'daily'
      create_zoom_meetings,
      create_daily_rooms,
      zoom_topic_pattern,
      zoom_agenda,
      zoom_recurring,
      recurrence_type,
      // Daily.co settings
      daily_room_pattern,
      // Zoom Security Settings
      zoom_passcode,
      zoom_waiting_room,
      zoom_join_before_host,
      zoom_mute_upon_entry,
      zoom_require_authentication,
      // Zoom Video/Audio Settings
      zoom_host_video,
      zoom_participant_video,
      zoom_audio,
      // Zoom Recording Settings
      zoom_auto_recording,
      zoom_record_speaker_view,
      zoom_recording_disclaimer,
      // Publish settings
      is_published = false,
    } = body;

    // Calculate lesson dates if not provided
    let calculatedDates = lesson_dates;

    if (!calculatedDates || calculatedDates.length === 0) {
      // Use automatic date calculation
      if (!start_date || !start_time || !number_of_sessions || !recurrence_pattern) {
        return NextResponse.json(
          { success: false, error: 'Either lesson_dates or (start_date, start_time, number_of_sessions, recurrence_pattern) must be provided' },
          { status: 400 }
        );
      }

      calculatedDates = [];
      const tz = timezone || 'UTC';

      // Parse start date and time components
      const [year, month, day] = start_date.split('-').map(Number);
      const [hours, minutes] = start_time.split(':').map(Number);

      for (let i = 0; i < number_of_sessions; i++) {
        // Calculate which date this session falls on
        let sessionDate = new Date(year, month - 1, day);

        if (recurrence_pattern === 'weekly') {
          sessionDate.setDate(sessionDate.getDate() + (i * 7));
        } else if (recurrence_pattern === 'daily') {
          sessionDate.setDate(sessionDate.getDate() + i);
        }

        // Create ISO string in the format YYYY-MM-DDTHH:mm:ss
        // This represents the LOCAL time in the target timezone
        const localTimeString = `${sessionDate.getFullYear()}-${String(sessionDate.getMonth() + 1).padStart(2, '0')}-${String(sessionDate.getDate()).padStart(2, '0')}T${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:00`;

        // Create a date from this string (will be interpreted as local server time)
        const localDate = new Date(localTimeString);

        // Now we need to adjust for the timezone difference
        // Get how this date/time appears in the target timezone vs UTC
        const tzTime = new Date(localDate.toLocaleString('en-US', { timeZone: tz })).getTime();
        const utcTime = new Date(localDate.toLocaleString('en-US', { timeZone: 'UTC' })).getTime();
        const offset = utcTime - tzTime;

        // Apply the offset to convert from "local time in target TZ" to UTC
        const utcDate = new Date(localDate.getTime() + offset);

        calculatedDates.push(utcDate.toISOString());
      }
    }

    // Validation
    if (!course_id || !module_id || !series_name || !calculatedDates || calculatedDates.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Missing required fields' },
        { status: 400 }
      );
    }

    if (create_zoom_meetings && !zoom_topic_pattern) {
      return NextResponse.json(
        { success: false, error: 'Zoom topic pattern is required when creating Zoom meetings' },
        { status: 400 }
      );
    }

    // Fetch course name and tenant_id for Zoom topic pattern
    const supabase = createAdminClient();
    const { data: course, error: courseError } = await supabase
      .from('courses')
      .select('title, tenant_id')
      .eq('id', course_id)
      .eq('tenant_id', auth.tenant.id)
      .single();

    if (courseError || !course) {
      return NextResponse.json(
        { success: false, error: 'Course not found' },
        { status: 404 }
      );
    }

    const { data: courseModule } = await supabase
      .from('modules')
      .select('id')
      .eq('id', module_id)
      .eq('course_id', course_id)
      .maybeSingle();
    if (!courseModule) {
      return NextResponse.json({ success: false, error: 'Module not found in this course' }, { status: 404 });
    }

    const courseName = course.title || '';
    const tenantId = course.tenant_id;

    // Create all lessons
    const createdLessons = [];
    let order = starting_order;

    for (let i = 0; i < calculatedDates.length; i++) {
      const lessonNumber = i + 1;
      const startTime = calculatedDates[i];

      // The lesson's name, with every code filled in its own time zone.
      const wall = startTime ? utcToWallTime(startTime, timezone || 'UTC') : ''; // "YYYY-MM-DDTHH:mm"
      const lessonTitle = fillNameCodes(title_pattern, {
        n: lessonNumber,
        seriesName: series_name,
        courseName,
        day: wall.slice(0, 10),
        time: wall.slice(11, 16),
      });

      // Create the lesson with all Zoom configuration
      const lessonResult = await lessonService.createLesson({
        course_id,
        module_id,
        title: lessonTitle,
        description: `${series_name} - ${lessonNumber}`,
        start_time: startTime,
        duration: duration_minutes,
        timezone: timezone || 'UTC',
        order,
        is_published: is_published, // Use the provided publish setting

        // Zoom Security Settings
        zoom_passcode: zoom_passcode || null,
        zoom_waiting_room: zoom_waiting_room ?? true,
        zoom_join_before_host: zoom_join_before_host ?? false,
        zoom_mute_upon_entry: zoom_mute_upon_entry ?? false,
        zoom_require_authentication: zoom_require_authentication ?? false,

        // Zoom Video/Audio Settings
        zoom_host_video: zoom_host_video ?? true,
        zoom_participant_video: zoom_participant_video ?? true,
        zoom_audio: zoom_audio || 'both',

        // Zoom Recording Settings
        zoom_auto_recording: zoom_auto_recording || 'none',
        zoom_record_speaker_view: zoom_record_speaker_view ?? false,
        zoom_recording_disclaimer: zoom_recording_disclaimer ?? false,
      });

      if (!lessonResult.success || !lessonResult.data) {
        console.error(`Failed to create lesson ${lessonNumber}:`, lessonResult.error);
        continue;
      }

      createdLessons.push(lessonResult.data);
      order++;
    }

    if (createdLessons.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Failed to create any lessons' },
        { status: 500 }
      );
    }

    // Create Zoom meetings if requested
    let zoomSuccessCount = 0;
    let zoomFailCount = 0;

    if (create_zoom_meetings) {
      const zoomService = new ZoomService(tenantId);

      // One recurring Zoom meeting for the whole series: one link, each lesson
      // linked to its own session. Recordings reach each lesson by its session
      // time. Zoom keeps one name for every session, so only the series-wide
      // codes of the name pattern are filled in.
      if (zoom_recurring && (recurrence_type === 'weekly' || recurrence_type === 'daily') && createdLessons.length > 1) {
        try {
          const result = await zoomService.createRecurringMeetingForLessons(
            createdLessons.map((l: any) => ({ id: l.id, start_time: l.start_time })),
            {
              topic: seriesMeetingName(zoom_topic_pattern, series_name, courseName),
              repeat: recurrence_type,
              agenda: zoom_agenda || undefined,
              duration: duration_minutes,
              timezone: timezone || 'UTC',
              password: zoom_passcode || undefined,
              settings: {
                host_video: zoom_host_video,
                participant_video: zoom_participant_video,
                join_before_host: zoom_join_before_host,
                mute_upon_entry: zoom_mute_upon_entry,
                waiting_room: zoom_waiting_room,
                auto_recording: zoom_auto_recording,
                audio: zoom_audio,
                recording_play_on_active_speaker: zoom_record_speaker_view,
                meeting_authentication: zoom_require_authentication,
              },
            },
          );
          zoomSuccessCount = result.created;
          zoomFailCount = result.failed;
        } catch (error) {
          console.error('Error creating the recurring Zoom meeting:', error);
          zoomFailCount = createdLessons.length;
        }
      } else {
        // Create individual Zoom meetings
        for (let i = 0; i < createdLessons.length; i++) {
          const lesson = createdLessons[i];
          const lessonNumber = i + 1;

          // Replace all tokens in Zoom topic
          const zoomTopic = replaceAllTokens(
            zoom_topic_pattern,
            lessonNumber,
            series_name,
            courseName,
            lesson.start_time ? new Date(lesson.start_time) : null,
            timezone || 'UTC'
          );

          try {
            const zoomResult = await zoomService.createMeetingForLesson(
              lesson.id,
              {
                topic: zoomTopic,
                agenda: zoom_agenda || undefined,
                start_time: lesson.start_time,
                duration: duration_minutes,
                timezone: timezone,
                password: zoom_passcode || undefined,
                settings: {
                  host_video: zoom_host_video,
                  participant_video: zoom_participant_video,
                  join_before_host: zoom_join_before_host,
                  mute_upon_entry: zoom_mute_upon_entry,
                  waiting_room: zoom_waiting_room,
                  auto_recording: zoom_auto_recording,
                  audio: zoom_audio,
                  recording_play_on_active_speaker: zoom_record_speaker_view,
                  meeting_authentication: zoom_require_authentication,
                },
              }
            );

            if (zoomResult.success) {
              zoomSuccessCount++;
            } else {
              zoomFailCount++;
              console.error(`Failed to create Zoom meeting for lesson ${lesson.id}:`, zoomResult.error);
            }
          } catch (err) {
            zoomFailCount++;
            console.error(`Error creating Zoom meeting for lesson ${lesson.id}:`, err);
          }
        }
      }
    }

    // Create Daily.co rooms if requested
    let dailySuccessCount = 0;
    let dailyFailCount = 0;

    if (create_daily_rooms) {
      const supabase = createAdminClient();

      // Get integration settings for expiry hours
      const { data: integration } = await loadDailyIntegrationForCurrentUser();

      const defaultExpiryHours = integration?.settings?.default_expiry_hours || (24 * 180); // Default: 6 months

      for (let i = 0; i < createdLessons.length; i++) {
        const lesson = createdLessons[i];
        const lessonNumber = i + 1;

        try {
          // Generate room name from pattern with all tokens replaced
          let roomName = replaceAllTokens(
            daily_room_pattern || '{series_name}-session-{n}',
            lessonNumber,
            series_name,
            courseName,
            lesson.start_time ? new Date(lesson.start_time) : null,
            timezone || 'UTC'
          );

          // Sanitize room name for Daily.co (lowercase, hyphens, no special chars)
          roomName = roomName
            .trim()
            .toLowerCase()
            .replace(/\s+/g, '-')
            .replace(/[^a-z0-9-]/g, '')
            .replace(/-+/g, '-')
            .replace(/^-|-$/g, '');

          // Add unique suffix to ensure uniqueness
          roomName = `${roomName}-${lesson.id.substring(0, 8)}`;

          console.log(`[Daily.co] Creating room for lesson ${lesson.id}:`, roomName);

          // Create Daily.co room
          const room = await dailyService.createRoom(roomName, {
            privacy: 'private',
            expiresInHours: defaultExpiryHours,
            enableRecording: false, // Disabled by default (requires paid plan)
          });

          console.log(`[Daily.co] Room created for lesson ${lesson.id}:`, room.url);

          // Save room info to database
          const { error: insertError } = await supabase
            .from('zoom_sessions')
            .insert({
              tenant_id: tenantId,
              lesson_id: lesson.id,
              daily_room_name: room.name,
              daily_room_url: room.url,
              daily_room_id: room.id,
              platform: 'daily',
            });

          if (insertError) {
            console.error(`[Daily.co] Failed to save room for lesson ${lesson.id}:`, insertError);
            // Try to cleanup the room
            await dailyService.deleteRoom(room.name).catch(console.error);
            dailyFailCount++;
          } else {
            dailySuccessCount++;
          }
        } catch (err) {
          dailyFailCount++;
          console.error(`[Daily.co] Error creating room for lesson ${lesson.id}:`, err);
        }
      }
    }

    // Re-fetch lessons to get updated meeting IDs
    let finalLessons = createdLessons;
    if ((create_zoom_meetings && zoomSuccessCount > 0) || (create_daily_rooms && dailySuccessCount > 0)) {
      const supabase = createAdminClient();
      const lessonIds = createdLessons.map(l => l.id);
      const { data: updatedLessons } = await supabase
        .from('lessons')
        .select('*')
        .in('id', lessonIds)
        .order('order', { ascending: true });

      if (updatedLessons && updatedLessons.length > 0) {
        finalLessons = updatedLessons;
      }
    }

    // Build success message
    let message = `Successfully created ${createdLessons.length} lessons`;
    if (create_zoom_meetings) {
      if (zoomSuccessCount > 0) {
        message += ` with ${zoomSuccessCount} Zoom meetings`;
      }
      if (zoomFailCount > 0) {
        message += ` (${zoomFailCount} Zoom meetings failed)`;
      }
    }
    if (create_daily_rooms) {
      if (dailySuccessCount > 0) {
        message += ` with ${dailySuccessCount} Daily.co rooms`;
      }
      if (dailyFailCount > 0) {
        message += ` (${dailyFailCount} Daily.co rooms failed)`;
      }
    }

    return NextResponse.json({
      success: true,
      data: finalLessons,
      message,
      stats: {
        lessons_created: createdLessons.length,
        zoom_success: zoomSuccessCount,
        zoom_failed: zoomFailCount,
        daily_success: dailySuccessCount,
        daily_failed: dailyFailCount,
      },
    });
  } catch (error) {
    console.error('Smart bulk lesson creation error:', error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to create lesson series',
      },
      { status: 500 }
    );
  }
}
