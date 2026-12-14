/**
 * Generates the demo data: ./transcripts/*.txt and ./seed/airtable_payments.csv.
 * Dates are relative to today, so "this week" always has calls.
 * Everything here is fictional: people, companies, emails and links.
 *
 * Usage: npm run data:generate
 */
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { settings } from "../src/config";
import { addDays, daysBetween, todayInTz, weekRange } from "../src/dates";

interface Payment {
  /** Days after the call. */
  afterDays: number;
  amount: number;
  product: string;
  /** Use a different email than the prospect's (shows the name fallback). */
  email?: string;
}

interface Call {
  id: string;
  /** 0 = this week, -1 = last week, -2 = two weeks ago. */
  week: 0 | -1 | -2;
  /** Day of week for past weeks: 0 = Monday ... 4 = Friday. */
  dow: number;
  rep: string;
  prospect: string;
  /** Written to the transcript header exactly as given. */
  email: string;
  payment?: Payment;
  /** "R:" = rep, "P:" = prospect. */
  lines: string[];
}

const GROWTH = "Tallyboard Growth (annual)";
const STARTER = "Tallyboard Starter (annual)";
const SCALE = "Tallyboard Scale (annual)";

const CALLS: Call[] = [
  {
    id: "C-1001", week: 0, dow: 0, rep: "John Carter", prospect: "Emily Parker",
    email: "emily@parkerdental.example",
    payment: { afterDays: 0, amount: 4800, product: GROWTH },
    lines: [
      "R: Hi Emily, thanks for making time. Last week you said scheduling across your three clinics was the big headache. Is that still the case?",
      "P: Very much. We run three locations and the front desks still call each other to swap hygienists. Last month we double-booked a chair twice.",
      "R: That is exactly what the shared roster in Tallyboard fixes. Each clinic sees the same live schedule, and a swap needs one tap from the manager.",
      "P: I saw that in the trial. My office managers liked the mobile app. What does it cost for about forty staff?",
      "R: Forty people puts you on the Growth plan. That is 4,800 dollars a year, with onboarding included.",
      "P: That is less than what the double bookings cost us. Is the payroll export in Growth or only in the bigger plan?",
      "R: It is in Growth. You get the export to your payroll provider and SMS shift reminders.",
      "P: Good. I do not need to think about this any longer. Let's go ahead with Growth.",
      "R: Great. I will send the order form and payment link right after this call.",
      "P: Send it today and I will pay it this afternoon. I want the clinics live before the holidays.",
      "R: Done. Your onboarding call will be Thursday. Welcome aboard, Emily.",
    ],
  },
  {
    id: "C-1002", week: 0, dow: 1, rep: "John Carter", prospect: "Robert Hayes",
    email: "robert.hayes@hayeslogistics.example",
    lines: [
      "R: Robert, good to talk again. How did the trial go with your dispatch team?",
      "P: The tool works. Dispatchers liked the drag and drop. My problem is the number on your quote.",
      "R: The quote was for the Scale plan at 12,000 dollars a year, because you have 180 drivers.",
      "P: Twelve thousand is more than double what we pay today. We spend about five thousand on our current tool.",
      "R: I understand. The difference is the overtime alerts. You told me overtime cost you about 30,000 dollars last year.",
      "P: Maybe, but I can't prove that saving to my CFO yet. On paper it is just a price increase.",
      "R: I could offer 10 percent off for a two-year term.",
      "P: That still leaves it at almost eleven thousand. It is simply too expensive for us this year. If you could get near seven thousand we would have a conversation.",
      "R: I can't get to seven on Scale. I could ask about a phased rollout with fewer drivers.",
      "P: You can send that, but I am not promising anything. At this price it is a no.",
      "R: Understood. I will send a phased option by Friday.",
    ],
  },
  {
    id: "C-1003", week: 0, dow: 2, rep: "Sarah Mitchell", prospect: "Priya Nair",
    email: "priya@nairphysio.example",
    payment: { afterDays: 1, amount: 1200, product: STARTER },
    lines: [
      "R: Hi Priya. You booked this call from the pricing page, so I guess you have a plan in mind?",
      "P: Yes. We are a small physio practice, nine therapists. I think Starter is enough for us.",
      "R: It is. Starter covers up to fifteen people and costs 1,200 dollars a year.",
      "P: Does it include the patient-facing availability link? That is the main reason I am here.",
      "R: Yes, the public availability page is in every plan.",
      "P: Perfect. And can I move to Growth later if we hire?",
      "R: Any time. We only charge the difference for the months that are left.",
      "P: Then yes, sign us up for Starter. I already have approval from my partner.",
      "R: Wonderful. I am sending the payment link now.",
      "P: I will pay by card tomorrow morning when our bookkeeper is in.",
      "R: That works. Thanks Priya.",
    ],
  },
  {
    id: "C-1004", week: 0, dow: 3, rep: "Sarah Mitchell", prospect: "Tom Becker",
    email: "tom@beckerauto.example",
    lines: [
      "R: Tom, thanks for joining. You have had two weeks with the trial in the workshop. What is the verdict?",
      "P: The mechanics actually use it, which surprised me. The shift swap feature saved my Saturday twice.",
      "R: Glad to hear it. For your 35 people the Growth plan fits, at 4,800 dollars a year.",
      "P: I expected that. The price is fair for what it does.",
      "R: Is there anything stopping you from starting this month?",
      "P: No. I am in. We'll take the Growth plan.",
      "R: Great. I will send the invoice today.",
      "P: One thing: our accounts person pays invoices on the next payment run, so the money may take a few days.",
      "R: No problem. Your account stays active in the meantime.",
      "P: Good. Send it to me and I will forward it to accounts.",
      "R: Will do. Thanks Tom.",
    ],
  },
  {
    id: "C-1005", week: 0, dow: 4, rep: "Mike Reynolds", prospect: "Olivia Grant",
    email: "olivia.grant@grantevents.example",
    lines: [
      "R: Olivia, thanks for the time. How is the events season going?",
      "P: Crazy. That is actually my issue. We are in the middle of our busiest quarter.",
      "R: Then the staffing board could help right away. Most teams are set up in a week.",
      "P: I believe you, and I like the product. But I can't switch tools while we run forty events before New Year.",
      "R: What if we did the setup for you?",
      "P: It is not the setup. My coordinators would have to learn something new in peak season. The timing is just wrong.",
      "R: When would be a better moment?",
      "P: Call me in the second half of January. Things are quiet then and I will have budget for the new year.",
      "R: I will put a call in the calendar for late January.",
      "P: Please do. I do want this, just not now.",
    ],
  },
  {
    id: "C-1006", week: 0, dow: 0, rep: "Anna Kowalski", prospect: "Daniel Ruiz",
    // Messy on purpose: upper case and extra spaces, to show email normalization.
    email: "  Daniel.Ruiz@RuizBuilders.example  ",
    payment: { afterDays: 0, amount: 4800, product: GROWTH },
    lines: [
      "R: Daniel, good morning. You told me your site managers still plan crews on a whiteboard.",
      "P: A whiteboard and a group chat. With five building sites it does not work any more.",
      "R: In Tallyboard each site is a board, and you can move a crew between sites in seconds.",
      "P: I tried it with two sites during the trial. The foremen got it without training.",
      "R: For 45 workers that is the Growth plan, 4,800 dollars a year.",
      "P: Fine. Does it work offline? Some sites have bad signal.",
      "R: The mobile app keeps the last schedule and syncs when it is back online.",
      "P: Good enough. Let's do it. I want to start Monday.",
      "R: Excellent. Payment link is on its way.",
      "P: I am paying it now while we talk. Done.",
      "R: I can see it. Welcome, Daniel.",
    ],
  },
  {
    id: "C-1007", week: 0, dow: 1, rep: "Lisa Morgan", prospect: "Hannah Schultz",
    email: "hannah@schultzbakery.example",
    lines: [
      "R: Hi Hannah. You were comparing a few tools. Where did you land?",
      "P: Honestly, we are leaning towards ShiftNest. We have used their time clock for a year.",
      "R: What does ShiftNest give you that we do not?",
      "P: The time clock and the schedule are in one app there, and they offered us the scheduling module at half price because we are already a customer.",
      "R: We integrate with their time clock, so you could keep it.",
      "P: I know, but then I have two vendors and two bills. Your scheduling is nicer, I will say that.",
      "R: Would a side by side trial for one of your bakeries help?",
      "P: I don't think so. We have pretty much decided to stay with ShiftNest. I wanted to tell you directly.",
      "R: I appreciate that. Can I check in after six months?",
      "P: Sure, no harm in that.",
    ],
  },
  {
    id: "C-1008", week: 0, dow: 2, rep: "David Chen", prospect: "Marcus Lee",
    email: "marcus.lee@leefitness.example",
    lines: [
      "R: Marcus, thanks for hopping on. I wanted to walk you through the trainer schedule view.",
      "P: Sure, but I have to warn you, I only have about ten minutes. I am covering the front desk.",
      "R: No problem. Here you can see all four gyms on one screen.",
      "P: OK. That looks clean. Can trainers block their own time off?",
      "R: Yes, they request it in the app and the manager approves.",
      "P: Right. Sorry, one second, a member needs me.",
      "R: Take your time.",
      "P: I am back. Look, this seems interesting but I really can't focus right now.",
      "R: Shall we find another slot?",
      "P: Email me some times. I have to go, sorry.",
    ],
  },
  {
    id: "C-1009", week: -1, dow: 0, rep: "John Carter", prospect: "Sophia Turner",
    email: "sophia.turner@turnercare.example",
    payment: { afterDays: 3, amount: 12000, product: SCALE },
    lines: [
      "R: Sophia, thank you for bringing your operations lead last time. Did the pilot in the two care homes answer your questions?",
      "P: It did. Night shift coverage was our worry and the gaps report showed them a week ahead.",
      "R: That report is part of the Scale plan, which you need for 220 carers. It is 12,000 dollars a year.",
      "P: We compared that to agency fees for uncovered shifts. It pays for itself in two months.",
      "R: Do you need anything else from me to decide?",
      "P: No. The board approved the budget on Friday. We are going ahead with Scale.",
      "R: That is great news. I will send the contract today.",
      "P: Our finance team pays by bank transfer, so expect the payment in a few days.",
      "R: Perfect. We start onboarding as soon as the contract is signed.",
      "P: Good. Looking forward to it.",
    ],
  },
  {
    id: "C-1010", week: -1, dow: 1, rep: "Sarah Mitchell", prospect: "James O'Connor",
    email: "james@oconnorhotels.example",
    payment: { afterDays: 5, amount: 4800, product: GROWTH },
    lines: [
      "R: James, how did housekeeping get on with the trial?",
      "P: Very well. The head housekeeper wants to keep it. I am convinced too.",
      "R: Wonderful. For 50 staff the Growth plan is 4,800 dollars a year.",
      "P: The price is fine. The thing is, I can't sign this myself.",
      "R: Who else is involved?",
      "P: Anything above two thousand needs sign-off from our owner, and she is travelling until next week.",
      "R: Would a one-page summary help you present it?",
      "P: Yes, that would help. Costs, the trial results and the cancellation terms.",
      "R: I will send it today. When do you expect an answer?",
      "P: I will see her next Tuesday. I can't promise the outcome, but I will recommend it.",
      "R: Thank you. I will follow up on Wednesday.",
    ],
  },
  {
    id: "C-1011", week: -1, dow: 2, rep: "Mike Reynolds", prospect: "Laura Kim",
    email: "laura.kim@kimdesignstudio.example",
    // Paid from a different address: no email match, name match only -> needs review.
    payment: { afterDays: 4, amount: 1200, product: STARTER, email: "accounts@kds-billing.example" },
    lines: [
      "R: Laura, nice to meet you. What made you look at Tallyboard?",
      "P: We are twelve designers and half of us are part time. Nobody knows who is in the studio on which day.",
      "R: The weekly availability view solves that. Everyone sets their days once.",
      "P: I tried it over the weekend. It took me ten minutes to set up the whole team.",
      "R: Then Starter is the right plan. 1,200 dollars a year for up to fifteen people.",
      "P: That is fine. Yes, let's do it.",
      "R: Great. Where should I send the invoice?",
      "P: Send it to me. Our bookkeeping service pays the bills, so it will come from their side.",
      "R: No problem. You will have it in ten minutes.",
      "P: Thanks. Happy to get this sorted.",
    ],
  },
  {
    id: "C-1012", week: -1, dow: 3, rep: "Anna Kowalski", prospect: "Victor Petrov",
    email: "victor@petrovsecurity.example",
    lines: [
      "R: Victor, you had the proposal for a few days. What do you think?",
      "P: The software is good. The guards liked the app. But I have a problem with the cost per guard.",
      "R: For 90 guards you are on Growth with the extra seats, 7,200 dollars a year.",
      "P: Security is a low margin business. Seven thousand two hundred is a lot for a scheduling tool.",
      "R: How do you calculate what scheduling costs you today?",
      "P: Today it costs me a planner's afternoon and a spreadsheet. That is nearly free.",
      "R: And the missed shifts you mentioned?",
      "P: They hurt, yes. But I can't justify this price. If it were four thousand I would sign today.",
      "R: I can't go that low. I can remove SMS reminders and get to 6,400.",
      "P: Still too much. I will have to pass for now.",
      "R: Understood. I will leave the proposal open until the end of the month.",
    ],
  },
  {
    id: "C-1013", week: -1, dow: 3, rep: "David Chen", prospect: "Grace Howard",
    email: "grace@howardvet.example",
    payment: { afterDays: 2, amount: 4800, product: GROWTH },
    lines: [
      "R: Grace, welcome back. Did the vets get a chance to try the on-call rota?",
      "P: They did, and for once nobody argued about who is on call at the weekend.",
      "R: That is the fairness counter doing its job.",
      "P: It is worth the money for that alone. What plan are we on with 32 people?",
      "R: Growth, at 4,800 dollars a year.",
      "P: OK. I have the budget. Let's go ahead.",
      "R: Fantastic. I will send the payment link.",
      "P: I will pay it once my practice manager has checked the invoice details, probably in a day or two.",
      "R: That is fine. Thank you, Grace.",
      "P: Thank you. The team is happy.",
    ],
  },
  {
    id: "C-1014", week: -1, dow: 4, rep: "Lisa Morgan", prospect: "Ben Whitaker",
    email: "ben@whitakerbooks.example",
    lines: [
      "R: Ben, thanks for taking the call. Tell me how you schedule your shop staff today.",
      "P: There are four of us. I write the week on a piece of paper on Sunday evening.",
      "R: Does that ever cause problems?",
      "P: Not really. We all know each other's hours. I filled in your form because I was curious.",
      "R: Fair enough. Are you planning to open another shop or hire?",
      "P: No. We are a small bookshop and we will stay one.",
      "R: Then to be honest you may not need a tool like ours yet.",
      "P: That is what I thought. I don't really have a problem to solve here.",
      "R: I appreciate the honesty. If things change, you know where we are.",
      "P: Sure. Thanks for not pushing.",
    ],
  },
  {
    id: "C-1015", week: -1, dow: 4, rep: "Mike Reynolds", prospect: "Nina Alvarez",
    email: "nina@alvarezclinic.example",
    lines: [
      "R: Nina, last time you had questions for your IT advisor. Did you get answers?",
      "P: Some. My worry has not gone away. Staff schedules in a clinic include sensitive information.",
      "R: We encrypt data in transit and at rest, and we have a data processing agreement.",
      "P: I read it. But you are a young company. I could not find any independent security audit.",
      "R: Our audit is in progress and the report is expected next quarter.",
      "P: That is my point. I had a bad experience with a vendor that lost our data two years ago.",
      "R: I understand. Would a call with our security lead help?",
      "P: Maybe. I am not comfortable trusting you with this until I see the audit report.",
      "R: I will send you the report as soon as it is out.",
      "P: Do that. Until then I will not move forward.",
    ],
  },
  {
    id: "C-1016", week: -2, dow: 0, rep: "John Carter", prospect: "Carl Jensen",
    email: "carl.jensen@jensenfreight.example",
    lines: [
      "R: Carl, you said you were also talking to RosterPilot. How do we compare?",
      "P: You are close on features. RosterPilot has route planning built in, and we need that.",
      "R: We connect to route planning tools through our integrations.",
      "P: I know, but with them it is one product. And they gave us a three-year price lock.",
      "R: We could match a price lock.",
      "P: It is not only price. My operations manager used RosterPilot at his last company and he trusts it.",
      "R: Is the decision final?",
      "P: We signed their order form yesterday. I took this call to let you know.",
      "R: Thanks for telling me. I wish you a smooth rollout.",
      "P: Thanks, John.",
    ],
  },
  {
    id: "C-1017", week: -2, dow: 1, rep: "Sarah Mitchell", prospect: "Amelia Brooks",
    email: "amelia@brookscatering.example",
    payment: { afterDays: 6, amount: 4800, product: GROWTH },
    lines: [
      "R: Amelia, how did the wedding weekend go with the new staffing board?",
      "P: Smoothest weekend this year. Nobody turned up at the wrong venue.",
      "R: That is what we like to hear.",
      "P: My only question is the contract length. I do not want to be locked in for years.",
      "R: It is an annual plan. You can cancel before each renewal.",
      "P: Then I am happy. Growth at 4,800, right?",
      "R: Correct, for up to 60 staff.",
      "P: Good. Count us in. Please send the invoice to me.",
      "R: On its way. When should we expect payment?",
      "P: We pay invoices at the start of the week after next. That is our normal cycle.",
      "R: Perfect. Thank you, Amelia.",
    ],
  },
  {
    id: "C-1018", week: -2, dow: 2, rep: "Anna Kowalski", prospect: "Peter Novak",
    email: "peter.novak@novakcleaning.example",
    lines: [
      "R: Peter, thanks for your time. What did you think of the demo video?",
      "P: It looked fine. I have not watched all of it yet.",
      "R: Is scheduling your cleaning crews a problem at the moment?",
      "P: Sometimes. It depends on the week.",
      "R: Would a free trial help you judge?",
      "P: Maybe. Can you send me some information by email?",
      "R: Of course. Is there a plan or price range you have in mind?",
      "P: I have not thought about it. I will look at what you send.",
      "R: Shall I call you next week?",
      "P: I will get back to you if it is interesting.",
    ],
  },
  {
    id: "C-1019", week: -2, dow: 3, rep: "David Chen", prospect: "Rachel Adams",
    email: "rachel@adamsretail.example",
    lines: [
      "R: Rachel, you have seen the proposal for your six stores. Any thoughts?",
      "P: The store managers want it. Head office is less excited about the bill.",
      "R: The proposal is the Scale plan at 12,000 dollars a year for 150 staff.",
      "P: Our budget line for software per store is one thousand a year. That is six thousand in total.",
      "R: So we are at double your budget.",
      "P: Exactly. I can't take a proposal at twice the budget to my finance director.",
      "R: What about starting with three stores on Growth?",
      "P: Then half my managers get nothing. I would rather wait than do half.",
      "R: Is there any chance the budget changes?",
      "P: Not before the new financial year in April. For now the price is the blocker.",
      "R: I will come back to you in March then.",
    ],
  },
  {
    id: "C-1020", week: -2, dow: 4, rep: "Lisa Morgan", prospect: "Omar Farouk",
    email: "omar@faroukpharmacy.example",
    // Paid from the company's finance address: name match only -> needs review.
    payment: { afterDays: 2, amount: 4800, product: GROWTH, email: "finance@farouk-group.example" },
    lines: [
      "R: Omar, good to see you again. Did the pharmacists try the rota over the last two weeks?",
      "P: Yes, in all four pharmacies. The locum booking feature is what convinced me.",
      "R: It is popular with pharmacies. For 38 staff you are on Growth, 4,800 dollars a year.",
      "P: That is within what I planned.",
      "R: Then shall we get you started?",
      "P: Yes. We will take it. Please make the invoice out to Farouk Group, that is our holding company.",
      "R: Sure. Who pays the invoice?",
      "P: The group finance team pays everything centrally.",
      "R: Understood. The invoice goes out today.",
      "P: Thank you, Lisa.",
    ],
  },
];

const EXTRA_PAYMENTS = [
  { name: "Helen Ford", email: "helen@fordlandscaping.example", amount: 1200, daysAgo: 16, product: STARTER },
  { name: "Arjun Mehta", email: "arjun@mehtadental.example", amount: 4800, daysAgo: 9, product: GROWTH },
];

function slug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function csvField(value: string | number): string {
  const s = String(value);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function clock(seconds: number): string {
  const m = Math.floor(seconds / 60);
  return `${String(m).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

const root = path.resolve(import.meta.dirname, "..");
const transcriptsDir = path.join(root, "transcripts");
const seedDir = path.join(root, "seed");
mkdirSync(transcriptsDir, { recursive: true });
mkdirSync(seedDir, { recursive: true });

// "Today" is taken in REPORT_TIMEZONE from .env, the same timezone the bot and
// the weekly report use, so the generated "this week" is the app's "this week".
const today = todayInTz(settings.timezone);
const monday = weekRange(today).from;
// Days of the current week that are not in the future (Monday to Friday at most).
const daysSoFar = Math.min(5, daysBetween(monday, today) + 1);

/** A date can never be later than today. */
const notAfterToday = (date: string) => (date > today ? today : date);

// 1. Work out every date first, so nothing is written if a date is wrong.
const planned = CALLS.map((call) => {
  // Current week: spread over Monday..today. Older weeks: fixed weekday, 1 or 2 weeks back.
  const date =
    call.week === 0 ? addDays(monday, call.dow % daysSoFar) : addDays(monday, call.week * 7 + call.dow);
  const paid = call.payment ? notAfterToday(addDays(date, call.payment.afterDays)) : null;
  return { call, date, paid };
});
const extras = EXTRA_PAYMENTS.map((p) => ({ ...p, date: addDays(today, -p.daysAgo) }));

const callDates = planned.map((p) => p.date).sort();
const paymentDates = [...planned.flatMap((p) => (p.paid ? [p.paid] : [])), ...extras.map((p) => p.date)].sort();
const future = [...callDates, ...paymentDates].filter((d) => d > today);
if (future.length > 0) throw new Error(`Generated dates in the future: ${future.join(", ")}`);
const paidBeforeCall = planned.filter((p) => p.paid !== null && p.paid < p.date).map((p) => p.call.id);
if (paidBeforeCall.length > 0) throw new Error(`Payment before the call for: ${paidBeforeCall.join(", ")}`);

// 2. Replace the old transcripts.
for (const f of readdirSync(transcriptsDir)) {
  if (f.endsWith(".txt")) rmSync(path.join(transcriptsDir, f));
}

const csvRows: string[][] = [["Customer Name", "Email", "Amount", "Purchase Date", "Product"]];

for (const { call, date, paid } of planned) {
  const prospectFirst = call.prospect.split(" ")[0]!;
  let seconds = 4;
  const dialogue = call.lines.map((line) => {
    const speaker = line.startsWith("R:") ? call.rep : call.prospect;
    const text = line.slice(2).trim();
    const out = `[${clock(seconds)}] ${speaker}: ${text}`;
    seconds += 12 + Math.round(text.length / 9);
    return out;
  });

  const header = [
    `Call ID: ${call.id}`,
    `Date: ${date}`,
    `Rep: ${call.rep}`,
    `Prospect: ${call.prospect}`,
    `Prospect Email: ${call.email}`,
    `Recording: https://drive.google.com/file/d/1DEMO-${call.id}-${slug(prospectFirst)}-fake/view`,
    "---",
  ];
  writeFileSync(
    path.join(transcriptsDir, `${date}_${call.id}_${slug(call.prospect)}.txt`),
    `${[...header, ...dialogue].join("\n")}\n`,
    "utf8",
  );

  if (call.payment && paid) {
    csvRows.push([
      call.prospect,
      call.payment.email ?? call.email.trim().toLowerCase(),
      String(call.payment.amount),
      paid,
      call.payment.product,
    ]);
  }
}

for (const p of extras) csvRows.push([p.name, p.email, String(p.amount), p.date, p.product]);

writeFileSync(
  path.join(seedDir, "airtable_payments.csv"),
  `${csvRows.map((r) => r.map(csvField).join(",")).join("\n")}\n`,
  "utf8",
);

// 3. Summary.
const week = weekRange(today);
const thisWeek = planned.filter((p) => p.date >= week.from && p.date <= week.to);
console.log(`Today is ${today} (${settings.timezone}). This week is ${week.from} to ${week.to}.`);
console.log(`Wrote ${planned.length} transcripts to ./transcripts and ${csvRows.length - 1} payments to ./seed/airtable_payments.csv`);
console.log(`Call dates:    ${callDates[0]} to ${callDates[callDates.length - 1]}`);
console.log(`Payment dates: ${paymentDates[0]} to ${paymentDates[paymentDates.length - 1]}`);
console.log(`No date is after today. Calls in the current week: ${thisWeek.length}`);
for (const { call, date, paid } of thisWeek.sort((a, b) => a.call.id.localeCompare(b.call.id))) {
  const payment = !call.payment
    ? "no payment"
    : call.payment.email
      ? `paid ${paid} from a different email (name match only)`
      : `paid ${paid}`;
  console.log(`  ${call.id}  ${date}  ${call.rep.padEnd(15)} ${call.prospect.padEnd(15)} ${payment}`);
}
