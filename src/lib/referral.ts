import { groupRef } from "@/lib/subscription";
import { SITE } from "@/lib/site";

/** Cookie holding the invite code of the njangi that sent this visitor (NKAP-XXXXXX). */
export const REF_COOKIE = "nk_ref";
export const inviteLink = (groupId: string) => `${SITE}/r/${groupRef(groupId)}`;
