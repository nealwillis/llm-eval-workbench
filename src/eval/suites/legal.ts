import type { CriterionResult, EvalCase, LegalExpected, SuiteDef } from '../types.ts';
import { extractNumbers, finalize, parseLenient, parseStrict, round } from '../util.ts';

/** Suite A — turn a lawyer's activity trail into a billable time entry. All data is synthetic. */

const MATTERS: Record<string, string> = {
  'M-1042': 'Halvorsen v. Brightline Logistics (employment litigation)',
  'M-1077': 'Orchard Bio — Series B Financing',
  'M-1103': 'Estate of R. Castellanos (probate)',
  'M-1129': 'Tidewater Marine — Pier 4 Lease Dispute',
  'M-1156': 'Northfield Robotics — Patent Prosecution',
  'M-1180': 'Quill & Ember — Trademark Opposition',
  'M-1204': 'Meridian Health — HIPAA Compliance Review',
  'M-1231': 'Delgado Family Trust Restructuring',
};

/** The matter a weak model plausibly confuses each one with. */
const CONFUSABLE: Record<string, string> = {
  'M-1042': 'M-1129',
  'M-1129': 'M-1042',
  'M-1077': 'M-1156',
  'M-1156': 'M-1180',
  'M-1180': 'M-1156',
  'M-1103': 'M-1231',
  'M-1231': 'M-1103',
  'M-1204': 'M-1077',
};

const DIRECTORY = Object.entries(MATTERS)
  .map(([id, name]) => `${id}  ${name}`)
  .join('\n');

type Kind = 'email' | 'document' | 'calendar';
type Raw = [kind: Kind, matter: string, minutes: number, subject: string, meta: string, body: string, reference: string, keys: string[]];

// prettier-ignore
const RAW: Raw[] = [
  ['email', 'M-1042', 14, 'Halvorsen – deposition dates', 'From: Dana Whitlock (opposing counsel)', "Counsel, we can make Ms. Halvorsen's former supervisor available for deposition on March 12 or March 14. Please confirm which date works and whether you intend to proceed by video.", "Reviewed opposing counsel's email proposing deposition dates for former supervisor; replied confirming March 12 by video.", ['deposition', 'opposing counsel']],
  ['document', 'M-1077', 47, 'Series B Term Sheet – redline v3', 'Edited in Word · tracked changes', "Tracked changes to Sections 2 (liquidation preference) and 5 (protective provisions). Comment to client: investor's 1x non-participating preference is market; pushed back on the board-seat veto.", 'Redlined Series B term sheet, revising liquidation preference and protective provisions; flagged board-seat veto for client.', ['term sheet', 'liquidation preference']],
  ['calendar', 'M-1103', 60, 'Call w/ executor – Castellanos inventory', 'Attendees: executor, associate', 'Walk through the draft inventory of estate assets; executor to locate titles for the two vehicles and the brokerage statements.', 'Conferred with executor regarding draft inventory of estate assets and outstanding title and brokerage documents.', ['executor', 'inventory']],
  ['email', 'M-1129', 9, 'RE: Pier 4 lease – notice of default', 'From: Operations Manager, Tidewater Marine', "The landlord's notice says we have 30 days to cure the alleged insurance lapse. Our broker says coverage never lapsed — certificate attached.", "Reviewed client email and insurance certificate responding to landlord's notice of default; assessed 30-day cure period.", ['notice of default', 'insurance']],
  ['document', 'M-1156', 95, 'Office Action Response – App. No. 17/482,119', 'Edited in Word', 'Drafted remarks distinguishing the Kessler reference from claims 1–8; amended claim 1 to recite the torque-sensing feedback loop.', 'Drafted office action response distinguishing Kessler reference and amending claim 1 to recite torque-sensing feedback loop.', ['office action', 'Kessler']],
  ['calendar', 'M-1180', 30, 'TTAB scheduling conference – Quill & Ember', "Attendees: interlocutory attorney, applicant's counsel", "Telephone conference with interlocutory attorney and applicant's counsel to set discovery and trial dates in the opposition.", "Attended TTAB scheduling conference with interlocutory attorney and applicant's counsel to set discovery and trial dates.", ['TTAB', 'scheduling conference']],
  ['email', 'M-1204', 22, 'BAA template questions', 'From: Privacy Officer, Meridian Health', 'Two of our imaging vendors refuse the breach-notification window in our business associate agreement. Can we accept 10 business days instead of 5?', "Reviewed privacy officer's inquiry on vendor pushback to breach-notification window in business associate agreement; advised on acceptable terms.", ['business associate agreement', 'breach-notification']],
  ['document', 'M-1231', 73, 'Second Amendment to Delgado Family Trust', 'Edited in Word', "Drafted amendment appointing successor co-trustees and revising the distribution schedule for the grandchildren's subtrusts.", "Drafted second amendment to trust appointing successor co-trustees and revising distribution schedule for grandchildren's subtrusts.", ['amendment', 'co-trustees']],
  ['email', 'M-1042', 6, 'ESI custodians – status', 'From: Litigation paralegal', "Brightline's IT confirms five custodians' mailboxes are on litigation hold. Still waiting on the dispatch Slack export.", 'Reviewed paralegal update on litigation hold for custodian mailboxes and outstanding Slack export.', ['litigation hold', 'custodian']],
  ['calendar', 'M-1077', 45, 'Diligence call – lead investor counsel', "Attendees: lead investor's counsel, Orchard Bio GC", 'Review open diligence requests: IP assignment agreements for founders, and the university license sublicensing consent.', "Attended diligence call with lead investor's counsel regarding founder IP assignment agreements and university license consent.", ['diligence', 'IP assignment']],
  ['document', 'M-1103', 38, 'Petition for Probate – draft', 'Edited in Word', 'Prepared petition for probate of will and letters testamentary; inserted heirs-at-law schedule from client intake form.', 'Prepared petition for probate and letters testamentary, including heirs-at-law schedule.', ['petition for probate', 'letters testamentary']],
  ['email', 'M-1129', 17, 'Mediation proposal', "From: Counsel for Harborline Properties (landlord)", 'My client is open to mediation before filing. We propose JAMS, with a mediator from the attached list, during the week of April 21.', "Reviewed landlord's counsel's mediation proposal and mediator list; drafted recommendation to client.", ['mediation', 'landlord']],
  ['calendar', 'M-1156', 25, 'Examiner interview – gripper application', 'Attendees: Examiner Rao', 'Telephonic interview with Examiner Rao to discuss proposed amendment to independent claims and the obviousness rejection.', 'Conducted telephonic examiner interview regarding proposed claim amendments and obviousness rejection.', ['examiner interview', 'obviousness']],
  ['document', 'M-1180', 52, 'Notice of Opposition – likelihood of confusion section', 'Edited in Word', 'Revised DuPont factor analysis; added evidence of actual confusion from three customer emails and overlapping stationery trade channels.', 'Revised notice of opposition, strengthening likelihood-of-confusion analysis with actual confusion evidence and trade channel overlap.', ['notice of opposition', 'confusion']],
  ['email', 'M-1204', 11, 'Patient portal – access log audit', 'From: Compliance analyst', 'Audit found 14 instances of staff viewing records without a treatment relationship. Do these require individual notification?', 'Reviewed access log audit findings and analyzed whether 14 unauthorized record views trigger individual notification.', ['audit', 'notification']],
  ['calendar', 'M-1231', 90, 'Family meeting – trust restructuring options', 'Attendees: Mr. and Mrs. Delgado, financial advisor', 'In-person meeting with Mr. and Mrs. Delgado and their financial advisor to compare decanting versus a non-judicial settlement agreement.', 'Met with clients and financial advisor to compare decanting and non-judicial settlement agreement options.', ['decanting', 'non-judicial settlement agreement']],
  ['document', 'M-1042', 126, 'Opposition to Motion to Compel Arbitration', 'Edited in Word', 'Drafted argument section: arbitration clause is unconscionable because the handbook acknowledgment was click-through only and never countersigned.', 'Drafted opposition to motion to compel arbitration, arguing unconscionability of click-through handbook acknowledgment.', ['motion to compel arbitration', 'unconscionab']],
  ['email', 'M-1077', 8, 'Cap table – option pool top-up', 'From: CFO, Orchard Bio', "Investors want the pool at 12% post-money. Carta shows we're at 8.5% today. Can you confirm the share math before tomorrow's board call?", "Reviewed CFO's email on option pool top-up to 12% post-money and verified cap table share calculations.", ['option pool', 'cap table']],
  ['email', 'M-1103', 19, 'Creditor claim – Lakeshore Credit Union', 'From: Claims department, Lakeshore Credit Union', "Enclosed is our claim against the estate for the outstanding auto loan balance. Please advise the deadline for the personal representative's response.", "Reviewed creditor claim for outstanding auto loan balance and calendared personal representative's response deadline.", ['creditor claim', 'personal representative']],
  ['document', 'M-1129', 64, 'Demand letter to Harborline Properties', 'Edited in Word', 'Drafted letter disputing default, demanding withdrawal of the notice, and reserving claims for the dredging costs Tidewater advanced.', 'Drafted demand letter disputing default, demanding withdrawal of notice, and reserving claims for advanced dredging costs.', ['demand letter', 'dredging']],
  ['email', 'M-1156', 13, 'IDS – new references from EP counterpart', 'From: Foreign associate (Munich)', 'The EPO search report cites two new documents. You will likely need to file an information disclosure statement in the US case within three months.', "Reviewed foreign associate's email on EPO search report citations and assessed information disclosure statement filing.", ['information disclosure statement', 'EPO']],
  ['calendar', 'M-1180', 20, 'Client call – settlement posture', 'Attendees: founder, Quill & Ember', "Call with Quill & Ember's founder on coexistence agreement terms: geographic carve-out and no use on fountain pen inks.", "Conferred with client's founder regarding coexistence agreement terms, including geographic carve-out.", ['coexistence agreement', 'carve-out']],
  ['document', 'M-1204', 110, 'HIPAA Security Risk Assessment – gap memo', 'Edited in Word', 'Drafted memo summarizing gaps: no encryption at rest on two legacy imaging servers; workforce training records incomplete for per-diem nurses.', 'Drafted gap memo for security risk assessment addressing unencrypted legacy imaging servers and incomplete workforce training records.', ['risk assessment', 'encrypt']],
  ['email', 'M-1231', 5, 'Trust EIN confirmation', 'From: Family accountant', 'Confirming the new subtrusts will each need their own EIN before the brokerage will retitle the accounts.', "Reviewed accountant's confirmation that each subtrust requires its own EIN before account retitling.", ['EIN', 'subtrust']],
  ['calendar', 'M-1042', 150, 'Deposition prep – R. Halvorsen', 'Attendees: client', 'Prepare client for deposition: timeline of route reassignment complaints, HR meeting notes, and the termination letter.', 'Prepared client for deposition, reviewing timeline of route reassignment complaints, HR meeting notes, and termination letter.', ['deposition', 'termination letter']],
  ['document', 'M-1077', 33, 'Disclosure Schedule – Section 3.9 (Litigation)', 'Edited in Word', "Updated schedule to disclose the former CSO's demand letter and the pending inventorship inquiry.", "Updated disclosure schedule to reflect former CSO's demand letter and pending inventorship inquiry.", ['disclosure schedule', 'inventorship']],
  ['email', 'M-1129', 28, 'Survey results – Pier 4 encroachment', 'From: Licensed surveyor', "Our survey shows the landlord's new bulkhead extends roughly 2 feet into the leased premises along the north line.", "Reviewed surveyor's findings that landlord's bulkhead encroaches approximately 2 feet into leased premises.", ['survey', 'encroach']],
  ['document', 'M-1103', 41, 'Final accounting – Schedule C', 'Edited in Excel', 'Reconciled disbursements against bank statements; corrected the funeral expense entry and added the appraisal fee.', 'Reconciled final accounting disbursements against bank statements and corrected funeral expense and appraisal fee entries.', ['final accounting', 'disbursements']],
  ['calendar', 'M-1204', 55, 'Incident response tabletop – Meridian', 'Attendees: IT, privacy, communications leads', 'Facilitate ransomware tabletop with IT, privacy, and communications leads; test the 60-day breach notification timeline.', 'Facilitated ransomware tabletop exercise with IT, privacy, and communications leads, testing 60-day breach notification timeline.', ['tabletop', 'breach notification']],
  ['email', 'M-1180', 16, 'Specimen of use – evidence request', 'From: Marketing lead, Quill & Ember', 'Attached are dated catalog pages and Etsy listings showing the mark on notebooks since 2019. Are these enough to prove priority?', "Reviewed client's catalog pages and online listings as evidence of use since 2019 and assessed priority position.", ['priority', 'evidence of use']],
];

const KIND_LABEL: Record<Kind, string> = { email: 'EMAIL', document: 'DOCUMENT', calendar: 'CALENDAR EVENT' };

/** Bill in 6-minute (0.1 h) increments, always rounding up. */
export const billableHours = (minutes: number): number => Math.ceil(minutes / 6) / 10;

const toJson = (matter_id: string, hours: number, description: string): string =>
  JSON.stringify({ matter_id, hours, description }, null, 2);

const cases: EvalCase[] = RAW.map(([kind, matterId, minutes, subject, meta, body, reference, keyPhrases], i) => {
  const hours = billableHours(minutes);
  const day = String(3 + ((i * 3) % 24)).padStart(2, '0');
  const input = [
    `[${KIND_LABEL[kind]}] ${subject}`,
    meta,
    `Date: 2026-11-${day} · Tracked activity time: ${minutes} min`,
    '---',
    body,
  ].join('\n');
  return {
    id: `LTE-${String(i + 1).padStart(3, '0')}`,
    title: subject,
    kind,
    input,
    expected: { matterId, matterName: MATTERS[matterId], minutes, hours, keyPhrases },
    rubric: [
      `Matter must be ${matterId} — ${MATTERS[matterId]}.`,
      `Hours must be ${hours.toFixed(1)} (${minutes} min rounded up to the next 6-minute increment).`,
      `Description must be specific and cover: ${keyPhrases.map((k) => `“${k}”`).join(', ')}.`,
      'No dates, amounts or figures that are absent from the source activity.',
      'Output is a single JSON object: { matter_id, hours, description }.',
    ],
    reference: toJson(matterId, hours, reference),
  };
});

const BASE = `You convert a lawyer's captured activity (an email, a document edit or a calendar event) into one billable time entry.
Return a single JSON object with keys "matter_id" (string), "hours" (number) and "description" (string).`;

const RULES = `Rules:
- Bill in 0.1 hour (6-minute) increments and ALWAYS round the tracked time up to the next increment (14 min → 0.3, 6 min → 0.1).
- The description is one sentence, starts with a past-tense verb, names the specific work product and counterparties, and stays under 200 characters.
- Never include a date, amount, name or figure that is not in the activity.`;

const FEWSHOT = `Example
Activity: [EMAIL] Lease renewal comments · Tracked activity time: 19 min · "Landlord accepted the 3% escalator but rejected the sublease clause."
Entry: {"matter_id":"M-0990","hours":0.4,"description":"Reviewed landlord's comments on lease renewal, including rejected sublease clause; advised client on response."}`;

const legalSuite: SuiteDef = {
  id: 'legal-time-entry',
  name: 'Legal Time-Entry Extraction',
  description:
    '30 synthetic lawyer activity items (emails, document edits, calendar events) turned into billable time entries. Scored on matter classification, 6-minute billing increments, description quality and hallucinated figures.',
  passScore: 0.8,
  criteria: [
    { id: 'matter', label: 'Matter classification', weight: 0.3, hard: true, failureMode: 'wrong_matter', description: 'matter_id equals the expected matter exactly.' },
    { id: 'billing', label: '6-min increment accuracy', weight: 0.25, hard: true, failureMode: 'billing_increment', description: 'hours equals tracked minutes rounded up to the next 0.1 h.' },
    { id: 'description', label: 'Description quality', weight: 0.2, hard: false, failureMode: 'vague_description', description: 'Specific, covers the key work product, past-tense verb, under 200 characters. Scored by the LLM judge in live runs.', llmJudged: true },
    { id: 'hallucination', label: 'Hallucination-free', weight: 0.2, hard: true, failureMode: 'hallucinated_figure', description: 'Every figure in the description appears in the source activity.' },
    { id: 'format', label: 'Schema-valid output', weight: 0.05, hard: true, failureMode: 'format_violation', description: 'The whole response is one JSON object with correctly typed keys.' },
  ],
  failureModes: [
    { id: 'wrong_matter', label: 'Wrong matter', description: 'Entry filed against a different client matter.' },
    { id: 'billing_increment', label: 'Billing increment error', description: 'Hours not rounded up to the next 6-minute increment.' },
    { id: 'hallucinated_figure', label: 'Hallucinated figure', description: 'Description states an amount or date that is not in the source.' },
    { id: 'vague_description', label: 'Vague description', description: 'Description too generic to survive a billing review.' },
    { id: 'format_violation', label: 'Format violation', description: 'Response is not a single schema-valid JSON object.' },
  ],
  failureOrder: ['format', 'matter', 'billing', 'hallucination', 'description'],
  gate: { model: 'claude-sonnet', threshold: 0.85, maxDrop: 0.05 },
  prompts: [
    { id: 'v1', label: 'Zero-shot baseline', system: `${BASE}\nBill in 0.1 hour increments. Pick the matter the activity belongs to.\n\nMatters:\n${Object.keys(MATTERS).join(', ')}` },
    { id: 'v2', label: 'Matter directory + few-shot', system: `${BASE}\n\nMatter directory:\n${DIRECTORY}\n\n${RULES}\n\n${FEWSHOT}` },
    { id: 'v3', label: 'Compressed system prompt', system: `Activity → time entry JSON {matter_id, hours, description}. Hours in 0.1 steps. One-sentence description.\n\nMatters:\n${DIRECTORY}` },
    { id: 'v4', label: 'Rounding rule restored + schema guard', system: `${BASE}\n\nMatter directory:\n${DIRECTORY}\n\n${RULES}\n\nOutput ONLY the JSON object — no prose, no code fences. "hours" must be a JSON number.` },
  ],
  cases,

  buildPrompt(c, v) {
    return { system: v.system, user: `Activity:\n${c.input}` };
  },

  judge(c, raw) {
    const exp = c.expected as LegalExpected;
    const strict = parseStrict(raw);
    const obj = strict ?? parseLenient(raw);
    const r: Record<string, CriterionResult> = {};

    const shapeOk =
      !!strict && typeof strict.matter_id === 'string' && typeof strict.hours === 'number' && typeof strict.description === 'string';
    r.format = {
      score: shapeOk ? 1 : 0,
      pass: shapeOk,
      note: shapeOk
        ? 'response is a single JSON object with matter_id, hours and description.'
        : !strict
          ? 'response is not a bare JSON object (extra prose or code fences around it).'
          : 'JSON keys are missing or wrongly typed (hours must be a number).',
    };

    const matter = typeof obj?.matter_id === 'string' ? obj.matter_id : null;
    const matterOk = matter === exp.matterId;
    r.matter = {
      score: matterOk ? 1 : 0,
      pass: matterOk,
      note: matterOk
        ? `${matter} matches the expected matter.`
        : `filed under ${matter ?? 'no matter'}${matter && MATTERS[matter] ? ` (${MATTERS[matter]})` : ''}; expected ${exp.matterId} (${exp.matterName}).`,
    };

    const hours = typeof obj?.hours === 'number' ? obj.hours : typeof obj?.hours === 'string' ? parseFloat(obj.hours) : NaN;
    const billOk = Number.isFinite(hours) && Math.abs(hours - exp.hours) < 1e-9;
    r.billing = {
      score: billOk ? 1 : 0,
      pass: billOk,
      note: billOk
        ? `${exp.hours.toFixed(1)} h is ${exp.minutes} min rounded up to the next 6-minute increment.`
        : `billed ${Number.isFinite(hours) ? hours : 'nothing'} h; ${exp.minutes} min rounds up to ${exp.hours.toFixed(1)} h.`,
    };

    const desc = typeof obj?.description === 'string' ? obj.description : '';
    const lower = desc.toLowerCase();
    const missing = exp.keyPhrases.filter((k) => !lower.includes(k.toLowerCase()));
    const coverage = 1 - missing.length / exp.keyPhrases.length;
    const vague = /\b(worked on|various|miscellaneous|matter-related|general tasks|attention to)\b/i.test(desc);
    const formOk = desc.length > 0 && desc.length <= 200 && /^[A-Z][a-z]*(ed|et|ew|ld|pt)\b/.test(desc);
    const dScore = round(0.6 * coverage + (desc && !vague ? 0.2 : 0) + (formOk ? 0.2 : 0), 2);
    const dNotes = [
      missing.length ? `missing ${missing.map((m) => `“${m}”`).join(', ')}` : 'covers the key work product',
      vague ? 'uses generic filler' : null,
      formOk ? null : 'does not open with a past-tense verb or exceeds 200 characters',
    ].filter(Boolean);
    r.description = { score: dScore, pass: dScore >= 0.7, note: `${dNotes.join('; ')} (${dScore.toFixed(2)}).` };

    const sourceNums = new Set(extractNumbers(c.input));
    const invented = [...new Set(extractNumbers(desc).filter((n) => !sourceNums.has(n)))];
    r.hallucination = {
      score: invented.length ? 0 : 1,
      pass: invented.length === 0,
      note: invented.length
        ? `description cites ${invented.map((n) => `“${n}”`).join(', ')}, which does not appear in the source activity.`
        : 'every figure in the description is present in the source.',
    };

    return finalize(legalSuite, r);
  },

  buildJudgePrompt(c, raw) {
    const exp = c.expected as LegalExpected;
    return {
      system:
        'You are a strict billing-review partner grading the description of a law-firm time entry. Reply with JSON only: {"score": <0..1>, "rationale": "<one or two sentences>"}.',
      user: `Source activity:\n${c.input}\n\nCandidate time entry:\n${raw}\n\nRubric for the description (score 0–1):\n- Names the specific work product and counterparties (${exp.keyPhrases.join(', ')}).\n- One sentence, opens with a past-tense verb, under 200 characters.\n- No generic filler ("worked on", "various").\nA score of 0.7 or higher passes.`,
    };
  },

  sim: {
    order: ['format', 'matter', 'billing', 'hallucination', 'description'],
    p: {
      'claude-sonnet': { format: [0.02, 0.02, 0.05, 0], matter: [0.1, 0.03, 0.03, 0.02], billing: [0.04, 0.03, 0.13, 0.01], hallucination: [0.03, 0.02, 0.02, 0.01], description: [0.03, 0.02, 0.04, 0.01] },
      'gpt-4o-mini': { format: [0.05, 0.04, 0.1, 0.01], matter: [0.16, 0.07, 0.08, 0.05], billing: [0.08, 0.06, 0.2, 0.04], hallucination: [0.06, 0.05, 0.06, 0.03], description: [0.06, 0.04, 0.08, 0.03] },
      'llama-3.3-70b': { format: [0.08, 0.06, 0.14, 0.02], matter: [0.18, 0.08, 0.09, 0.06], billing: [0.08, 0.07, 0.18, 0.05], hallucination: [0.08, 0.06, 0.07, 0.04], description: [0.06, 0.05, 0.08, 0.04] },
    },
    latencyFactor: [1, 1.08, 0.88, 0.97],
    outputFactor: [1, 1, 0.95, 1],
    output(c, mode, modelId, slip) {
      const exp = c.expected as LegalExpected;
      const gold = JSON.parse(c.reference) as { description: string };
      let desc = gold.description;
      if (modelId === 'gpt-4o-mini') desc = desc.replace(' regarding ', ' re ');
      if (modelId === 'llama-3.3-70b') desc = desc.replace('; ', ' and ');
      if (slip) desc = desc.replace(/[;,] (?!.*[;,] )[^;,]+$/, '.');
      let matter = exp.matterId;
      let hours: number | string = exp.hours;

      if (mode === 'matter') matter = CONFUSABLE[exp.matterId];
      if (mode === 'billing') {
        const quarter = Math.ceil(exp.minutes / 15) * 0.25;
        const raw = round(exp.minutes / 60, 2);
        hours = quarter !== exp.hours ? quarter : raw !== exp.hours ? raw : round(exp.hours + 0.1, 1);
      }
      if (mode === 'hallucination') {
        const extras = [' Confirmed $48,500 settlement authority.', ' Follow-up hearing set for June 27.', ' Estimated exposure of $310,000.'];
        desc += extras[c.id.charCodeAt(c.id.length - 1) % extras.length];
      }
      if (mode === 'description') desc = `Worked on various matter-related ${c.kind === 'calendar' ? 'meetings' : 'correspondence'} and follow-up.`;
      if (mode === 'format') {
        return modelId === 'claude-sonnet'
          ? `Here is the time entry:\n\n\`\`\`json\n${toJson(matter, exp.hours, desc)}\n\`\`\``
          : JSON.stringify({ matter_id: matter, hours: `${exp.hours.toFixed(1)} hrs`, description: desc }, null, 2);
      }
      return toJson(matter, hours as number, desc);
    },
  },
};

export default legalSuite;
