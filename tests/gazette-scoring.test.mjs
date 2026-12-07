import assert from "node:assert/strict";
import test from "node:test";
import { INTERNAL_REVIEW_CONFIG, PROFILES, PRIORITIES, priorityFor, profileById, scoreText } from "../app/gazette-scoring.ts";

const general = profileById("general");
const hearing = profileById("hearing");
const rank = (priority) => PRIORITIES.indexOf(priority);

test("an amendment to the Medical Devices Regulations is Critical for both profiles", () => {
  const input = { title: "Regulations Amending the Medical Devices Regulations (Post-market Surveillance)", headings: "Proposed Regulations · Health, Dept. of · Food and Drugs Act" };
  const g = scoreText(input, general);
  const h = scoreText(input, hearing);
  assert.equal(g.priority, "Critical", JSON.stringify(g.reasons));
  assert.equal(h.priority, "Critical", "hearing profile inherits general rules even without 'hearing aid'");
  assert.ok(g.score >= 80 && g.score <= 100);
  assert.ok(g.bonuses.some((b) => b.label.includes("Medical Devices Regulations + amendment")));
  assert.ok(g.reasons[0].includes("Medical Devices Regulations"));
  assert.deepEqual(g.topics.slice(0, 1), ["device"]);
});

test("Part II enacted regulation under the Food and Drugs Act about devices ranks Critical", () => {
  const result = scoreText({
    title: "Regulations Amending the Medical Devices Regulations",
    headings: "Regulations (SOR) · Food and Drugs Act · SOR/2026-140",
  }, general);
  assert.equal(result.priority, "Critical");
});

test("a Food and Drugs Act drug-shortage rule is at least Medium and below a device amendment", () => {
  const device = scoreText({ title: "Regulations Amending the Medical Devices Regulations", headings: "Food and Drugs Act" }, general);
  const drug = scoreText({ title: "Regulations Amending the Food and Drug Regulations (Drug Shortages)", headings: "Proposed Regulations · Health, Dept. of · Food and Drugs Act" }, general);
  assert.ok(rank(drug.priority) <= rank("Medium"), `${drug.priority} ${drug.reasons}`);
  assert.ok(device.score > drug.score);
});

test("clearly unrelated items are Very Low and never hidden", () => {
  const fish = scoreText({ title: "Regulations Amending the Atlantic Fishery Regulations, 1985", headings: "Proposed Regulations · Fisheries and Oceans, Dept. of · Fisheries Act" }, general);
  assert.equal(fish.priority, "Very Low", JSON.stringify(fish));
  assert.ok(fish.penalties.length > 0);
  const turkey = scoreText({ title: "Regulations Amending the Canadian Turkey Marketing Quota Regulations, 1990", headings: "Regulations (SOR) · Farm Products Agencies Act" }, general);
  assert.equal(turkey.priority, "Very Low");
  assert.equal(priorityFor(0), "Very Low");
  assert.equal(priorityFor(14), "Very Low");
  assert.equal(priorityFor(15), "Low");
  assert.equal(priorityFor(100), "Critical");
});

test("weak generic terms alone do not reach High, but do with device context", () => {
  const alone = scoreText({ title: "Notice — software update requirements for radio apparatus", headings: "Government notices · Industry, Dept. of · Radiocommunication Act" }, general);
  assert.ok(rank(alone.priority) > rank("High"), `${alone.priority} ${alone.score}`);
  assert.ok(alone.reasons.some((reason) => reason.includes("carry little weight")));
  const withDevice = scoreText({ title: "Guidance on software updates and cybersecurity for medical devices", headings: "Government notices · Health, Dept. of · Food and Drugs Act" }, general);
  assert.ok(rank(withDevice.priority) <= rank("High"), `${withDevice.priority} ${withDevice.score}`);
  assert.ok(withDevice.score > alone.score);
  assert.ok(withDevice.bonuses.some((b) => b.label.includes("cybersecurity")));
});

test("title matches outweigh body matches and repetition is capped", () => {
  const inTitle = scoreText({ title: "Medical device licence fees", body: "Nothing else." }, general);
  const inBody = scoreText({ title: "Notice", body: "This concerns medical device licence fees." }, general);
  assert.ok(inTitle.score > inBody.score);
  const spam = scoreText({ title: "Notice", body: Array(60).fill("medical device").join(" ") }, general);
  const modest = scoreText({ title: "Notice", body: "medical device medical device medical device" }, general);
  assert.equal(spam.score, modest.score);
});

test("the hearing profile boosts hearing concepts and rewards ISED + HAC together", () => {
  const input = { title: "Notice No. SMSE-006-26 — Consultation on RSS-HAC, Hearing Aid Compatibility for wireless devices", headings: "Government notices · Industry, Dept. of · Radiocommunication Act" };
  const g = scoreText(input, general);
  const h = scoreText(input, hearing);
  assert.ok(h.score > g.score);
  assert.ok(rank(h.priority) <= rank("High"), `${h.priority} ${h.score} ${h.reasons}`);
  assert.ok(h.bonuses.some((b) => b.label.includes("ISED + hearing aid compatibility")));
  assert.ok(h.topics.includes("hearing"));
});

test("hearing aid + Bluetooth co-occurrence and battery boosts apply in the hearing profile", () => {
  const item = { title: "Notice — Bluetooth hearing aids and rechargeable batteries", headings: "Government notices · Health, Dept. of" };
  const h = scoreText(item, hearing);
  assert.ok(h.bonuses.some((b) => b.label.includes("Hearing aid + Bluetooth")));
  assert.ok(h.bonuses.some((b) => b.label.includes("batteries")));
  assert.ok(rank(h.priority) <= rank("High"));
});

test("explanations name the depth and the matched concepts", () => {
  const titleOnly = scoreText({ title: "Regulations Amending the Medical Devices Regulations" }, general);
  assert.ok(titleOnly.reasons.at(-1).includes("title and headings only"));
  assert.equal(titleOnly.depth, "title");
  const full = scoreText({ title: "Regulations Amending the Medical Devices Regulations", body: "The Regulations Amending the Medical Devices Regulations introduce mandatory problem reporting and recall obligations." }, general);
  assert.equal(full.depth, "full");
  assert.ok(full.matches.some((m) => m.conceptId === "incident"));
  assert.ok(full.matches.some((m) => m.conceptId === "recall"));
  assert.ok(full.score >= titleOnly.score);
});

test("acronyms are matched case-sensitively and phrases as whole words", () => {
  const ai = scoreText({ title: "Notice to industry regarding AI-enabled medical devices" }, general);
  assert.ok(ai.matches.some((m) => m.conceptId === "ai"));
  const noAi = scoreText({ title: "Notice regarding aircraft maintenance in Mumbai" }, general);
  assert.ok(!noAi.matches.some((m) => m.conceptId === "ai"));
  const mdl = scoreText({ title: "MDL renewal deadline" }, general);
  assert.ok(mdl.matches.some((m) => m.conceptId === "mdl"));
  const words = scoreText({ title: "Recalls of medical devices" }, general);
  assert.ok(words.matches.some((m) => m.conceptId === "recall"));
  assert.ok(words.matches.some((m) => m.conceptId === "medical-device"));
});

test("Hearing Aids is the default, with General Medical Devices listed first and independently selectable", () => {
  assert.deepEqual(PROFILES.map((profile) => profile.id), ["general", "hearing"]);
  assert.equal(profileById("nope").id, "hearing");
  assert.equal(profileById(undefined).id, "hearing");
  assert.equal(profileById("general").id, "general");
  const input = { title: "Consultation on Bluetooth hearing aid compatibility", headings: "Radiocommunication Act" };
  assert.deepEqual(scoreText(input), scoreText(input, hearing));
});

const listTitle = "Order 2026-66-12-01 Amending the Domestic Substances List";
const cepa = "Canadian Environmental Protection Act, 1999";
const add = "1 Part 1 of the Domestic Substances List is amended by adding the following in numerical order:\n93964-99-9\n97808-07-6";
const remove = "2 Part 3 of the List is amended by deleting the following:\n11105-8";

test("DSL additions outrank simple removals and unconfirmed amendments", () => {
  const base = { title: listTitle, headings: cepa };
  const unknown = scoreText(base, hearing);
  const addition = scoreText({ ...base, body: add }, hearing);
  const removal = scoreText({ ...base, body: remove + "\nRegulatory Impact Analysis Statement\nThe List is amended by adding previously nominated substances." }, hearing);
  const mixed = scoreText({ ...base, body: add + "\n" + remove }, hearing);
  assert.equal(unknown.priority, "Medium");
  assert.match(unknown.reasons[0], /action unconfirmed/);
  assert.equal(addition.priority, "High");
  assert.ok(addition.topics.includes("materials"));
  assert.ok(addition.adjustments.some((item) => item.from < item.to));
  assert.equal(removal.priority, "Low");
  assert.match(removal.reasons[0], /removal only/);
  assert.equal(mixed.priority, "High");
  assert.match(mixed.reasons[0], /additions and removals/);
});

test("same-identifier re-listings and controls are distinguished from routine additions", () => {
  const base = { title: listTitle, headings: cepa };
  const relisting = scoreText({ ...base, body: add + "\n2 Part 3 of the List is amended by deleting the following:\n93964-99-9\n97808-07-6\nComing into Force" }, hearing);
  assert.equal(relisting.priority, "Medium");
  assert.match(relisting.reasons[0], /re-listed/);
  const conditions = scoreText({ ...base, body: add + "\nFor this substance, the significant new activity is as follows." }, hearing);
  assert(conditions.score > relisting.score);
  assert.match(conditions.reasons[0], /significant new activity/);
  const truncated = scoreText({ ...base, body: remove + "\n" + "unread ".repeat(3000) }, hearing);
  assert.match(truncated.reasons[0], /action unconfirmed/);
});

test("the non-domestic list does not trigger domestic addition priority", () => {
  const title = "Order Amending the Non‑domestic Substances List (Adding a Substance)";
  const result = scoreText({ title, headings: cepa, body: add }, hearing);
  assert(!result.topics.includes("materials"));
  assert.ok(rank(result.priority) > rank("High"));
});

test("scope limits demote cannabis and drug-only notices while preserving device obligations", () => {
  const headings = "Health, Dept. of · Food and Drugs Act";
  const drug = scoreText({ title: "Regulations Amending the Food and Drug Regulations (Drug Shortages)", headings, body: "Labelling, post-market reporting and medical device technology were mentioned in the consultation." }, hearing);
  const cannabis = scoreText({ title: "Regulations Amending Certain Department of Health Regulations (Miscellaneous Program)", headings, body: "Cannabis Regulations\nLicensing, labelling and international trade requirements.\nRegulatory Impact Analysis Statement\nAlso mentions the Medical Devices Regulations." }, hearing);
  const jointTitle = scoreText({ title: "Shortages and Discontinuation of Sale of Drugs and Medical Devices", headings }, hearing);
  const jointBody = scoreText({ title: "Regulations Amending the Food and Drug Regulations (Drug Shortages)", headings, body: "Medical Devices Regulations\nThe Medical Devices Regulations are amended to require incident reporting and a medical device shortage notice." }, hearing);
  assert.equal(drug.priority, "Low");
  assert.equal(cannabis.priority, "Low");
  assert.ok(drug.adjustments.some((item) => item.from > item.to));
  assert.ok(rank(jointTitle.priority) <= rank("High"));
  assert.ok(rank(jointBody.priority) <= rank("High"));
});

test("a materials rule stays visible without a hearing keyword", () => {
  const rule = scoreText({ title: "Regulations Amending the Prohibition of Certain Toxic Substances Regulations", headings: cepa }, hearing);
  assert.ok(rank(rule.priority) <= rank("High"));
  assert.ok(rule.topics.includes("materials"));
});

test("internal review reserves Critical for strong direct device rules", () => {
  const fees = {
    title: "Notice of annual adjustment of the Fees in Respect of Drugs and Medical Devices Order",
    headings: "Health, Dept. of · Food and Drugs Act",
    body: "Health Canada adjusts medical device licensing fees for medical devices.",
  };
  const rule = {
    title: "Regulations Amending the Medical Devices Regulations (Post-market Surveillance)",
    headings: "Health, Dept. of · Food and Drugs Act",
    body: "The Medical Devices Regulations are amended to require medical device incident reporting, recalls and post-market surveillance.",
  };
  assert.equal(scoreText(fees, hearing).priority, "Critical");
  assert.equal(scoreText(fees, hearing, INTERNAL_REVIEW_CONFIG).priority, "High");
  assert.equal(scoreText(rule, hearing, INTERNAL_REVIEW_CONFIG).priority, "Critical");
  assert.equal(scoreText({ title: listTitle, headings: cepa, body: add }, hearing, INTERNAL_REVIEW_CONFIG).priority, "Medium");
});

test("internal topics omit incidental mentions and retain the match evidence", () => {
  const input = {
    title: "Regulations Amending the Companies’ Creditors Arrangement Regulations",
    headings: "Industry, Dept. of · Companies’ Creditors Arrangement Act",
    body: "Accessibility, privacy, personal information and complaints were discussed.",
  };
  const result = scoreText(input, hearing, INTERNAL_REVIEW_CONFIG);
  assert.deepEqual(result.topics, []);
  assert.ok(result.matches.some((match) => match.conceptId === "ised"));
  assert.ok(result.matches.some((match) => match.conceptId === "privacy"));
  const device = scoreText({ title: "Hearing aid compatibility, wireless technology and medical device recalls" }, hearing, INTERNAL_REVIEW_CONFIG);
  assert.equal(device.topics.length, 2);
  assert.ok(device.topics.includes("hearing"));
});
