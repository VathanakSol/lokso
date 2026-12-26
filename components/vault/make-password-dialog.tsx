"use client";

import { WandSparkles } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { DEFAULT_OPTIONS, generatePassword } from "@/lib/crypto/generator";
import { PasswordPicker } from "./password-picker";

export function MakePasswordDialog() {
  const [password, setPassword] = useState("");
  return (
    <Dialog
      // A new one each time, and none kept after closing.
      onOpenChange={(open) => setPassword(open ? generatePassword(DEFAULT_OPTIONS) : "")}
    >
      <DialogTrigger render={<Button variant="outline" size="sm" className="h-10" />}>
        <WandSparkles aria-hidden className="max-sm:hidden" /> Generate password
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Make a strong password</DialogTitle>
          <DialogDescription>
            Copy it to use somewhere else. It isn’t saved here. You can also type your own to see
            how strong it is.
          </DialogDescription>
        </DialogHeader>
        <PasswordPicker
          label="Password"
          startWithGenerator
          value={password}
          onChange={setPassword}
        />
      </DialogContent>
    </Dialog>
  );
}
