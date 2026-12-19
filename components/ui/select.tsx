"use client";

import { Select as BaseSelect } from "@base-ui/react/select";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

type SelectProps<T extends string | number> = {
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (value: T) => void;
  disabled?: boolean;
  required?: boolean;
  id?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  className?: string;
};

export function Select<T extends string | number>({
  value,
  options,
  onChange,
  disabled,
  required,
  className,
  ...triggerProps
}: SelectProps<T>) {
  const items = options.map(([value, label]) => ({ value, label }));
  return (
    <BaseSelect.Root<T>
      items={items}
      value={value}
      disabled={disabled}
      required={required}
      onValueChange={(next) => {
        if (next !== null) onChange(next);
      }}
    >
      <BaseSelect.Trigger
        {...triggerProps}
        className={cn(
          "group flex h-11 min-w-0 max-w-full cursor-pointer items-center justify-between gap-2 rounded-xl border-[1.5px] border-input bg-card px-3 text-left text-sm font-semibold text-foreground outline-none transition-colors hover:border-violet-300 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-default disabled:opacity-60 data-popup-open:border-primary data-popup-open:ring-3 data-popup-open:ring-primary/10",
          className,
        )}
      >
        <BaseSelect.Value className="truncate" />
        <BaseSelect.Icon className="shrink-0 text-muted-foreground group-data-popup-open:text-primary">
          <ChevronDown aria-hidden className="size-4 motion-safe:transition-transform group-data-popup-open:rotate-180" />
        </BaseSelect.Icon>
      </BaseSelect.Trigger>
      <BaseSelect.Portal>
        <BaseSelect.Positioner
          align="start"
          alignItemWithTrigger={false}
          sideOffset={6}
          collisionPadding={8}
          className="isolate z-50"
        >
          <BaseSelect.Popup className="w-(--anchor-width) min-w-[min(12rem,var(--available-width))] max-w-(--available-width) origin-(--transform-origin) overflow-hidden rounded-2xl border bg-popover text-popover-foreground shadow-lg outline-none motion-safe:duration-150 motion-safe:data-open:animate-in motion-safe:data-open:fade-in-0 motion-safe:data-open:zoom-in-95">
            <BaseSelect.List className="grid max-h-[min(20rem,calc(var(--available-height)-2px))] grid-cols-1 gap-0.5 overflow-y-auto overscroll-contain p-1.5 outline-none">
              {items.map(({ value, label }) => (
                <BaseSelect.Item
                  key={value}
                  value={value}
                  className="flex min-h-10 cursor-pointer items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium outline-none select-none data-selected:bg-secondary data-selected:font-semibold data-selected:text-secondary-foreground data-highlighted:bg-muted data-highlighted:ring-1 data-highlighted:ring-inset data-highlighted:ring-violet-200"
                >
                  <BaseSelect.ItemText className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                    {label}
                  </BaseSelect.ItemText>
                  <BaseSelect.ItemIndicator className="shrink-0 text-primary">
                    <Check aria-hidden className="size-4" />
                  </BaseSelect.ItemIndicator>
                </BaseSelect.Item>
              ))}
            </BaseSelect.List>
          </BaseSelect.Popup>
        </BaseSelect.Positioner>
      </BaseSelect.Portal>
    </BaseSelect.Root>
  );
}
