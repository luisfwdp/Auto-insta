-- Widen only the audited lifetime license's allowed plan IDs. Sold plan
-- quotas and payment records are unchanged. Apply before the new runtime.
ALTER TABLE "WorkspaceLifetimeAccess"
  DROP CONSTRAINT "lifetime_plan_version";

ALTER TABLE "WorkspaceLifetimeAccess"
  ADD CONSTRAINT "lifetime_plan_version"
  CHECK ("planId" IN ('essential-v1', 'pro-v1', 'agency-v1', 'agency-unlimited-accounts-v1'));
