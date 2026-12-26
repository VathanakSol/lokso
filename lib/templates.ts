// Personal templates for Add a password. They stay on this device, encrypted with the account key
// as part of the library (lib/library.ts), and never hold a secret.
import { duplicateOf } from "./duplicate.ts";
import { type Environment, environments } from "./item-details.ts";
import { ITEM_TYPES, type ItemData, type ItemType } from "./items.ts";

export const MOST_TEMPLATES = 20;

export type Template = {
  id: string;
  /** What the person calls it, such as "AWS account". */
  label: string;
  type: ItemType;
  name: string;
  address: string;
  username: string;
  environment: Environment;
  tags: string;
  details: Record<string, string>;
  /** Field names only. A template never keeps a value someone could sign in with. */
  fieldLabels: string[];
};

/** A template from a saved item: the same rules as a duplicate, so no secret can come along. */
export function templateFrom(item: ItemData, label: string, id = crypto.randomUUID()): Template {
  const copy = duplicateOf(item);
  return {
    id,
    label: label.trim().slice(0, 60) || item.name.slice(0, 60),
    type: item.type,
    name: item.name,
    address: copy.address,
    username: copy.username,
    environment: copy.environment,
    tags: copy.tags,
    details: copy.details,
    fieldLabels: copy.customFields.map(({ label }) => label),
  };
}

/** What Add a password starts with when a template is picked. The secret is filled in separately. */
export function draftFrom(template: Template) {
  return {
    name: template.name,
    address: template.address,
    username: template.username,
    secret: "",
    environment: template.environment,
    details: { ...template.details },
    customFields: template.fieldLabels.map((label) => ({ label, value: "" })),
    tags: template.tags,
    notes: "",
    totpKey: "",
  };
}

const text = (value: unknown, most: number) => (typeof value === "string" ? value.slice(0, most) : "");

/**
 * Templates as read back from this browser. Anything that does not look right is dropped, and
 * details go through the duplicate rules again, so an old or edited copy cannot bring a secret in.
 */
export function cleanTemplates(value: unknown): Template[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(
      (each): each is Record<string, unknown> =>
        typeof each === "object" && each !== null && typeof each.id === "string" &&
        typeof each.type === "string" && each.type in ITEM_TYPES,
    )
    .slice(0, MOST_TEMPLATES)
    .map((each) => {
      const safe = duplicateOf({
        type: each.type as ItemType,
        name: "",
        address: text(each.address, 2000),
        username: text(each.username, 500),
        secret: "",
        notes: "",
        tags: text(each.tags, 400),
        details:
          typeof each.details === "object" && each.details !== null
            ? Object.fromEntries(
                Object.entries(each.details).map(([key, value]) => [key, text(value, 500)]),
              )
            : {},
        secretChangedAt: 0,
      });
      return {
        id: text(each.id, 64),
        label: text(each.label, 60) || "Template",
        type: each.type as ItemType,
        name: text(each.name, 200),
        address: safe.address,
        username: safe.username,
        environment: environments.find((value) => value === each.environment) ?? "",
        tags: safe.tags,
        details: safe.details,
        fieldLabels: Array.isArray(each.fieldLabels)
          ? each.fieldLabels.slice(0, 30).map((label) => text(label, 100)).filter(Boolean)
          : [],
      };
    });
}
