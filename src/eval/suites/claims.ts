import type { ClaimsExpected, CriterionResult, EvalCase, SuiteDef } from '../types.ts';
import { extractNumbers, finalize, jaccard, normalize, parseLenient, parseStrict, round } from '../util.ts';

/** Suite B — extract grounded, quoted claims from expert-interview snippets. All data is synthetic. */

type Claim = { claim: string; quote: string };
type Raw = [expert: string, topic: string, question: string, answer: string, claims: [string, string][]];

// prettier-ignore
const RAW: Raw[] = [
  ['Former VP Supply Chain, mid-market grocery chain', 'Cold-chain logistics', 'How did the switch to regional carriers affect spoilage?', 'Honestly it was night and day. Spoilage on produce dropped from about 7% to under 4% within two quarters. The trade-off was cost: our per-pallet rate went up roughly 12%, which finance hated until they saw the shrink numbers.', [['Produce spoilage fell from about 7% to under 4% within two quarters of switching to regional carriers.', 'Spoilage on produce dropped from about 7% to under 4% within two quarters'], ['Per-pallet shipping rates rose roughly 12% after the switch.', 'our per-pallet rate went up roughly 12%']]],
  ['Head of Procurement, regional hospital system', 'GPO contracting', 'How much of your spend goes through the GPO?', 'Roughly 65% of med-surg spend runs through the GPO contract. The other third we negotiate directly, mostly orthopedic implants, where we got 18% off list by committing to two vendors.', [['Roughly 65% of med-surg spend runs through the GPO contract.', 'Roughly 65% of med-surg spend runs through the GPO contract'], ['The system obtained 18% off list on orthopedic implants by committing to two vendors.', 'we got 18% off list by committing to two vendors']]],
  ['Ex-Director of Sales Ops, HR SaaS vendor', 'Enterprise sales cycles', 'What changed in deal cycles last year?', 'Cycles stretched. Our median enterprise deal went from 94 days to about 140. Legal and security review alone now eats five to six weeks, and almost every deal over $100K needs CFO sign-off.', [['The median enterprise deal cycle lengthened from 94 days to about 140.', 'Our median enterprise deal went from 94 days to about 140'], ['Nearly every deal above $100K requires CFO sign-off.', 'almost every deal over $100K needs CFO sign-off']]],
  ['Plant Manager, tier-2 automotive supplier', 'EV transition', 'How exposed is your plant to ICE volume declines?', "About 40% of our revenue is still tied to exhaust components. We've retooled two of five lines for battery enclosures, but those lines run at maybe 55% utilization because the OEM launch slipped.", [['About 40% of plant revenue remains tied to exhaust components.', 'About 40% of our revenue is still tied to exhaust components'], ['The retooled battery-enclosure lines run at roughly 55% utilization because of a delayed OEM launch.', 'those lines run at maybe 55% utilization because the OEM launch slipped']]],
  ['Former Category Manager, national pet retailer', 'Private label', 'How is private label performing?', "Private label is the margin engine. It's 22% of units but closer to 31% of gross profit. Where it struggles is premium dry food — customers still trust the vet-recommended brands there.", [['Private label accounts for 22% of units but about 31% of gross profit.', "It's 22% of units but closer to 31% of gross profit"], ['Private label underperforms in premium dry food, where customers favor vet-recommended brands.', 'customers still trust the vet-recommended brands there']]],
  ['CISO, regional bank', 'Security tooling consolidation', 'Are you consolidating vendors?', 'Yes, aggressively. We went from 43 security tools to 27 in eighteen months. The savings were real, about $1.2 million annually, but the bigger win was analyst time.', [['The bank reduced its security tools from 43 to 27 over eighteen months.', 'We went from 43 security tools to 27 in eighteen months'], ['Consolidation saved about $1.2 million annually.', 'about $1.2 million annually']]],
  ['Operations Lead, last-mile delivery startup', 'Driver retention', 'What does driver churn look like?', "It's brutal. We lose about 60% of new drivers inside the first 90 days. The ones who make it past that mark tend to stay, and guaranteed minimum pay cut early churn by roughly a quarter in our pilot city.", [['About 60% of new drivers leave within the first 90 days.', 'We lose about 60% of new drivers inside the first 90 days'], ['Guaranteed minimum pay reduced early churn by roughly a quarter in the pilot city.', 'guaranteed minimum pay cut early churn by roughly a quarter in our pilot city']]],
  ['Former Pricing Director, industrial distributor', 'Price increases', 'How did customers respond to the last price increase?', 'Better than we feared. We pushed a 6% list increase and realized about 4.5% after negotiated exceptions. We lost maybe a dozen accounts, all under $50K a year.', [['A 6% list price increase yielded about 4.5% realized after exceptions.', 'We pushed a 6% list increase and realized about 4.5% after negotiated exceptions'], ['The distributor lost about a dozen accounts, each under $50K a year.', 'We lost maybe a dozen accounts, all under $50K a year']]],
  ['Clinical Director, outpatient physical therapy group', 'No-show rates', 'What moved the needle on no-shows?', 'Text reminders helped a little, but the real change was same-week scheduling. No-shows went from 18% to 11% once we stopped booking evaluations three weeks out.', [['No-show rates fell from 18% to 11% after moving to same-week scheduling.', 'No-shows went from 18% to 11%'], ['Text reminders had only a small effect on no-shows.', 'Text reminders helped a little']]],
  ['Former Head of Growth, consumer fintech app', 'Acquisition costs', 'Where did CAC land?', 'Paid social got ugly. Blended CAC climbed from $38 to $61 over the year. Referral was the only channel under $20, and it was about 30% of new funded accounts by December.', [['Blended CAC rose from $38 to $61 over the year.', 'Blended CAC climbed from $38 to $61 over the year'], ['Referral represented about 30% of new funded accounts by December.', 'it was about 30% of new funded accounts by December']]],
  ['Fleet Manager, municipal transit agency', 'Electric buses', 'How are the electric buses performing in winter?', 'Range is the issue. On the coldest days we see range drop by 35%, so a bus rated for 220 miles is really doing about 140. We keep diesel spares for 3 of our 14 routes.', [['Electric bus range drops by 35% on the coldest days.', 'we see range drop by 35%'], ['The agency keeps diesel spares for 3 of its 14 routes.', 'We keep diesel spares for 3 of our 14 routes']]],
  ['VP Engineering, logistics software company', 'AI coding tools', 'Have AI coding assistants changed throughput?', 'Measurably, but not magically. PR cycle time is down about 20%. Where we got burned was test quality, so we now require human-written tests for anything touching billing.', [['PR cycle time decreased about 20% with AI coding assistants.', 'PR cycle time is down about 20%'], ['Human-written tests are required for any change touching billing.', 'we now require human-written tests for anything touching billing']]],
  ['Franchise Owner, quick-service restaurants', 'Labor costs', 'How are you absorbing wage increases?', 'Labor is now 33% of sales, up from 28% three years ago. Kiosks took about one position out of each shift. We also raised menu prices 9% and traffic only fell 2%.', [['Labor rose to 33% of sales from 28% three years ago.', 'Labor is now 33% of sales, up from 28% three years ago'], ['Menu prices rose 9% while traffic fell only 2%.', 'We also raised menu prices 9% and traffic only fell 2%']]],
  ['Former Buyer, off-price apparel retailer', 'Inventory sourcing', 'Where does the inventory come from now?', 'It has shifted. Five years ago maybe 70% was true closeout. Today it is closer to half, and the rest is made-for-outlet product that carries a better margin but turns slower.', [['About 70% of inventory was true closeout five years ago, versus roughly half today.', 'Five years ago maybe 70% was true closeout'], ['Made-for-outlet product carries a better margin but turns slower.', 'made-for-outlet product that carries a better margin but turns slower']]],
  ['Director of Revenue Cycle, physician group', 'Claim denials', 'What is driving denials?', 'Prior auth, overwhelmingly. Our initial denial rate is 11%, and about 60% of those trace back to authorization issues. We recover most on appeal, but each appeal costs us around $25 in staff time.', [['The initial claim denial rate is 11%.', 'Our initial denial rate is 11%'], ['Each appeal costs around $25 in staff time.', 'each appeal costs us around $25 in staff time']]],
  ['CEO, residential solar installer', 'Interest rates', 'How have rates hit demand?', 'Hard. Loan-financed deals were 80% of our volume and they fell by half. Cash and lease customers held up, and our average system size actually grew to 9.4 kilowatts.', [['Loan-financed deals had been 80% of volume and fell by half.', 'Loan-financed deals were 80% of our volume and they fell by half'], ['Average system size grew to 9.4 kilowatts.', 'our average system size actually grew to 9.4 kilowatts']]],
  ['Former Product Lead, B2B payments platform', 'Virtual cards', 'How fast is virtual card adoption?', 'Faster than checks are dying. Virtual cards were 15% of payment volume when I left, up from 6% two years earlier. Supplier acceptance is the ceiling; only about a third of suppliers will take a card.', [['Virtual cards reached 15% of payment volume, up from 6% two years earlier.', 'Virtual cards were 15% of payment volume when I left, up from 6% two years earlier'], ['Only about a third of suppliers accept card payments.', 'only about a third of suppliers will take a card']]],
  ['Warehouse automation consultant', 'Robotics ROI', 'What payback do clients actually see?', "The brochure says 18 months. In my projects it's closer to 30 months once you include integration and the productivity dip during go-live. Sites running fewer than two shifts rarely get there at all.", [['Actual payback is closer to 30 months, versus the 18 months vendors advertise.', "it's closer to 30 months once you include integration"], ['Sites running fewer than two shifts rarely achieve payback.', 'Sites running fewer than two shifts rarely get there at all']]],
  ['Dean of Enrollment, private university', 'Tuition discounting', 'Where is the discount rate?', 'Our first-year discount rate hit 56% this fall. Net tuition per student has been flat for four years, and international enrollment, which pays close to full price, is down 15%.', [['The first-year tuition discount rate reached 56%.', 'Our first-year discount rate hit 56% this fall'], ['International enrollment is down 15%.', 'is down 15%']]],
  ['Former GM, craft brewery', 'Distribution', 'Why did you pull back from distribution?', 'The math stopped working. Distributors and retailers together take about 55% of shelf price. In the taproom we keep nearly all of it, so we cut distribution from 11 states to 3.', [['Distributors and retailers together take about 55% of shelf price.', 'Distributors and retailers together take about 55% of shelf price'], ['The brewery cut distribution from 11 states to 3.', 'we cut distribution from 11 states to 3']]],
  ['Chief Nursing Officer, community hospital', 'Agency staffing', 'How dependent are you on travel nurses?', 'Much less than at the peak. Agency hours were 24% of nursing hours in 2022 and they are about 7% now. We funded that with a retention bonus that cost $3 million, a fraction of what agency premiums were costing.', [['Agency hours fell from 24% of nursing hours in 2022 to about 7%.', 'Agency hours were 24% of nursing hours in 2022 and they are about 7% now'], ['The retention bonus program cost $3 million.', 'a retention bonus that cost $3 million']]],
  ['Ex-Head of Partnerships, travel marketplace', 'Take rates', 'How did take rates trend?', 'Down in hotels, up in experiences. Hotel take rate slid from 16% to about 13% as chains pushed direct booking. Experiences are still above 20% because supply is fragmented.', [['Hotel take rate declined from 16% to about 13%.', 'Hotel take rate slid from 16% to about 13%'], ['Experiences take rates remain above 20% because supply is fragmented.', 'Experiences are still above 20% because supply is fragmented']]],
  ['Maintenance Director, regional airline', 'Parts shortages', 'How are parts lead times?', 'Still painful. Landing gear overhauls that took 45 days now take over 100. We keep two aircraft parked as parts donors, which nobody would have tolerated before 2020.', [['Landing gear overhauls that took 45 days now take over 100.', 'Landing gear overhauls that took 45 days now take over 100'], ['The airline keeps two aircraft parked as parts donors.', 'We keep two aircraft parked as parts donors']]],
  ['Former CFO, DTC mattress brand', 'Returns', 'How costly is the trial period?', 'Very. About 9% of mattresses come back during the trial, and we can resell almost none of them. Each return costs roughly $250 between pickup and disposal.', [['About 9% of mattresses are returned during the trial period.', 'About 9% of mattresses come back during the trial'], ['Each return costs roughly $250 for pickup and disposal.', 'Each return costs roughly $250 between pickup and disposal']]],
  ['Site selection lead, data center developer', 'Power availability', "What's the constraint on new sites?", 'Power, full stop. Utility interconnection queues in our target markets run four to six years. We passed on a site with perfect fiber because the utility could only commit 30 megawatts of the 120 we needed.', [['Utility interconnection queues run four to six years in target markets.', 'Utility interconnection queues in our target markets run four to six years'], ['A site was rejected because the utility could commit only 30 megawatts of the 120 needed.', 'the utility could only commit 30 megawatts of the 120 we needed']]],
  ['Head of Customer Support, e-commerce platform', 'AI chat deflection', 'How much volume does the bot handle?', 'The bot resolves about 38% of contacts without a human. CSAT on those is 4.1 versus 4.4 for agents, which we consider acceptable. Refund disputes still go straight to people.', [['The bot resolves about 38% of contacts without human involvement.', 'The bot resolves about 38% of contacts without a human'], ['Bot CSAT is 4.1 compared with 4.4 for human agents.', 'CSAT on those is 4.1 versus 4.4 for agents']]],
  ['Former agronomist, ag-input distributor', 'Biologicals', 'Are growers adopting biologicals?', 'Slowly. Maybe 1 in 5 of my corn growers trialed a biological last season. Repeat purchase was under half, mostly because yield response was inconsistent field to field.', [['About 1 in 5 corn growers trialed a biological last season.', 'Maybe 1 in 5 of my corn growers trialed a biological last season'], ['Fewer than half of trial users repurchased, citing inconsistent yield response.', 'Repeat purchase was under half']]],
  ['Director of Underwriting, specialty insurer', 'Cyber insurance', 'How has cyber pricing moved?', 'It has softened. Rates on renewals are down about 10% this year after doubling in 2021. We still decline roughly 1 in 4 submissions that lack multi-factor authentication.', [['Cyber renewal rates are down about 10% this year after doubling in 2021.', 'Rates on renewals are down about 10% this year after doubling in 2021'], ['Roughly 1 in 4 submissions lacking multi-factor authentication are declined.', 'We still decline roughly 1 in 4 submissions that lack multi-factor authentication']]],
  ['Former Regional Manager, self-storage REIT', 'Pricing', 'How do you price existing customers?', 'Move-in rates are a teaser. We raise existing customers 8% to 12% every nine months or so, and fewer than 5% move out in response.', [['Existing customers see increases of 8% to 12% about every nine months.', 'We raise existing customers 8% to 12% every nine months or so'], ['Fewer than 5% of customers move out in response to increases.', 'fewer than 5% move out in response']]],
  ['CTO, telehealth provider', 'Infrastructure costs', 'What happened to cloud spend?', 'It ballooned and then we fixed it. Cloud was 14% of revenue at the peak. Reserved instances and killing idle environments got it to 8%, and video alone is still about half the bill.', [['Cloud spend peaked at 14% of revenue and was later reduced to 8%.', 'Cloud was 14% of revenue at the peak'], ['Video accounts for about half of the cloud bill.', 'video alone is still about half the bill']]],
];

const toJson = (claims: Claim[]): string => JSON.stringify({ claims }, null, 2);

const cases: EvalCase[] = RAW.map(([expert, topic, question, answer, pairs], i) => {
  const claims = pairs.map(([claim, quote]) => ({ claim, quote }));
  return {
    id: `ECE-${String(i + 1).padStart(3, '0')}`,
    title: `${topic} — ${expert}`,
    kind: topic,
    input: `Expert: ${expert}\nTopic: ${topic}\n---\nQ: ${question}\nA: ${answer}`,
    expected: { claims },
    rubric: [
      ...claims.map((c, n) => `Claim ${n + 1}: ${c.claim}\n   ↳ must cite verbatim: “${c.quote}”`),
      'Every quote is an exact, contiguous span of the transcript (no paraphrase, no ellipsis).',
      'No figure appears in a claim unless it appears in the transcript.',
      'Claims are atomic, third-person, unhedged, at most 30 words each.',
    ],
    reference: toJson(claims),
  };
});

const BASE = `You extract factual claims from an expert-interview transcript for an investment research team.
Return a single JSON object: {"claims": [{"claim": string, "quote": string}]}.`;

const QUOTE_RULE = `Rules:
- "quote" must be copied character-for-character from the transcript: one contiguous span, no paraphrase, no ellipsis, no change of pronouns.
- Extract every quantified or decision-relevant claim the expert makes, and nothing the expert did not say.
- Each claim is one atomic, third-person sentence of at most 30 words. Never introduce a number that is not in the transcript.`;

const claimsSuite: SuiteDef = {
  id: 'claim-extraction',
  name: 'Expert Interview Claim Extraction',
  description:
    '30 synthetic expert-interview transcript snippets. Scored on grounded claim extraction, exact quote citation accuracy and a 5-point rubric score.',
  passScore: 0.8,
  criteria: [
    { id: 'grounded', label: 'Grounded claim extraction', weight: 0.3, hard: true, failureMode: 'missed_claim', description: 'Every expected claim is extracted and tied to its supporting evidence.' },
    { id: 'citation', label: 'Exact quote citation', weight: 0.3, hard: true, failureMode: 'missed_citation', description: 'Every quote is a verbatim, contiguous span of the transcript.' },
    { id: 'rubric', label: 'Rubric score', weight: 0.2, hard: false, failureMode: 'rubric_below_bar', description: '5-point rubric: atomic, third-person, unhedged, concise, non-duplicative. Scored by the LLM judge in live runs.', scale: 5, llmJudged: true },
    { id: 'hallucination', label: 'No invented figures', weight: 0.15, hard: true, failureMode: 'hallucinated_figure', description: 'Every figure in a claim appears in the transcript.' },
    { id: 'format', label: 'Schema-valid output', weight: 0.05, hard: true, failureMode: 'format_violation', description: 'The whole response is one JSON object with a claims array.' },
  ],
  failureModes: [
    { id: 'missed_citation', label: 'Missed citation', description: 'Quote is paraphrased or truncated rather than verbatim.' },
    { id: 'missed_claim', label: 'Missed claim', description: 'An expected claim was not extracted.' },
    { id: 'hallucinated_figure', label: 'Hallucinated figure', description: 'A claim states a number the expert never said.' },
    { id: 'rubric_below_bar', label: 'Rubric below bar', description: 'Claims are hedged, compound or first-person.' },
    { id: 'format_violation', label: 'Format violation', description: 'Response is not a single schema-valid JSON object.' },
  ],
  failureOrder: ['format', 'hallucination', 'grounded', 'citation', 'rubric'],
  gate: { model: 'claude-sonnet', threshold: 0.85, maxDrop: 0.05 },
  prompts: [
    { id: 'v1', label: 'Baseline extraction prompt', system: `${BASE}\nInclude a supporting quote for each claim.` },
    { id: 'v2', label: 'Verbatim quote spans required', system: `${BASE}\n\n${QUOTE_RULE}` },
    { id: 'v3', label: 'Transcript truncated to cut cost', system: `${BASE}\n\n${QUOTE_RULE}`, maxInputChars: 230 },
    { id: 'v4', label: 'Full transcript + quote self-check', system: `${BASE}\n\n${QUOTE_RULE}\n\nBefore answering, re-read each quote against the transcript and delete any claim whose quote is not an exact match. Output ONLY the JSON object.` },
  ],
  cases,

  buildPrompt(c, v) {
    const input = v.maxInputChars && c.input.length > v.maxInputChars ? `${c.input.slice(0, v.maxInputChars)}…` : c.input;
    return { system: v.system, user: `Transcript:\n${input}` };
  },

  judge(c, raw) {
    const exp = c.expected as ClaimsExpected;
    const strict = parseStrict(raw);
    const obj = strict ?? parseLenient(raw);
    const list = Array.isArray(obj?.claims) ? obj.claims : [];
    const out: Claim[] = list
      .filter((x): x is Record<string, unknown> => typeof x === 'object' && x !== null)
      .map((x) => ({ claim: typeof x.claim === 'string' ? x.claim : '', quote: typeof x.quote === 'string' ? x.quote : '' }));
    const r: Record<string, CriterionResult> = {};

    const shapeOk = !!strict && Array.isArray(strict.claims) && out.length === list.length && out.every((x) => x.claim && x.quote);
    r.format = {
      score: shapeOk ? 1 : 0,
      pass: shapeOk,
      note: shapeOk
        ? 'response is a single JSON object with a well-formed claims array.'
        : !strict
          ? 'response is not a bare JSON object (extra prose or code fences around it).'
          : 'claims array is missing, or an item lacks "claim" or "quote".',
    };

    const supports = (e: Claim, o: Claim): boolean => {
      const eq = normalize(e.quote);
      const oq = normalize(o.quote);
      return (oq.length > 8 && (eq.includes(oq) || oq.includes(eq))) || jaccard(e.quote, o.quote) >= 0.5 || jaccard(e.claim, o.claim) >= 0.6;
    };
    const missed = exp.claims.filter((e) => !out.some((o) => supports(e, o)));
    const recall = 1 - missed.length / exp.claims.length;
    r.grounded = {
      score: round(recall, 2),
      pass: missed.length === 0,
      note: missed.length
        ? `${exp.claims.length - missed.length} of ${exp.claims.length} expected claims extracted; missing “${missed[0].claim}”`
        : `all ${exp.claims.length} expected claims extracted and tied to their evidence.`,
    };

    const transcript = normalize(c.input);
    const bad = out.filter((o) => !o.quote || !transcript.includes(normalize(o.quote)));
    const cite = out.length ? 1 - bad.length / out.length : 0;
    r.citation = {
      score: round(cite, 2),
      pass: out.length > 0 && bad.length === 0,
      note: !out.length
        ? 'no quotes to verify.'
        : bad.length
          ? `${bad.length} of ${out.length} quotes not found verbatim in the transcript: “${bad[0].quote}”`
          : `all ${out.length} quotes are exact spans of the transcript.`,
    };

    const wordCount = (s: string): number => s.trim().split(/\s+/).length;
    const checks: [boolean, string][] = [
      [out.length >= 1 && out.length <= 4, 'claim count outside 1–4'],
      [out.length > 0 && out.every((o) => wordCount(o.claim) <= 30), 'a claim exceeds 30 words'],
      [out.length > 0 && !out.some((o) => /\b(I|we|our|my|us)\b/.test(o.claim)), 'claim written in first person'],
      [out.length > 0 && !out.some((o) => /\b(seems?|maybe|possibly|might|perhaps|appears?)\b/i.test(o.claim)), 'claim is hedged'],
      [out.length > 0 && new Set(out.map((o) => normalize(o.claim))).size === out.length, 'duplicate claims'],
    ];
    const pts = checks.filter(([ok]) => ok).length;
    const lost = checks.filter(([ok]) => !ok).map(([, why]) => why);
    r.rubric = {
      score: pts / 5,
      pass: pts >= 3,
      note: `${pts}/5${lost.length ? ` — ${lost.join('; ')}` : ' — atomic, third-person, unhedged, concise, no duplicates'}.`,
    };

    const sourceNums = new Set(extractNumbers(c.input));
    const invented = [...new Set(out.flatMap((o) => extractNumbers(o.claim)).filter((n) => !sourceNums.has(n)))];
    r.hallucination = {
      score: invented.length ? 0 : 1,
      pass: invented.length === 0,
      note: invented.length
        ? `claim states ${invented.map((n) => `“${n}”`).join(', ')}, which the expert never said.`
        : 'every figure in the claims appears in the transcript.',
    };

    return finalize(claimsSuite, r);
  },

  buildJudgePrompt(c, raw) {
    return {
      system:
        'You are a meticulous research editor grading claims extracted from an expert interview. Reply with JSON only: {"score": <0..1>, "rationale": "<one or two sentences>"}.',
      user: `Transcript:\n${c.input}\n\nCandidate extraction:\n${raw}\n\nScore the claims on a 5-point rubric and return points/5 as "score":\n1. Each claim is atomic (one fact).\n2. Third-person, no "we"/"our".\n3. Unhedged — states what the expert said without "seems" or "maybe".\n4. Concise — at most 30 words.\n5. No duplicates and nothing beyond what the transcript supports.\nA score of 0.6 (3/5) or higher passes.`,
    };
  },

  sim: {
    order: ['format', 'hallucination', 'grounded', 'citation'],
    p: {
      'claude-sonnet': { format: [0.02, 0.01, 0.01, 0], citation: [0.15, 0.04, 0.12, 0.02], grounded: [0.05, 0.04, 0.11, 0.03], hallucination: [0.03, 0.02, 0.06, 0.01] },
      'gpt-4o-mini': { format: [0.04, 0.03, 0.03, 0.01], citation: [0.24, 0.08, 0.18, 0.05], grounded: [0.08, 0.07, 0.16, 0.06], hallucination: [0.06, 0.05, 0.1, 0.03] },
      'llama-3.3-70b': { format: [0.06, 0.05, 0.05, 0.02], citation: [0.26, 0.1, 0.2, 0.06], grounded: [0.08, 0.07, 0.14, 0.06], hallucination: [0.08, 0.06, 0.12, 0.04] },
    },
    latencyFactor: [1, 1.05, 0.86, 1.28],
    outputFactor: [1, 1, 0.9, 1.45],
    output(c, mode, modelId, slip) {
      const exp = c.expected as ClaimsExpected;
      let claims: Claim[] = exp.claims.map((x) => ({ ...x }));
      const pick = c.id.charCodeAt(c.id.length - 1) % claims.length;

      if (slip) claims[pick].claim = `It seems that ${claims[pick].claim[0].toLowerCase()}${claims[pick].claim.slice(1)}`;
      if (mode === 'grounded') claims = claims.filter((_, i) => i !== claims.length - 1 - pick);
      if (mode === 'citation') {
        const q = claims[pick].quote;
        const third = q
          .replace(/\b[Ww]e\b/g, 'they')
          .replace(/\b[Oo]ur\b/g, 'their')
          .replace(/\bmy\b/g, 'their')
          .replace(/\bI\b/g, 'they')
          .replace(/\bus\b/g, 'them');
        claims[pick].quote = third !== q ? third : `${q.split(' ').slice(0, -2).join(' ')}...`;
      }
      if (mode === 'hallucination') {
        const src = new Set(extractNumbers(c.input));
        const m = claims[0].claim.match(/\d+(?:\.\d+)?/);
        if (m) {
          let n = Math.round(parseFloat(m[0]) * 1.5) + 1;
          while (src.has(String(n))) n += 3;
          claims[0].claim = claims[0].claim.replace(m[0], String(n));
        } else {
          claims[0].claim = claims[0].claim.replace(/\.$/, ', roughly 3x the industry average.');
        }
      }
      if (mode === 'format') {
        return modelId === 'llama-3.3-70b'
          ? `Sure! Here are the claims I found:\n\n${toJson(claims)}\n\nLet me know if you need anything else.`
          : `\`\`\`json\n${toJson(claims)}\n\`\`\``;
      }
      return toJson(claims);
    },
  },
};

export default claimsSuite;
