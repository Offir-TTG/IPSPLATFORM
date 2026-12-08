-- A course can have more than one lecturer.
--   instructor_ids = all the course's lecturers, in the order the admin picked them.
--   instructor_id  = stays, always the first of them (the main lecturer: the bridge
--                    link, Zoom host and anything else that needs one person).
-- Existing courses get their current lecturer as the only one. Safe to run more than once.

alter table public.courses
  add column if not exists instructor_ids uuid[] not null default '{}';

update public.courses
set instructor_ids = array[instructor_id]
where instructor_id is not null
  and cardinality(instructor_ids) = 0;

comment on column public.courses.instructor_ids is
  'All lecturers of the course, in order. The first one is also in instructor_id.';

notify pgrst, 'reload schema';
