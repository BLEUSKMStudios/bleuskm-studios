// BLEUSKM Studios: public form submission core (server-side only).
//
// Public pages POST { form, fields, newsletter, submissionId } here. This
// module decides which Airtable table and which Brevo list / template are
// used. The browser never chooses a table, base, record ID, list ID, template
// ID, sender, or HTTP method, and nothing is ever read back to the browser.
//
// Secrets come only from environment variables. Never log their values.

const AIRTABLE_API = 'https://api.airtable.com/v0';
const BREVO_API = 'https://api.brevo.com/v3';

// The five permanent intake tables. IDs are not secrets; they can be
// overridden with env vars if a table is ever recreated.
const TABLES = {
  casting:    { env: 'AIRTABLE_TBL_CASTING',    id: 'tblLGmXULNb9ebFxH', name: 'Casting Submissions' },
  newsletter: { env: 'AIRTABLE_TBL_NEWSLETTER', id: 'tblSMb3y7vrvjbONx', name: 'Newsletter' },
  inquiries:  { env: 'AIRTABLE_TBL_INQUIRIES',  id: 'tblwfk7tmoFhGIia5', name: 'Project Inquiries' },
  crew:       { env: 'AIRTABLE_TBL_CREW',       id: 'tblCR7Cg3WugORlwO', name: 'Crew applications' },
  notify:     { env: 'AIRTABLE_TBL_NOTIFY',     id: 'tblcSHay5dfYcbDKC', name: 'Film Notifications' }
};

const SENDERS = {
  1: { email: 'casting@bleuskm.com', name: 'BLEUSKM Studios Casting' },
  2: { email: 'crew@bleuskm.com', name: 'BLEUSKM Studios Crew' },
  3: { email: 'newsletter@bleuskm.com', name: 'BLEUSKM Studios' },
  4: { email: 'films@bleuskm.com', name: 'BLEUSKM Studios Films' }
};

// Allowed fields per form, with type and max length. Anything not listed is dropped.
const S = (max) => ({ type: 'text', max });
const U = { type: 'url', max: 1000 };
const FORMS = {
  casting: {
    table: 'casting',
    fields: {
      Name: S(200), Email: { type: 'email' }, Phone: S(40), Age: { type: 'number', min: 0, max: 120 },
      Location: S(200), Film: S(200), Role: S(200), 'Reel/Portfolio Link': U, Headshot: U, About: S(5000)
    },
    required: ['Name', 'Email', 'Film'],
    fixed: { 'Casting Status': 'Reviewing' },
    dedupeOn: ['Film', 'Role'],
    list: { id: 4, attrs: { FILM: 'Film', ROLE: 'Role' } },
    email: { template: 1, params: { FIRSTNAME: 'Name', FILM: 'Film', ROLE: 'Role' } },
    newsletterOption: 'full' // record + list 2 + welcome email
  },
  notify: {
    table: 'notify',
    fields: { Name: S(200), Email: { type: 'email' }, Film: S(200), 'Role Interested In': S(200) },
    required: ['Email', 'Film'],
    fixed: { Type: 'Casting Soon' },
    dedupeOn: ['Film', 'Type'],
    list: { id: 2, attrs: { FILM: 'Film', ROLE_INTEREST: 'Role Interested In' } },
    email: { template: 4, params: { FIRSTNAME: 'Name', FILM: 'Film' } },
    newsletterOption: 'full'
  },
  'coming-soon': {
    table: 'notify',
    fields: { Name: S(200), Email: { type: 'email' }, Film: S(200) },
    required: ['Email', 'Film'],
    fixed: { Type: 'Coming Soon' },
    dedupeOn: ['Film', 'Type'],
    list: { id: 2, attrs: { FILM: 'Film' } },
    email: { template: 4, params: { FIRSTNAME: 'Name', FILM: 'Film' } },
    newsletterOption: 'full'
  },
  newsletter: {
    table: 'newsletter',
    fields: { Name: S(200), Email: { type: 'email' } },
    required: ['Email'],
    fixed: {},
    dedupeOn: [],
    dedupeForever: true, // one Newsletter row and one welcome email per address
    list: { id: 2, attrs: {} },
    email: { template: 3, params: { FIRSTNAME: 'Name' } },
    newsletterOption: 'none'
  },
  crew: {
    table: 'crew',
    fields: {
      Name: S(200), Email: { type: 'email' }, Role: S(200), Phone: S(40), City: S(200),
      'Resume / Portfolio Link': U, 'Reel / Work Samples': U, 'Gear List': S(5000),
      Availability: S(500), 'Film Interest': S(500), 'Join Collective': { type: 'bool' },
      'LT Roles': S(2000), 'LT Project Types': S(2000), 'Why Build With BLEUSKM': S(5000),
      Inspirations: S(5000), 'Collective Interests': S(2000)
    },
    required: ['Name', 'Email'],
    fixed: {},
    dedupeOn: ['Role'],
    list: { id: 6, attrs: { CREW_ROLE: 'Role' } },
    email: { template: 2, params: { FIRSTNAME: 'Name', ROLE: 'Role', CREW_ROLE: 'Role' } }, // template 2 shows {{ params.CREW_ROLE }}
    newsletterOption: 'record-and-email' // matches the live crew page: record + welcome email
  },
  inquiry: {
    table: 'inquiries',
    fields: {
      Name: S(200), Email: { type: 'email' }, 'Phone number': S(40), 'Project Type': S(200),
      Budget: S(200), Concept: S(5000), Timeline: S(500)
    },
    required: ['Email'],
    fixed: {},
    dedupeOn: ['Project Type'],
    list: { id: 5, attrs: { PROJECT_TYPE: 'Project Type' } },
    email: null, // the live contact page sends no confirmation email
    newsletterOption: 'list-only' // matches the live contact page: Brevo list 2 only
  }
};

const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[A-Za-z]{2,}$/;

function env(name) { return String(process.env[name] || '').trim(); }

function tableId(key) { const t = TABLES[key]; return env(t.env) || t.id; }

function cleanText(v, max) {
  return String(v == null ? '' : v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max);
}

function sanitize(spec, raw) {
  const out = {};
  for (const [name, rule] of Object.entries(spec.fields)) {
    if (!Object.prototype.hasOwnProperty.call(raw, name)) continue;
    const v = raw[name];
    if (rule.type === 'bool') { if (v === true) out[name] = true; continue; }
    if (rule.type === 'number') {
      const n = parseFloat(v);
      if (Number.isFinite(n) && n >= rule.min && n <= rule.max) out[name] = n;
      continue;
    }
    if (rule.type === 'email') { const e = cleanText(v, 254).toLowerCase(); if (e) out[name] = e; continue; }
    if (rule.type === 'url') {
      const u = cleanText(v, rule.max);
      if (u && !/^(javascript|data|vbscript):/i.test(u)) out[name] = u;
      continue;
    }
    const t = cleanText(v, rule.max);
    if (t) out[name] = t;
  }
  return Object.assign(out, spec.fixed);
}

function formulaString(v) {
  return "'" + String(v).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";
}

// ── Airtable (create + duplicate check only) ────────────────────────────────
async function airtable(path, token, options = {}) {
  const delays = [0, 800, 2000];
  let last;
  for (const d of delays) {
    if (d) await new Promise(r => setTimeout(r, d));
    last = await fetch(AIRTABLE_API + path, {
      ...options,
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }
    });
    if (last.status !== 429 && last.status < 500) break;
  }
  const data = await last.json().catch(() => ({}));
  return { ok: last.ok, status: last.status, data };
}

async function findDuplicate(ctx, spec, fields) {
  const parts = ['LOWER({Email})=' + formulaString(fields.Email)];
  for (const f of spec.dedupeOn) parts.push('{' + f + '}=' + formulaString(fields[f] || ''));
  if (!spec.dedupeForever) {
    const mins = Math.max(1, parseInt(env('FORMS_DEDUPE_MINUTES') || '15', 10));
    parts.push("IS_AFTER(CREATED_TIME(), DATEADD(NOW(), -" + mins + ", 'minutes'))");
  }
  const formula = parts.length > 1 ? 'AND(' + parts.join(',') + ')' : parts[0];
  const qs = new URLSearchParams({ filterByFormula: formula, maxRecords: '1', 'fields[]': 'Email' });
  const r = await airtable('/' + ctx.base + '/' + tableId(spec.table) + '?' + qs.toString(), ctx.token);
  if (!r.ok) throw new Error('airtable_lookup_' + r.status);
  return (r.data.records || []).length > 0;
}

async function createRecord(ctx, tableKey, fields) {
  const r = await airtable('/' + ctx.base + '/' + tableId(tableKey), ctx.token, {
    method: 'POST',
    body: JSON.stringify({ records: [{ fields }], typecast: true })
  });
  if (!r.ok) {
    const type = r.data && r.data.error && (r.data.error.type || r.data.error);
    throw new Error('airtable_create_' + r.status + (typeof type === 'string' ? '_' + type : ''));
  }
}

// ── Brevo ────────────────────────────────────────────────────────────────────
async function brevo(ctx, path, payload) {
  const res = await fetch(BREVO_API + path, {
    method: 'POST',
    headers: { 'api-key': ctx.brevoKey, 'Content-Type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(payload)
  });
  if (!res.ok && res.status !== 204) {
    const data = await res.json().catch(() => ({}));
    const code = String(data.code || '').slice(0, 100).replace(/[^a-zA-Z0-9_.-]/g, '');
    const message = String(data.message || '').slice(0, 240).replace(/[\r\n]/g, ' ');
    throw new Error('brevo_' + path.replace(/\W+/g, '_') + '_' + res.status + ' code=' + code + ' message=' + message);
  }
}

function pick(map, fields) {
  const out = {};
  for (const [k, f] of Object.entries(map)) out[k] = fields[f] || '';
  return out;
}

// ── Studio OS mirror ─────────────────────────────────────────────────────────
// Every form also lands in Studio OS (contacts, consent, timeline). Off unless
// STUDIO_INTAKE_URL and STUDIO_INTAKE_SECRET are set, so the website behaves
// exactly as before until the owner switches it on. The casting form is not
// mirrored: Love Me Like This applications already go straight into Studio OS
// through casting_apply, and that path stays as it is.
//
// STUDIO_CONFIRMATIONS (comma list of form keys, e.g. "newsletter,notify")
// hands a form's confirmation email to Studio OS, whose templates are edited
// there. The website then skips its own Brevo template for that form, unless
// Studio OS could not be reached (then the website sends it, as today).
const STUDIO_KINDS = { notify: 'film_notify', 'coming-soon': 'film_notify', newsletter: 'newsletter', crew: 'crew', inquiry: 'client_inquiry' };

function studioConfigured() { return !!(env('STUDIO_INTAKE_URL') && env('STUDIO_INTAKE_SECRET')); }

function studioOwnsConfirmation(form) {
  if (!studioConfigured() || !STUDIO_KINDS[form]) return false;
  return env('STUDIO_CONFIRMATIONS').split(',').map(s => s.trim()).includes(form);
}

function studioPayload(form, fields, input, wantsNewsletter, confirmation) {
  const sid = String(input.submissionId || '').replace(/[^\w-]/g, '').slice(0, 80);
  const key = 'web:' + form + ':' + (sid.length >= 8 ? sid : (fields.Email + ':' + Math.floor(Date.now() / 60000)).replace(/[^\w.@-]/g, ''));
  const payload = {};
  for (const [k, v] of Object.entries(fields)) if (k !== 'Email' && k !== 'Name') payload[k] = v;
  const film = fields.Film || null;
  return {
    kind: STUDIO_KINDS[form],
    submission_key: key.slice(0, 200),
    email: fields.Email,
    name: fields.Name || null,
    phone: fields.Phone || fields['Phone number'] || null,
    city: fields.City || null,
    website: fields['Resume / Portfolio Link'] || null,
    film,
    role: fields.Role || fields['Role Interested In'] || null,
    payload,
    consent: {
      newsletter: form === 'newsletter' || wantsNewsletter,
      film_updates: form === 'notify' || form === 'coming-soon',
      source: 'bleuskm.com ' + form + ' form',
      text: form === 'newsletter' || wantsNewsletter
        ? 'Opted in to the BLEUSKM Studios newsletter on the bleuskm.com ' + form + ' form.'
        : (film ? 'Asked for updates on ' + film + ' on bleuskm.com.' : null)
    },
    confirmation
  };
}

async function mirrorToStudio(body) {
  const res = await fetch(env('STUDIO_INTAKE_URL'), {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + env('STUDIO_INTAKE_SECRET'), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) throw new Error('studio_intake_' + res.status + '_' + String(data.error || '').replace(/\W/g, ''));
  return data;
}

// ── Main entry ───────────────────────────────────────────────────────────────
// Returns { status, body }. Body never contains Airtable or Brevo data.
async function processSubmission(input, opts = {}) {
  const spec = FORMS[input && input.form];
  if (!spec) return { status: 400, body: { ok: false, error: 'unknown_form' } };
  const raw = input.fields && typeof input.fields === 'object' && !Array.isArray(input.fields) ? input.fields : {};
  const fields = sanitize(spec, raw);

  if (fields.Email && !EMAIL_RE.test(fields.Email)) return { status: 400, body: { ok: false, error: 'invalid_email' } };
  for (const r of spec.required) if (!fields[r]) return { status: 400, body: { ok: false, error: 'missing_' + r.toLowerCase().replace(/\W+/g, '_') } };

  const wantsNewsletter = input.newsletter === true && spec.newsletterOption !== 'none';
  const name = fields.Name || '';

  const plan = [];
  plan.push({ step: 'airtable.create', table: TABLES[spec.table].name, fields: Object.keys(fields) });
  plan.push({ step: 'brevo.contact', list: spec.list.id });
  if (spec.email) plan.push({ step: 'brevo.email', template: spec.email.template });
  if (wantsNewsletter) {
    if (spec.newsletterOption !== 'list-only') plan.push({ step: 'airtable.create', table: 'Newsletter', fields: ['Name', 'Email'] });
    if (spec.newsletterOption !== 'record-and-email') plan.push({ step: 'brevo.contact', list: 2 });
    if (spec.newsletterOption !== 'list-only') plan.push({ step: 'brevo.email', template: 3 });
  }

  if (opts.dryRun) return { status: 200, body: { ok: true, dryRun: true, plan } };

  const ctx = {
    base: env('AIRTABLE_BASE'),
    token: env('AIRTABLE_FORMS_TOKEN') || env('AIRTABLE_TOKEN'),
    brevoKey: env('BREVO_KEY')
  };
  // Diagnostics only: never print the credential, any substring of it, or its hash.
  // Run on actual submissions so this describes the deployed function's environment.
  const rawBrevoKey = process.env.BREVO_KEY;
  console.info('[form-submit] brevo_key_diagnostic', JSON.stringify({
    present: typeof rawBrevoKey === 'string' && rawBrevoKey.length > 0,
    trimmedLength: ctx.brevoKey.length,
    hasLeadingOrTrailingWhitespace: typeof rawBrevoKey === 'string' && rawBrevoKey !== rawBrevoKey.trim(),
    looksLikeBrevoV3Key: ctx.brevoKey.startsWith('xkeysib-'),
    hasSurroundingQuotes: /^['"]|['"]$/.test(ctx.brevoKey),
    hasHeaderPrefix: /^api-key\s*:/i.test(ctx.brevoKey)
  }));
  if (!ctx.base || !ctx.token) return { status: 500, body: { ok: false, error: 'server_not_configured' } };

  // 1) Main record, unless an identical one was just created (double click, retry, refresh).
  let duplicate = false;
  try {
    duplicate = await findDuplicate(ctx, spec, fields);
    if (!duplicate) await createRecord(ctx, spec.table, fields);
  } catch (e) {
    console.error('[form-submit] ' + input.form + ' record failed: ' + e.message);
    return { status: 502, body: { ok: false, error: 'save_failed' } };
  }

  // 2) Studio OS (when switched on). If Studio OS owns this form's
  // confirmation and records it, the website does not send its own.
  let handOff = false;
  if (studioConfigured() && STUDIO_KINDS[input.form]) {
    const owns = studioOwnsConfirmation(input.form) && !!spec.email && !duplicate;
    try {
      await mirrorToStudio(studioPayload(input.form, fields, input, wantsNewsletter, owns ? 'studio' : (spec.email ? 'website' : 'none')));
      handOff = owns;
    } catch (e) {
      console.error('[form-submit] studio mirror failed: ' + e.message);
    }
  }

  // 3) Brevo follow-ups. Emails go out only when a new record was created.
  const warnings = [];
  const run = async (label, fn) => { try { await fn(); } catch (e) { warnings.push(label); console.error('[form-submit] ' + label + ': ' + e.message); } };
  const brevoReady = !!ctx.brevoKey;
  if (!brevoReady) warnings.push('brevo_not_configured');

  if (brevoReady) {
    await run('contact', () => brevo(ctx, '/contacts', {
      email: fields.Email, attributes: Object.assign({ FIRSTNAME: name }, pick(spec.list.attrs, fields)),
      listIds: [spec.list.id], updateEnabled: true
    }));
    if (spec.email && !duplicate && !handOff) {
      await run('email', () => brevo(ctx, '/smtp/email', {
        sender: SENDERS[spec.email.template], to: [{ email: fields.Email, name: name || fields.Email }],
        templateId: spec.email.template, params: pick(spec.email.params, fields)
      }));
    }
  }

  if (wantsNewsletter) {
    let newSubscriber = false;
    if (spec.newsletterOption !== 'list-only') {
      await run('newsletter_record', async () => {
        const nlSpec = FORMS.newsletter;
        const nl = { Name: name, Email: fields.Email };
        if (!(await findDuplicate(ctx, nlSpec, nl))) { await createRecord(ctx, 'newsletter', nl); newSubscriber = true; }
      });
    }
    if (brevoReady && spec.newsletterOption !== 'record-and-email') {
      await run('newsletter_contact', () => brevo(ctx, '/contacts', {
        email: fields.Email, attributes: { FIRSTNAME: name }, listIds: [2], updateEnabled: true
      }));
    }
    if (brevoReady && newSubscriber && spec.newsletterOption !== 'list-only') {
      await run('newsletter_email', () => brevo(ctx, '/smtp/email', {
        sender: SENDERS[3], to: [{ email: fields.Email, name: name || fields.Email }],
        templateId: 3, params: { FIRSTNAME: name }
      }));
    }
  }

  return { status: 200, body: { ok: true, duplicate, warnings } };
}

module.exports = { processSubmission, FORMS, TABLES, _sanitize: sanitize, _studioPayload: studioPayload, _studioOwnsConfirmation: studioOwnsConfirmation };
