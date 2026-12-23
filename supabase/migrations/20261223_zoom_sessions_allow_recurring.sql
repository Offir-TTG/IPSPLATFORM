-- A recurring Zoom meeting keeps one meeting ID for every session, so several
-- lessons (one per session) share it. Each lesson still has at most one Zoom
-- session (unique_lesson_zoom stays); each session is told apart by its uuid.
-- Safe to run twice.
ALTER TABLE zoom_sessions DROP CONSTRAINT IF EXISTS unique_zoom_meeting;

-- Lookups by meeting ID (Zoom's "recording ready" message) stay quick.
CREATE INDEX IF NOT EXISTS idx_zoom_sessions_meeting_id ON zoom_sessions (zoom_meeting_id);
