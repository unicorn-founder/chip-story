-- reel-exports also keeps /api/reel/render's jobs (apps/backend
-- app/lib/render-jobs.ts): where a table render the phone may have stopped
-- listening to stands, {uid}/render-jobs/{job}.json, and its cancel mark,
-- {job}.cancel, both JSON, beside the job's video. The bucket took only video
-- until now, so the backend couldn't keep a job and the app couldn't collect a
-- table drawn while it was in the background.

update storage.buckets
set allowed_mime_types = array['video/mp4', 'video/webm', 'application/json']
where id = 'reel-exports';
