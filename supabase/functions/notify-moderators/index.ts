// Emails the moderators when someone sends a suggestion (optional; setup: supabase/README.md).
// Called by a Database Webhook on INSERT into public.suggestions. Sends through Resend (resend.com).
// Secrets: RESEND_API_KEY, MAIL_FROM (an address on a domain verified in Resend), SITE_URL, WEBHOOK_SECRET.
import { createClient } from 'npm:@supabase/supabase-js@2.121.0';

const KIND: Record<string, string> = { curated: 'for Curated', change: 'a change to Curated', public: 'for Public' };

Deno.serve(async (req) => {
  if (req.headers.get('x-webhook-secret') !== Deno.env.get('WEBHOOK_SECRET')) return new Response('no', { status: 401 });
  const body = await req.json().catch(() => null);
  const s = body && body.type === 'INSERT' ? body.record : null;
  if (!s) return new Response('ignored');

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: mods, error } = await db.from('moderators').select('email');
  if (error || !mods?.length) return new Response('no moderators', { status: 200 });

  const space = s.space === 'teaching' ? 'Teaching' : s.space === 'problemset' ? 'Problemset' : 'Lessons';
  // sent without an account: no name, username or email
  const who = s.author ? `${s.author_name} (@${s.author_username}, ${s.author_email})` : 'Someone without an account';
  const lines = [
    `${who} suggested ${KIND[s.kind] ?? s.kind} in ${space}.`,
    s.target ? `Folder: ${s.target}` : '',
    s.folder ? `Their folder: ${s.folder.name} (${s.folder.problems ? `${s.folder.problems.length} problems` : `${(s.folder.items ?? []).length} items`})` : '',
    s.message ? `\n${s.message}` : '',
    `\nAccept or decline it on the site: sign in, open the account button (top right), then Suggestions.\n${Deno.env.get('SITE_URL') ?? ''}`
  ].filter(Boolean);

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${Deno.env.get('RESEND_API_KEY')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: Deno.env.get('MAIL_FROM'),
      to: mods.map((m) => m.email),
      reply_to: s.author_email || undefined,
      subject: `USAAIO Prep: a suggestion ${KIND[s.kind] ?? ''} ${s.author ? `from @${s.author_username}` : '(anonymous)'}`,
      text: lines.join('\n')
    })
  });
  return new Response(res.ok ? 'sent' : await res.text(), { status: res.ok ? 200 : 502 });
});
