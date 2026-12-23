import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";

export function useCopyFeedback() {
  const [success, setSuccess] = useState(0);
  useEffect(() => {
    if (!success) return;
    const timer = window.setTimeout(() => setSuccess(0), 1400);
    return () => window.clearTimeout(timer);
  }, [success]);

  return {
    confirm: () => setSuccess(count => count + 1),
    icon: success
      ? <Check key={success} className="copy-check" aria-hidden />
      : <Copy aria-hidden />,
  };
}
