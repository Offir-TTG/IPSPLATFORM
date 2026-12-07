-- A lesson's recording added by hand, in the lesson panel:
--   meeting = fetched from Zoom by meeting ID (stored on zoom_sessions, plays in the portal)
--   file    = a video uploaded to the private lesson-recordings bucket
--   link    = a link to the recording somewhere else (e.g. a Zoom share link), with an optional passcode
-- NULL = the automatic Zoom recording, as before. A hand-added recording is never
-- overwritten by the automatic one. Safe to run more than once.

alter table public.lessons
  add column if not exists recording_source text,
  add column if not exists recording_passcode text,
  add column if not exists recording_file_path text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'lessons_recording_source_check') then
    alter table public.lessons
      add constraint lessons_recording_source_check
      check (recording_source is null or recording_source in ('meeting', 'file', 'link'));
  end if;
end $$;

comment on column public.lessons.recording_source is
  'Hand-added recording: meeting (Zoom meeting ID), file (uploaded) or link. NULL = automatic Zoom recording.';

-- Private bucket for uploaded recordings. Files are uploaded through signed upload
-- links and played through short-lived signed links, so no storage policies are needed.
-- Size limit per file: 5 GB. The project's own upload limit (Storage settings) must
-- be at least as large for big recordings to upload.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('lesson-recordings', 'lesson-recordings', false, 5368709120,
        array['video/mp4', 'video/quicktime', 'video/webm', 'video/x-m4v', 'audio/mpeg', 'audio/mp4', 'audio/x-m4a'])
on conflict (id) do nothing;

notify pgrst, 'reload schema';
