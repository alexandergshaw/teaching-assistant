CREATE ROLE authenticated NOLOGIN;
CREATE ROLE anon NOLOGIN;
CREATE SCHEMA auth;
CREATE TABLE auth.users(id uuid PRIMARY KEY);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('fixture.uid',true),'')::uuid$$;
GRANT USAGE ON SCHEMA auth TO authenticated;
CREATE SCHEMA storage;
CREATE TABLE storage.objects(bucket_id text, name text);
CREATE TABLE public.recording_files(id uuid, user_id uuid,name text,kind text,mime_type text,size_bytes bigint,duration_sec float8,storage_path text,created_at timestamptz default now(),source text);
INSERT INTO auth.users VALUES ('11111111-1111-4111-a111-111111111111'),('22222222-2222-4222-a222-222222222222');
\ir ../supabase/migrations/20261130000000_recording_history.sql
SET ROLE authenticated;
SET fixture.uid='11111111-1111-4111-a111-111111111111';
INSERT INTO public.recording_history_sources(user_id,id,title,title_origin,original_name,duration,source_ref) VALUES(auth.uid(),'r','Lesson 100%','filename','lesson.webm',4,'{}');
DO $$BEGIN
 IF (SELECT count(*) FROM public.search_recording_history('%')) <> 1 THEN RAISE EXCEPTION 'literal search failed'; END IF;
END$$;
SET fixture.uid='22222222-2222-4222-a222-222222222222';
DO $$BEGIN
 IF EXISTS(SELECT 1 FROM public.search_recording_history('')) THEN RAISE EXCEPTION 'owner isolation failed'; END IF;
END$$;
