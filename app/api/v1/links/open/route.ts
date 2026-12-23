import { openShareLink } from "@/app/link/actions";
import { handleOpen } from "@/lib/link-api";

export function POST(request: Request) {
  return handleOpen(request, openShareLink);
}
