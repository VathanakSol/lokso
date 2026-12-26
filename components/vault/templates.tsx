"use client";

import { LayoutTemplate, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ITEM_TYPES, type ItemData } from "@/lib/items";
import { MOST_TEMPLATES, type Template, templateFrom } from "@/lib/templates";
import { useLibrary } from "./library";

/** Saves the shape of an item, without any of its secrets, as a template in this browser. */
export function SaveTemplate({ item }: { item: ItemData }) {
  const { state, change } = useLibrary();
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState(item.name);
  const full = state.templates.length >= MOST_TEMPLATES;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setLabel(item.name);
      }}
    >
      <DialogTrigger render={<Button variant="outline" className="h-10" />}>
        <LayoutTemplate aria-hidden /> Save as template
      </DialogTrigger>
      <DialogContent>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            change({ type: "saveTemplate", template: templateFrom(item, label) });
            toast.success("Template saved. Find it on Add a password.");
            setOpen(false);
          }}
        >
          <DialogHeader>
            <DialogTitle>Save as template</DialogTitle>
            <DialogDescription>
              It keeps the web address, username, tags, environment and field names, so the next one
              is quicker to add. It never keeps a password, login code, notes or key. Templates stay
              in this browser only.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="template-label">Template name</Label>
            <Input
              id="template-label"
              value={label}
              maxLength={60}
              autoComplete="off"
              onChange={(event) => setLabel(event.target.value)}
            />
          </div>
          {full ? (
            <p className="rounded-[14px] bg-amber-50 px-4 py-3 text-sm">
              You have {MOST_TEMPLATES} templates. Saving this one removes the oldest.
            </p>
          ) : null}
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
            <Button type="submit">Save template</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** The templates in this browser, on the first step of Add a password. */
export function TemplateList({ onPick }: { onPick: (template: Template) => void }) {
  const { state, change } = useLibrary();
  if (!state.templates.length) return null;
  return (
    <section aria-labelledby="templates-heading" className="grid gap-3">
      <div>
        <h2 id="templates-heading" className="text-lg font-bold">
          Your templates
        </h2>
        <p className="text-sm text-muted-foreground">
          Start from one, then add the new password. Templates are only in this browser.
        </p>
      </div>
      <ul className="grid gap-2.5 sm:grid-cols-2">
        {state.templates.map((template) => (
          <li
            key={template.id}
            className="flex items-center gap-2 rounded-[16px] border bg-card p-2 pl-4 hover:border-violet-300"
          >
            <button
              type="button"
              onClick={() => onPick(template)}
              className="min-w-0 flex-1 rounded-md py-1.5 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <strong className="block truncate text-[15px]">{template.label}</strong>
              <span className="block truncate text-[13px] text-muted-foreground">
                {ITEM_TYPES[template.type].title}
                {template.address ? ` · ${template.address}` : ""}
              </span>
            </button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Delete template ${template.label}`}
              title="Delete template"
              onClick={() => {
                change({ type: "deleteTemplate", id: template.id });
                toast.success("Template deleted", {
                  action: {
                    label: "Undo",
                    onClick: () => change({ type: "saveTemplate", template }),
                  },
                });
              }}
            >
              <Trash2 aria-hidden className="text-muted-foreground" />
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
