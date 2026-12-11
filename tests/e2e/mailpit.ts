/** Read emails captured by the local Supabase Mailpit server. */
const MAILPIT = process.env.MAILPIT_URL ?? "http://127.0.0.1:54324";

type Summary = { ID: string; To: { Address: string }[]; Subject: string; Created: string };

export async function waitForEmail(to: string, subjectIncludes: string, timeoutMs = 20_000): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const res = await fetch(`${MAILPIT}/api/v1/messages?limit=200`);
    if (res.ok) {
      const body = (await res.json()) as { messages: Summary[] };
      const match = body.messages.find(
        (m) => m.Subject.includes(subjectIncludes) && m.To.some((t) => t.Address.toLowerCase() === to.toLowerCase()),
      );
      if (match) {
        const msg = (await (await fetch(`${MAILPIT}/api/v1/message/${match.ID}`)).json()) as { HTML: string };
        return msg.HTML;
      }
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`No "${subjectIncludes}" email for ${to} within ${timeoutMs}ms`);
}

export function firstLink(html: string, pathIncludes: string): string {
  const links = [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1].replaceAll("&amp;", "&"));
  const link = links.find((l) => l.includes(pathIncludes));
  if (!link) throw new Error(`No link containing ${pathIncludes}`);
  return link;
}
