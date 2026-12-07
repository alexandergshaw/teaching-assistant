import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./supabase/types";
import { normalizeInstitutionAcronym } from "./institution-directory";
import { institutionLogoSrc } from "./institution-logo";

export class InstitutionLogoConflict extends Error {
  constructor() { super("This institution or its logo changed. Refresh the directory before trying again."); }
}
export async function saveInstitutionLogo(db: SupabaseClient<Database>, userId: string,
  target: { acronym: string; createdAt: string; revision: number }, src: string | null) {
  const acronym = normalizeInstitutionAcronym(target.acronym);
  if (!userId || !/^[A-Z0-9][A-Z0-9_-]{0,19}$/.test(acronym) || !target.createdAt || !Number.isFinite(Date.parse(target.createdAt)) ||
      !Number.isSafeInteger(target.revision) || target.revision < 0 || target.revision >= 2_147_483_647 || (src !== null && !institutionLogoSrc(src))) throw new Error("Invalid institution logo target or image.");
  const next = target.revision + 1;
  const { data, error } = await db.from("institution_directory_profiles")
    .update({ logo_src: src, logo_revision: next })
    .eq("user_id", userId).eq("acronym", acronym).eq("created_at", target.createdAt).eq("logo_revision", target.revision)
    .select("logo_src,logo_revision").maybeSingle();
  if (error) throw new Error("The logo could not be saved. Your existing logo is unchanged.");
  if (!data) throw new InstitutionLogoConflict();
  return { logoSrc: institutionLogoSrc(data.logo_src), logoRevision: data.logo_revision ?? next };
}
