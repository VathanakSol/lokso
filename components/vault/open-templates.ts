// The templates of the open library, for the extension bridge, which runs in VaultProvider above
// LibraryProvider and so cannot read the library itself. Memory only; emptied when the library
// unmounts, which happens when the vault locks.
import type { Template } from "@/lib/templates";

let current: Template[] = [];

export function setOpenTemplates(templates: Template[]) {
  current = templates;
}

export function openTemplates() {
  return current;
}
