import { z } from "zod";

// Official IG User /media reference: up to three Instagram usernames.
export const MAX_REEL_COLLABORATORS = 3;
export const reelCollaboratorsSchema = z.array(
  z.string().trim().max(31).transform(value => value.replace(/^@/, "").toLowerCase())
    .pipe(z.string().regex(/^[a-z0-9._]{1,30}$/, "Invalid Instagram username")),
).max(MAX_REEL_COLLABORATORS).refine(
  usernames => new Set(usernames).size === usernames.length,
  "Duplicate collaborators are not allowed",
);
