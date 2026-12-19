"use client";

import { unstable_isUnrecognizedActionError } from "next/navigation";
import { toast } from "sonner";

export const NEW_VERSION = "Lokso was just updated. Reload the page to carry on.";

/**
 * True if the request failed because this tab is older than the server, so trying again cannot
 * work. Offers a reload rather than doing it: the tab may hold unsaved work or a recovery key.
 */
export function isNewVersion(error: unknown) {
  if (!unstable_isUnrecognizedActionError(error)) return false;
  toast.info("Lokso was just updated", {
    id: "new-version", // Once, however many requests fail.
    description: "Save anything you need from this page, then reload.",
    duration: Infinity,
    action: { label: "Reload", onClick: () => window.location.reload() },
  });
  return true;
}
