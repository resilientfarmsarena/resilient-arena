'use strict';

/* ==================================================================
   The Jobs table in the hiring base, as the public hiring pages read it.

   One row is one job. The Resilient Arena app writes the rows, a person
   can also edit them straight in Airtable, and this module is the only
   place on the website that knows the table's shape. Nothing outside
   the whitelist below is ever requested, so Internal Notes and the
   applicant links cannot reach a page by accident.

   Filename starts with an underscore so Vercel treats it as a plain
   module and not as a routable endpoint.
   ================================================================== */

const { HIRING_BASE, airtableRequest } = require('./_airtable');

const TABLE = process.env.AIRTABLE_JOBS_TABLE || 'tblgINFG3fTEMw8B1';

const F = {
  title:        'fldZgO075Voxbu9xk',
  status:       'fldbOb3qEQkv37tZ4',
  slug:         'fldnnuIHfiGKi67Lf', // "Web Address Name"
  order:        'fldZfwowWA9rC7nVe',
  type:         'fldrPHtU80Mk5PNrN',
  location:     'fld2pyjzn1HQs0FL9',
  photo:        'fld9R9FBDbegGOx5i',
  summary:      'fldgvrnTXyOWz8GXs',
  schedule:     'fld6uCuhIZZ9AhRXb',
  pay:          'fldbxNFhy7HLulzGK',
  /* W-2 or 1099 lives in two columns. "Hire As" is the one the app's
     job editor sets, so it is read first. "W-2 or 1099" is the older
     column and still counts for a job typed straight into Airtable. */
  hireAs:       'fldZ0kR6Gz24Wn1Iq',
  taxForm:      'fldpSadF0fdDYGBCu', // "W-2 or 1099"
  need:         'fldsj51PZUhLHA1dV',
  future:       'fldfGqv55Gh9f4RpN', // "Where It Can Go"
  intro:        'fld8KL16eAgxzl4Zz',
  oppHeading:   'fldASewfU3gdgumgM',
  oppIntro:     'fldAvz5BAtGqv7fBv',
  steps:        'fldGS6LRp1Q7SRKA7',
  oppClosing:   'fldgb4rQ3kwygV12F',
  bigNumber:    'fld5WuhfI4bgjZfpA',
  bigLabel:     'fldptCudBlinDq4Rt',
  bigText:      'flduYgArcwV5KU8Nu',
  dutiesHeading:'fldYkBsJF2J0VvOuA',
  dutiesIntro:  'fldzf8mtJbitM64mA',
  duties:       'fldPwmshR5A97NEG2',
  dutiesNote:   'fld5hOFyYlwepUAdS',
  promisesHeading: 'fldvDUN2MypCmpMu7',
  promises:     'fldMw3kuXZcGldAjx',
  fitHeading:   'fldNyjm0vNR2kG9pM',
  fit:          'fldIbgi84sZvvXfCp',
  fitClosing:   'fldZWEVTEXFbE2UJb',
  /* Read only for the search engine job listing data, which has to
     carry a posting date. Never printed on a page. */
  datePosted:   'flduh6jP3WXHsCVHG',
  /* "Date Closed": the day the app marked the job Filled, as a plain
     calendar date. Read for one thing only, the thirty days a filled
     job stays on the website. */
  dateClosed:   'fldBa6vmqYnXoYyCB',
  /* Sections of the job page switched off in the app's job editor.
     Their text stays in the fields above so a section can be switched
     back on. */
  sectionsOff:  'fldDwme906fHnLfTN',
  /* "Physical Demands": one demand per line, set in the app. Each line
     becomes a yes-or-no question on the application form. The website
     only reads it. */
  physical:     'fldliFrXdJ4YtmeOB',
};

/* How many times each job page has been opened: two number columns the
   website adds to and the app shows. Kept apart from F because no page
   reads them; only addView below does. */
const VIEWS = {
  views:    'fldzP2bgwF80g7IcL', // "Page Views"
  visitors: 'fldNeoLAukb0RZ4S5', // "Visitors"
};

/* What a job's link may end in. The Address Check formula in Airtable
   holds people to the same pattern. */
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const EM = String.fromCharCode(0x2014);
const EM_RE = new RegExp('\\s*' + EM + '\\s*', 'g');

/* One clean string. The site rule against em dashes is applied here as
   well as in the app, because a job can also be typed into Airtable by
   hand and the rule should not depend on who did the typing. */
function text(v) {
  if (v === undefined || v === null) return '';
  return String(v).replace(/\r\n?/g, '\n').replace(EM_RE, ' - ').trim();
}

/* A paragraph field. Every line break starts a new paragraph, so it
   reads right whether the writer left a blank line between them or
   only pressed Enter once. */
function paragraphs(v) {
  return text(v).split(/\n+/).map((s) => s.trim()).filter(Boolean);
}

/* A list field: Duties, Promises, Fit List. Items are separated by a
   blank line. Inside an item the first line is the heading and the
   rest is the detail. */
function items(v) {
  return text(v).split(/\n\s*\n/).map((block) => {
    const lines = block.split('\n').map((s) => s.trim()).filter(Boolean);
    return { heading: lines[0] || '', detail: lines.slice(1).join(' ') };
  }).filter((it) => it.heading);
}

/* Growth Steps carries one more line at the top of each item, the
   timing, such as "Right now". A step typed with only two lines is
   taken as a heading and its detail rather than dropped. */
function steps(v) {
  return text(v).split(/\n\s*\n/).map((block) => {
    const lines = block.split('\n').map((s) => s.trim()).filter(Boolean);
    if (lines.length >= 3) {
      return { when: lines[0], heading: lines[1], detail: lines.slice(2).join(' ') };
    }
    return { when: '', heading: lines[0] || '', detail: lines.slice(1).join(' ') };
  }).filter((it) => it.heading);
}

/* First attachment only. Airtable's file links expire after a couple of
   hours, which is fine here because the pages are rebuilt far more
   often than that. The large thumbnail is what the list card shows: a
   photo straight off a phone would be several megabytes. */
function photo(v) {
  const a = Array.isArray(v) ? v[0] : null;
  if (!a || !a.url || !/^image\//i.test(a.type || '')) return null;
  const large = a.thumbnails && a.thumbnails.large;
  return { url: (large && large.url) || a.url };
}

/* What each option in Sections Off empties. A section with nothing in
   it is left off the page, and out of the search engine job listing
   data, without either of them having to know the column exists. */
const SECTIONS = {
  'the opportunity':    { oppHeading: '', oppIntro: [], steps: [], oppClosing: [] },
  'big number':         { bigNumber: '', bigLabel: '', bigText: [] },
  'what they would do': { dutiesHeading: '', dutiesIntro: [], duties: [], dutiesNote: [] },
  'what we promise':    { promisesHeading: '', promises: [] },
  'who fits':           { fitHeading: '', fit: [], fitClosing: [] },
};

function shape(record) {
  const f = record.fields || {};
  const order = Number(f[F.order]);
  const off = (Array.isArray(f[F.sectionsOff]) ? f[F.sectionsOff] : [])
    .map((name) => SECTIONS[text(name).toLowerCase()])
    .filter(Boolean);
  return Object.assign({
    id: record.id,
    created: record.createdTime || '',
    title: text(f[F.title]),
    status: text(f[F.status]),
    slug: text(f[F.slug]).toLowerCase(),
    order: Number.isFinite(order) ? order : Number.MAX_SAFE_INTEGER,
    type: text(f[F.type]),
    location: text(f[F.location]),
    photo: photo(f[F.photo]),
    summary: paragraphs(f[F.summary]).join(' '),
    schedule: text(f[F.schedule]),
    pay: text(f[F.pay]),
    taxForm: text(f[F.hireAs]) || text(f[F.taxForm]),
    need: text(f[F.need]),
    future: text(f[F.future]),
    intro: paragraphs(f[F.intro]),
    oppHeading: text(f[F.oppHeading]),
    oppIntro: paragraphs(f[F.oppIntro]),
    steps: steps(f[F.steps]),
    oppClosing: paragraphs(f[F.oppClosing]),
    bigNumber: text(f[F.bigNumber]),
    bigLabel: text(f[F.bigLabel]),
    bigText: paragraphs(f[F.bigText]),
    dutiesHeading: text(f[F.dutiesHeading]),
    dutiesIntro: paragraphs(f[F.dutiesIntro]),
    duties: items(f[F.duties]),
    dutiesNote: paragraphs(f[F.dutiesNote]),
    promisesHeading: text(f[F.promisesHeading]),
    promises: items(f[F.promises]),
    fitHeading: text(f[F.fitHeading]),
    fit: items(f[F.fit]),
    fitClosing: paragraphs(f[F.fitClosing]),
    datePosted: text(f[F.datePosted]),
    dateClosed: text(f[F.dateClosed]),
    physical: paragraphs(f[F.physical]),
  }, ...off);
}

/* Every job in the table, whatever its status. The table is a handful
   of rows, so it is read whole and filtered here rather than with a
   formula, which would address the columns by name and break the day
   someone renames one. */
async function fetchJobs() {
  const query = new URLSearchParams();
  Object.values(F).forEach((id) => query.append('fields[]', id));
  query.set('returnFieldsByFieldId', 'true');

  const jobs = [];
  let offset;
  do {
    if (offset) query.set('offset', offset);
    const data = await airtableRequest(HIRING_BASE, TABLE, { query });
    (data.records || []).forEach((r) => jobs.push(shape(r)));
    offset = data.offset;
  } while (offset && jobs.length < 500);

  return jobs.filter((j) => j.title);
}

/* The public list: open jobs with a usable link, in List Order. */
function openJobs(jobs) {
  return jobs
    .filter((j) => j.status === 'Open' && SLUG_RE.test(j.slug))
    .sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
}

/* STATUS. The Status column holds one of four words, and the website
   goes by the word itself, never by the column's list of choices:

     Draft    not posted. Its link is page not found.
     Open     listed, full page, application form.
     Filled   someone was hired. Stays up for thirty days, marked
              filled, with no way to apply, then comes off by itself.
     Closed   taken down. Off the list at once; its link says the
              position is no longer open.

   Any other word, or none, is treated like a job that is not there.

   Nothing changes a Filled job's status when its thirty days run out.
   The date is checked every time the table is read. */
const FILLED_DAYS = 30;

/* Today's date where the arena is, as YYYY-MM-DD. en-CA prints a date
   in exactly that shape. */
const TEXAS_DAY = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit',
});
function todayInTexas(now = new Date()) {
  return TEXAS_DAY.format(now);
}

/* The last day a filled job shows: Date Closed plus thirty days. Both
   are plain calendar dates, so the sum is done on the date alone, with
   no clock or time zone in it. Empty when Date Closed is missing or is
   not a date, which reads as already past. */
function filledThrough(job) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(job.dateClosed || '');
  if (!m) return '';
  const last = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + FILLED_DAYS));
  return Number.isNaN(last.getTime()) ? '' : last.toISOString().slice(0, 10);
}

/* A Filled job that is still inside its thirty days. */
function showsFilled(job, today = todayInTexas()) {
  if (!job || job.status !== 'Filled') return false;
  const last = filledThrough(job);
  return !!last && today <= last;
}

/* For the public list, after the open jobs: filled jobs still inside
   their thirty days, the most recently filled first. */
function filledJobs(jobs, today = todayInTexas()) {
  return jobs
    .filter((j) => showsFilled(j, today) && SLUG_RE.test(j.slug))
    .sort((a, b) => b.dateClosed.localeCompare(a.dateClosed) || a.title.localeCompare(b.title));
}

/* Link names a job used to have. A link that was texted, posted or
   printed keeps working after a rename: the page forwards to the new
   name, and an application or a visit sent under the old name still
   lands on the job. Old name on the left, the name it has now on the
   right. A name still in use by a job always wins over this list. */
const RENAMED = {
  caretaker: 'ranch-hand', // Arena & Grounds Caretaker became Ranch Hand, 12/8/2026
};

/* One job by its link name. If two rows were ever given the same name,
   the open one wins, then the filled one, then the closed one, so a
   stray draft can never hide a job that is posted. */
function findJob(jobs, slug) {
  const rank = { Open: 0, Filled: 1, Closed: 2 };
  const named = (name) => jobs
    .filter((j) => j.slug === name)
    .sort((a, b) => (rank[a.status] ?? 3) - (rank[b.status] ?? 3))[0] || null;
  return named(slug) || (RENAMED[slug] ? named(RENAMED[slug]) : null);
}

/* Adds one to a job's Page Views, and to Visitors when it is this
   person's first look. Airtable cannot add to a number in place, so the
   count is read and written back, and the queue keeps two views that
   land on the same server from reading the same number. Resolves to
   whether the view was counted. */
let viewQueue = Promise.resolve();
let noViewColumnsUntil = 0;

function addView(recordId, first) {
  const run = viewQueue.then(() => addViewNow(recordId, first));
  viewQueue = run.catch(() => {});
  return run;
}

async function addViewNow(recordId, first) {
  if (Date.now() < noViewColumnsUntil) return false;

  const query = new URLSearchParams();
  query.append('fields[]', VIEWS.views);
  query.append('fields[]', VIEWS.visitors);
  query.set('returnFieldsByFieldId', 'true');
  query.set('filterByFormula', `RECORD_ID()='${recordId}'`);

  let data;
  try {
    data = await airtableRequest(HIRING_BASE, TABLE, { query });
  } catch (err) {
    /* 422 is how Airtable says it does not know a column, which would
       mean one of the two was deleted. Stop asking for a while: the
       base is shared with the app and has a limit on requests per
       second. */
    if (err && err.status === 422) noViewColumnsUntil = Date.now() + 10 * 60 * 1000;
    throw err;
  }

  const record = (data.records || [])[0];
  if (!record) return false;
  const now = record.fields || {};
  const count = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

  const fields = { [VIEWS.views]: count(now[VIEWS.views]) + 1 };
  if (first) fields[VIEWS.visitors] = count(now[VIEWS.visitors]) + 1;
  await airtableRequest(HIRING_BASE, TABLE, {
    method: 'PATCH',
    body: { records: [{ id: recordId, fields }] },
  });
  return true;
}

module.exports = { SLUG_RE, fetchJobs, openJobs, filledJobs, showsFilled, findJob, addView };
