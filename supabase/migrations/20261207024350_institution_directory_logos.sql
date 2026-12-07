-- Small account-private thumbnails remain on the existing owner-scoped profile.
-- Existing profile RPCs enumerate their columns, so edits preserve these fields.
alter table public.institution_directory_profiles
  add column if not exists logo_src text,
  add column if not exists logo_revision integer not null default 0;

alter table public.institution_directory_profiles
  add constraint institution_directory_logo_src_bounded check (
    logo_src is null or (
      char_length(logo_src) <= 44000
      and logo_src ~ '^data:image/webp;base64,UklGR[A-Za-z0-9+/]*={0,2}$'
    )
  ),
  add constraint institution_directory_logo_revision_nonnegative check (logo_revision >= 0);

comment on column public.institution_directory_profiles.logo_src is
  'Account-private canonical WebP thumbnail, server-normalized to at most 128px and 32KiB. No external URLs or SVG.';
comment on column public.institution_directory_profiles.logo_revision is
  'Compare-and-set revision for logo changes, separate from ordinary profile edits.';
