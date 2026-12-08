// Lauren's Picks form → email to Lindsay, photos attached.
// Sends through Resend (https://resend.com). Cloudflare Pages settings needed:
//   RESEND_API_KEY  (secret, required)
//   PICKS_TO        (optional, default lindsayomorton@gmail.com)
//   PICKS_FROM      (optional, default "Lauren's Picks <onboarding@resend.dev>")
// The subject stays "Lauren's Pick: <place> (<kind>)" because the nightly publisher searches for it.

const MAX_PHOTOS = 4;
const MAX_BYTES = 30 * 1024 * 1024;

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function toBase64(buf) {
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function back(request, next, flag) {
  const origin = new URL(request.url).origin;
  let target = origin + '/lauren/';
  try {
    const n = new URL(next || '', origin);
    if (n.origin === origin) { n.search = ''; target = n.toString(); }
  } catch (e) {}
  return Response.redirect(target + '?' + flag, 303);
}

export async function onRequestPost({ request, env }) {
  let form;
  try { form = await request.formData(); } catch (e) { return new Response('Bad form', { status: 400 }); }
  const next = form.get('_next');

  // Bots fill the hidden field; pretend it worked.
  if (form.get('_honey')) return back(request, next, 'sent=1');
  if (!env.RESEND_API_KEY) return back(request, next, 'error=setup');

  const fields = [];
  const seen = new Set();
  for (const [k, v] of form.entries()) {
    if (k.startsWith('_') || k === 'attachment' || typeof v !== 'string') continue;
    if (seen.has(k)) continue;
    seen.add(k);
    const val = form.getAll(k).filter((x) => typeof x === 'string' && x.trim()).join(', ');
    if (val) fields.push([k, val.slice(0, 5000)]);
  }

  const attachments = [];
  let total = 0;
  for (const file of form.getAll('attachment')) {
    if (typeof file === 'string' || !file.size || attachments.length >= MAX_PHOTOS) continue;
    if (file.type && !file.type.startsWith('image/')) continue;
    total += file.size;
    if (total > MAX_BYTES) break;
    attachments.push({ filename: (file.name || 'photo.jpg').replace(/[^\w.\- ]+/g, '_'), content: toBase64(await file.arrayBuffer()) });
  }

  const subject = String(form.get('_subject') || "Lauren's Pick").slice(0, 200);
  const rows = fields.map(([k, v]) =>
    `<tr><th align="left" valign="top" style="padding:8px 14px 8px 0;font:600 14px sans-serif;color:#0e3046;white-space:nowrap">${esc(k)}</th><td style="padding:8px 0;font:15px/1.5 sans-serif;color:#222">${esc(v).replace(/\n/g, '<br>')}</td></tr>`).join('');
  const html = `<div style="max-width:620px"><h2 style="font:600 20px sans-serif;color:#0e3046;margin:0 0 12px">${esc(subject)}</h2><table cellspacing="0" cellpadding="0" style="border-collapse:collapse">${rows}</table><p style="font:13px sans-serif;color:#777;margin-top:18px">${attachments.length} photo(s) attached. Sent from livingintheheightstx.com/lauren/</p></div>`;
  const text = fields.map(([k, v]) => `${k}: ${v}`).join('\n\n') + `\n\n${attachments.length} photo(s) attached.`;

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: env.PICKS_FROM || "Lauren's Picks <onboarding@resend.dev>",
      to: [env.PICKS_TO || 'lindsayomorton@gmail.com'],
      subject,
      html,
      text,
      attachments,
    }),
  });
  if (!res.ok) {
    console.log('Resend error', res.status, await res.text());
    return back(request, next, 'error=send');
  }
  return back(request, next, 'sent=1');
}

export function onRequestGet() {
  return new Response('Lauren\'s Picks endpoint. Use the form at /lauren/.', { status: 405, headers: { Allow: 'POST' } });
}
