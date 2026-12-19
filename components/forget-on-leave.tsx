"use client";

import { Fragment, useLayoutEffect, useState } from "react";

/**
 * Next.js keeps the last few pages hidden in the document, with their state, after you leave.
 * Wrap anything that handles a secret in this, so leaving the page throws its state away.
 */
export function ForgetOnLeave({ children }: { children: React.ReactNode }) {
  const [visit, setVisit] = useState(0);
  useLayoutEffect(() => () => setVisit((current) => current + 1), []);
  return <Fragment key={visit}>{children}</Fragment>;
}
