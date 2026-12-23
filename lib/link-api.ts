import { isId } from "./input.ts";

type Open = (id: string) => Promise<{ ciphertext: string; opensLeft: number } | null>;

export async function handleOpen(request: Request, open: Open) {
  const headers = { "Cache-Control": "private, no-store" };
  const id = /^Bearer (\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!isId(id)) {
    return new Response(null, { status: 401, headers: { ...headers, "WWW-Authenticate": "Bearer" } });
  }
  try {
    const result = await open(id);
    return result
      ? Response.json(result, { headers })
      : new Response(null, { status: 404, headers });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
