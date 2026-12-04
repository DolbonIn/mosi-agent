/**
 * The checks the slide JSON must pass before a page is drawn (DD 1935 §5-2 limits, §5-3 rows that JSON can decide, B-2).
 * A broken rule goes back to the model with these words (§5-2 said one rewrite; team-lead 1309 gives the model's tool two,
 * the third draft is the last); the DOM checks (font sizes,
 * overlaps, clipping) come after rendering. Every text of the model's is counted as read, with its figures filled.
 */
import { textW, type LevelKind } from "@pickle/quant";
import { chars, figureText, fill, isSentence, josa, lintModelText, REF_RE } from "./text";
import { DECK_KINDS, GRADES, TAKEAWAY_KINDS, TALK_HEADLINE, TALK_KICKER, TALK_LINE_MAX, TALK_ROWS_MAX, TALK_ROWS_MIN, type DeckData, type DeckFail, type DeckFigure, type DeckSpec, type Slide, type TableSlide } from "./types";

/**
 * deck-3c (team-lead 1852 I, 1857; DD 1856): the words of a condition against where its reading is now. A phrase that
 * moves toward a line the reading is already past, or holds a side it is not on, says what is not so (real-6: 하이일드
 * 스프레드가 {hy_th}를 넘으면, at 3.6 over 3.5). Each class with the phrases that find it; 켜지 only in a risk. deck-3c-2
 * (DD 2010-b, team-lead 2011): a condition is also written 넘는 경우, 넘음, 머묾, 도달 (real-7 wrote no -면 at all), never a
 * past form (위로 올라섰어요 says what is so); a side word counts only at a word's head (위험이 유지, 우위 유지 are none).
 * A 하다 noun's present form says what is so too (상회해요, 이탈 중: DD 2044-b), and 하향 돌파 is a fall (team-lead 2044)
 */
/**
 * a 하다 noun as a condition: 도달, 도달하면, 도달하는, 도달함, 도달할, 도달 시; never what is so already: 도달했, 도달한,
 * 도달해요, 도달 중. A hold says what is so and can be wrong now (위를 유지해요 under the line): `now` reads its present forms
 */
const ha = (n: string[], now = false) => `(?:${n.join("|")})(?:하면|하는|함|할${now ? "|해요|\\s*중" : ""}|\\s*시)?(?!했|한|해|된|됐|되|하였|하여${now ? "" : "|\\s*중"})`;
/** a side word at a word's head, with one particle at most */
const sideWord = (w: string) => `(?<![가-힣])(?:${w})(?:을|를|에서|에|으로|로|은|는)?\\s*`;
const HOLD = `(?:유지되(?:면|는)|유지됨|유지될|${ha(["유지"], true)}|머물(?:면|며|러)|머무는|머묾|머물(?=\\s)|머무르(?:면|는)|머무름|머무를)`;
const RELATION: readonly { kind: "up" | "down" | "hold-below" | "hold-above" | "near" | "on"; re: RegExp }[] = [
  { kind: "up", re: new RegExp(["넘(?:으면|는|음|을)", "넘어(?:서면|서는|섬|설|가면|가는|감|갈)", "넘기(?:면|는)|넘김|넘길", "웃돌면|웃도는|웃돎|웃돌(?=\\s)", ha(["상회", "(?<!하향\\s*)돌파"]), `(?<=\\}(?:을|를)?\\s*)${ha(["회복"])}`, "위로\\s*(?:올라(?:서면|서는|섬|설|가면|가는|감|갈)|오르(?:면|는)|오름|오를)"].join("|")) },
  { kind: "down", re: new RegExp(["밑돌면|밑도는|밑돎|밑돌(?=\\s)", ha(["하회", "이탈", "하향\\s*돌파"]), "(?:아래로|밑으로)\\s*(?:내려(?:가면|가는|감|갈|서면|서는|섬|설)|밀리(?:면|는)|밀림|밀릴|떨어지(?:면|는)|떨어짐|떨어질|빠지(?:면|는)|빠짐|빠질)", "깨지(?:면|는)|깨짐|깨질|무너지(?:면|는)|무너짐|무너질"].join("|")) },
  { kind: "hold-below", re: new RegExp(`${sideWord("미만|아래쪽|아래|밑")}${HOLD}`) },
  { kind: "hold-above", re: new RegExp(`${sideWord("이상|위쪽|위")}${HOLD}`) },
  { kind: "near", re: new RegExp(["가까워지|가까워짐|가까워질", "다가가|다가감|다가갈|다가서|다가섬|다가설", "닿(?:으면|는|음|을)", ha(["근접", "도달"])].join("|")) },
  { kind: "on", re: /켜지|켜져|켜질|켜짐/ },
];

/** where a reading is against a line; at the line, the line's own rule (≥ is on the signal side, > is not), and a line
 * with no signal side (a 200-day line) says nothing there */
function sideOf(r: number, l: DeckFigure): "above" | "below" | null {
  if (r !== l.value) return r > (l.value as number) ? "above" : "below";
  if (!l.signalSide) return null;
  return !l.strict ? l.signalSide : l.signalSide === "above" ? "below" : "above";
}

/**
 * the relation whats for one text: `field` the model's field, `readingId` what the line measures, `lineId` the line; in
 * a risk (`risk`) 켜지 counts too. Nothing when either value is missing or the two are not in one unit (capex_th is a
 * rate, its reading a count of companies). DD 1856's five forms: the word as written, the lines not passed yet (N)
 */
export function relationFaults(field: string, text: string, readingId: string, lineId: string, figures: Readonly<Record<string, DeckFigure>>, risk: boolean): string[] {
  const l = figures[lineId];
  const r = figures[readingId];
  if (!l || !r || l.of !== readingId || typeof l.value !== "number" || typeof r.value !== "number" || (l.unit ?? "") !== (r.unit ?? "")) return [];
  const rv = r.value;
  const now = sideOf(rv, l);
  if (!now) return [];
  const others = Object.entries(figures).filter(([id, f]) => id !== lineId && f.of === readingId && typeof f.value === "number");
  const lines = (keep: (f: DeckFigure) => boolean) => others.filter(([, f]) => keep(f)).map(([id]) => `{${id}}`).join("·");
  const V = `{${readingId}}`;
  const T = `{${lineId}}`;
  const out: string[] = [];
  for (const { kind, re } of RELATION) {
    if (kind === "on" && !risk) continue;
    const m = re.exec(text);
    if (!m) continue;
    const w = `"${m[0]}"${josa(m[0], "는")} 맞지 않아요`;
    if (kind === "up" && now === "above") {
      const n = lines((f) => sideOf(rv, f) === "below");
      out.push(`${field}: ${V}는 이미 ${T} 위라서 ${w}. ${n ? `아직 넘지 않은 선(${n})을 부르거나, ` : ""}내려오는 쪽으로 써요`);
    } else if (kind === "down" && now === "below") {
      const n = lines((f) => sideOf(rv, f) === "above");
      out.push(`${field}: ${V}는 이미 ${T} 아래라서 ${w}. ${n ? `아직 내려가지 않은 선(${n})을 부르거나, ` : ""}올라오는 쪽으로 써요`);
    } else if (kind === "hold-below" && now !== "below") out.push(`${field}: ${V}는 지금 ${T} 아래가 아니라서 ${w}. 내려오는 쪽으로 써요`);
    else if (kind === "hold-above" && now === "below") out.push(`${field}: ${V}는 지금 ${T} 아래라서 ${w}. 올라오는 쪽으로 써요`);
    else if ((kind === "near" || kind === "on") && l.signalSide && now === l.signalSide) {
      const n = lines((f) => f.signalSide === l.signalSide && sideOf(rv, f) !== f.signalSide);
      if (kind === "near") out.push(`${field}: ${V}는 이미 ${T}를 지나서 ${w}. ${n ? `아직 지나지 않은 선(${n})을 부르거나, ` : ""}되돌아오는 쪽으로 써요`);
      else out.push(`${field}: ${T} 신호는 이미 켜져 있어서 ${w}. ${n ? `꺼지는 쪽으로 쓰거나, 아직 켜지지 않은 선(${n})을 불러요` : "꺼지는 쪽으로 써요"}`);
    }
  }
  return out;
}

/**
 * deck-3c-4a (DD 0041 2, agent-runtime 0831 3 B): a line's own words — its name less the words it shares at the head with
 * its reading's name (S&P500 50일선 of S&P500 → 50일선; TQQQ 손절 of TQQQ 종가 → 손절; 근원 CPI 악화 신호 기준 of 근원 CPI
 * 전월 대비 → 악화 신호 기준). Empty for a line with no reading or no words of its own
 */
export function lineTail(lineId: string, figures: Readonly<Record<string, DeckFigure>>): string {
  const l = figures[lineId];
  const r = l?.of ? figures[l.of] : undefined;
  if (!l || !r) return "";
  const a = (l.name ?? "").trim().split(/\s+/).filter(Boolean);
  const b = (r.name ?? "").trim().split(/\s+/).filter(Boolean);
  let k = 0;
  while (k < a.length && k < b.length && a[k] === b[k]) k++;
  return a.slice(k).join(" ");
}

/** a state said now (team-lead 1928): where a reading is, never a condition (넘으면, 위로 오르면 are relationFaults') */
const STATE_END = "(?:예요|이에요|입니다|에\\s*있|에서|인데|이고|이지만|지만|라서|이라|를\\s*유지|를\\s*지키|(?=\\s|$|[,.·)]))";
const STATE: readonly { side: "above" | "below"; re: RegExp }[] = [
  { side: "above", re: new RegExp(`(?<![가-힣])위${STATE_END}|웃돌(?:아요|고|며|면서|아\\s*있|았|어요)|넘(?:었|겼|어섰|어서\\s*있|어\\s*있)|${["상회", "돌파"].map((w) => `${w}(?:해요|하고|하며|했|\\s*중|하는\\s*중)`).join("|")}|올라(?:섰|\\s*있)`, "g") },
  { side: "below", re: new RegExp(`(?<![가-힣])(?:아래|밑)${STATE_END}|밑돌(?:아요|고|며|면서|았|어요)|${["하회", "이탈"].map((w) => `${w}(?:해요|하고|하며|했|\\s*중|하는\\s*중)`).join("|")}|내려(?:왔|섰|와\\s*있)`, "g") },
];
/** a name read aloud ends in a final consonant: a digit's reading (500 오백, 2 이), a Latin letter's name (L 엘, X 엑스, Q 큐), a syllable's own */
const hasJong = (name: string): boolean => {
  const t = name.trimEnd();
  const last = t.at(-1) ?? "";
  if (/[0-9]/.test(last)) return /0$|[13678]$/.test(t);
  if (/[A-Za-z]/.test(last)) return /[LMNRlmnr]/.test(last);
  const code = last.charCodeAt(0) - 0xac00;
  return code >= 0 && code < 11172 && code % 28 !== 0;
};
/** 은/는 and 이에요/예요 after a name (S&P500은, VIX는; SOXL이에요, TQQQ예요), which josa leaves as written for digits and letters */
const topic = (name: string): string => (hasJong(name) ? "은" : "는");
/**
 * team-lead 1735 1-3 (real-2: a note over 40 came back over 40, the model cannot count the filled figures): a limit fail says
 * the length now, filled, and how many characters come off
 */
const cut = (len: number, max: number): string => `(지금 ${len}자, ${len - max}자 줄여요)`;
/**
 * team-lead 1031 4 (real-4: a level-chart note of three ids, 41 filled, sent back four times as it was — the model reads
 * its ids, not the 41): a text that names ids shows itself filled (the menu's figure texts), and its length
 */
const cutAs = (raw: string, plain: string, max: number): string => (new RegExp(REF_RE.source).test(raw) ? `(채우면 "${plain}" ${chars(plain)}자, ${chars(plain) - max}자 줄여요)` : cut(chars(plain), max));
const copula = (name: string): string => (hasJong(name) ? "이에요" : "예요");
const objp = (name: string): string => (hasJong(name) ? "을" : "를");
/** 로 after a vowel or ㄹ, 으로 after another final consonant, as hasJong reads it (봐요로, 길로, SOXL로; 쪽으로, S&P500으로) */
const ro = (word: string): string => {
  const t = word.trimEnd();
  const code = (t.at(-1) ?? "").charCodeAt(0) - 0xac00;
  const rieul = code >= 0 && code < 11172 ? code % 28 === 8 : /[178LRlr]$/.test(t);
  return hasJong(t) && !rieul ? "으로" : "로";
};
const reWords = (name: string) => name.trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s*");
/** a line's words end where a word does: a particle at most, 선 after 기준 (기준선을) */
const LINE_END = "(?:선)?(?:을|를|은|는|이|가|에|의|과|와|도|으로|로)?(?=\\s|$|[,.·)]|예요|이에요)";

/**
 * deck-3c-4a (team-lead 1928, 0832 4): the summary's states — a reading said above or below a line now. The line is
 * named by its id (the reading is its `of`), or, when `byWords`, by its tail or the tail's last words after a reading
 * the line names (S&P500은 … 50일선 아래예요; VIX는 {vix}로 기준 아래예요, where 기준 is any VIX line's). Each state
 * goes with the nearest line named before it; a state wrong against every line its words may mean goes back, with the
 * side it is on and the two values as the menu writes them. Not read (DD 1030-b, a miss costs less than a wrong catch):
 * a line by words with another subject between it and its reading (F1); a line with an above word and a below word
 * before the next line (F2, where it moved); a state said not to be (F3); a state in a condition, asked, granted or that
 * may be (F5: 위에 있으면, 아래에 있을 때, 위에 있는지, 아래에 있어도, 아래에 있을 수도). The what quotes the state's words whole (F4).
 * deck-3c-5b (DD 1811-b): F5 reads the state's clause — the words after it through the first that ends a said state —
 * so 아래에서 이틀 연속 마감하면, 아래에서 거래될 때, 위에서 머무는 한, 있고 … 위면 and 위에 있어야 go unread, and 아래에 있어
 * 흐름이 약해지면, 아래인데 반등하면 are read. 위에서 버텨야 goes unread too: a miss DD takes
 * deck-3c-5 (agent-runtime 1653, team-lead 1658): a risk item's text is read too, as a summary line is (real-9 20장)
 */
export function stateFaults(field: string, text: string, figures: Readonly<Record<string, DeckFigure>>, byWords = true): string[] {
  const t = String(text ?? "");
  const lines = Object.entries(figures).filter(([, f]) => f.of && figures[f.of] && typeof f.value === "number");
  const readings = new Set(lines.map(([, f]) => f.of!));
  // the readings named: by id, or by name at a word's head (the longest name there)
  const said: { at: number; end: number; id: string }[] = [];
  for (const m of t.matchAll(REF_RE)) if (readings.has(m[1]!)) said.push({ at: m.index!, end: m.index! + m[0].length, id: m[1]! });
  if (byWords) {
    const byAt = new Map<number, { id: string; len: number }>();
    for (const id of readings) {
      const name = figures[id]!.name ?? "";
      if (!name.trim()) continue;
      for (const m of t.matchAll(new RegExp(`(?<![가-힣A-Za-z0-9])${reWords(name)}`, "g"))) {
        const was = byAt.get(m.index!);
        if (!was || m[0].length > was.len) byAt.set(m.index!, { id, len: m[0].length });
      }
    }
    for (const [at, { id, len }] of byAt) said.push({ at, end: at + len, id });
  }
  said.sort((a, b) => a.at - b.at);
  const near = (id: string, before: number) => {
    const at = said.filter((x) => x.id === id && x.at < before).map((x) => x.at);
    return at.length ? before - Math.max(...at) : Number.POSITIVE_INFINITY;
  };
  // the lines named: by id; by words, a tail's last words after a reading of theirs is named (the longest words at an end)
  type Named = { at: number; end: number; ids: string[]; words: boolean };
  const named: Named[] = [];
  for (const m of t.matchAll(REF_RE)) if (figures[m[1]!]?.of && lines.some(([id]) => id === m[1])) named.push({ at: m.index!, end: m.index! + m[0].length, ids: [m[1]!], words: false });
  if (byWords) {
    const byEnd = new Map<number, Named & { len: number }>();
    for (const [id, f] of lines) {
      if (!said.some((x) => x.id === f.of)) continue;
      const tail = lineTail(id, figures).split(" ").filter(Boolean);
      for (let k = 0; k < tail.length; k++) {
        const words = tail.slice(k).join(" ");
        for (const m of t.matchAll(new RegExp(`(?<![가-힣A-Za-z0-9])${reWords(words)}(?=${LINE_END})`, "g"))) {
          const end = m.index! + m[0].length;
          const was = byEnd.get(end);
          if (!was || m[0].length > was.len) byEnd.set(end, { at: m.index!, end, ids: [id], words: true, len: m[0].length });
          else if (m[0].length === was.len && !was.ids.includes(id)) was.ids.push(id);
        }
      }
    }
    named.push(...byEnd.values());
  }
  named.sort((a, b) => a.at - b.at);
  // F1: no other subject between a reading's name and a line's words: no sentence's end, no word ending in 은/는/이/가
  // but a line's (200일선은). The word glued to the reading's name is its own (S&P500은, 2년물 금리는); 코스피는 is another
  const lineWords = new Set(lines.flatMap(([id]) => lineTail(id, figures).split(" ").filter(Boolean).flatMap((w) => [w, `${w}선`])));
  const oneSubject = (from: number, to: number) => {
    const gap = t.slice(from, to);
    if (/[.!?](?![0-9])/.test(gap)) return false;
    return !gap.split(/\s+/).slice(1).some((w) => {
      const bare = w.replace(/[,)\]"'”’·:;]+$/, "");
      return /.[은는이가]$/.test(bare) && !lineWords.has(bare.slice(0, -1));
    });
  };
  // F3, F4: the words a state stands in, whole (위에 있어요, 넘겼어요), and the words just before and after them
  const wordsAt = (at: number, end: number) => {
    const start = at - t.slice(0, at).match(/\S*$/)![0].length;
    const stop = end + t.slice(end).search(/\s|$/);
    const raw = t.slice(start, stop);
    const whole = raw.replace(/^[("'“‘[]+/, "").replace(/[.,!?)\]"'”’·…:;]+$/, "");
    // F5 (DD 1811-b): the state's clause — the words after it up to a comma or a point (not one inside a number: 1.5%,
    // 2,600; agent-runtime 1840: 위에서 1.5% 밀리면 is a condition), through the
    // first that ends a said state (있어, 있어서, 있지만, 아래인데, 해요; 에서 is a place, not 서, and 고 or 며 runs on:
    // 있고 … 위면 is one condition). Empty when the state's own word ends one (위에 있어, 아래예요, 아래인데)
    const END = /(?:[어아여요데]|지만|(?<!에)서)$/;
    const after: string[] = [];
    if (!/[,.!?;]["'”’)\]]*$/.test(raw) && !END.test(whole))
      for (const x of t.slice(stop).split(/[,.!?;](?![0-9])/)[0]!.trim().split(/\s+/).filter(Boolean)) {
        after.push(x);
        if (END.test(x)) break;
      }
    return { whole, before: t.slice(0, start).match(/(\S*)\s*$/)![1]!, next: t.slice(stop).match(/^\s*(\S*)/)![1]!, after };
  };
  const states = STATE.flatMap(({ side, re }) => [...t.matchAll(re)].map((m) => ({ at: m.index!, end: m.index! + m[0].length, side }))).sort((a, b) => a.at - b.at);
  const out: string[] = [];
  let from = 0;
  for (const s of states) {
    const line = named.filter((x) => x.end <= s.at && x.at >= from).at(-1);
    if (!line) continue;
    from = s.at + 1;
    // F2: an above word and a below word after one line, before the next line or the end, say where it moved from
    const until = Math.min(t.length, ...named.filter((x) => x.at >= line.end).map((x) => x.at));
    if (new Set(states.filter((x) => x.at >= line.end && x.at < until).map((x) => x.side)).size > 1) continue;
    // F3: a state said not to be (위에 있지 않아요; 못 넘었어요, 안 넘었어요)
    const w = wordsAt(s.at, s.end);
    if (/않|못|아니/.test(`${w.whole} ${w.next}`) || /^(?:못|안)$/.test(w.before)) continue;
    // F5: a state in a condition (위에 있으면, 위에서 버티지 못하면, 아래에서 이틀 연속 마감하면; 위에 있어야): 면 or 야 ends its
    // words or a word of its clause (반면 is no 면), or a clause word starts with 때 (not 때문), 경우 or 동안, or is 한, 수,
    // 수도, 수는, 수가 (DD 1811-b). A risk item is a condition more often than not (DD 1030-b: a miss costs less than a
    // wrong catch). Nor one asked (위에 있는지, 아래에 있을지) or granted (아래에 있어도, 넘었더라도): its own word only (VIX도)
    if ([w.whole, ...w.after].some((x) => (/면$/.test(x) && x !== "반면") || /야$/.test(x)) || w.after.some((x) => /^(?:때(?!문)|경우|동안)/.test(x) || /^(?:한|수|수도|수는|수가)$/.test(x))) continue;
    if (/[을는]지$|도$/.test(w.whole)) continue;
    // F1: by words, the readings named before the line with no other subject between
    const told = line.words ? line.ids.filter((id) => { const r = said.filter((x) => x.id === figures[id]!.of && x.at < line.at).at(-1); return !!r && oneSubject(r.end, line.at); }) : line.ids;
    if (!told.length) continue;
    // two readings' lines in one name (200일선 after S&P500 and 코스피): the reading named nearest before
    const d = told.map((id) => near(figures[id]!.of!, line.at));
    const best = Math.min(...d);
    const ids = told.filter((_, k) => d[k] === best);
    const sides = ids.map((id) => {
      const l = figures[id]!;
      const r = figures[l.of!]!;
      if (typeof r.value !== "number" || (l.unit ?? "") !== (r.unit ?? "")) return null;
      return sideOf(r.value, l);
    });
    if (!sides.every((x) => x && x !== s.side)) continue;
    // the line nearest the reading's value, of those its words may mean
    const r = figures[figures[ids[0]!]!.of!]!;
    const id = [...ids].sort((a, b) => Math.abs((figures[a]!.value as number) - (r.value as number)) - Math.abs((figures[b]!.value as number) - (r.value as number)))[0]!;
    const l = figures[id]!;
    const now = sides[ids.indexOf(id)]!;
    const rn = r.name?.trim() || `{${l.of}}`;
    const ln = lineTail(id, figures) || l.name?.trim() || `{${id}}`;
    out.push(`${field}: "${w.whole}"${josa(w.whole, "는")} 맞지 않아요. ${rn}${topic(rn)} ${ln} ${now === "above" ? "위" : "아래"}예요(${figureText(r)} ${now === "above" ? ">" : "<"} ${figureText(l)})`);
  }
  return out;
}

/**
 * DD 1345 F1: what a server-drawn slide draws — its texts never name these, and no numbers3 takes them when the deck
 * has that slide (the stage board and the gauges draw the stages and the met counts, the grid the core counts)
 */
export const DRAWN_IDS: Readonly<Record<string, readonly string[]>> = {
  "signal-board": ["escape_label", "recovery_label", "worse_met", "severe_met", "recover_met"],
  gauges: ["escape_label", "recovery_label", "worse_met", "severe_met", "recover_met"],
  grid11: ["core_risk", "core_caution", "core_normal", "core_unknown"],
};
/** team-lead 1339 (가): a numbers3 figure's name is its label, on one line of the 368 px column at 19 px bold */
export const N3_NAME_MAX = 15;
export const DECK_MIN = 24;
export const DECK_MAX = 30;
export const TABLE_ROWS = 6;
/** FA7 allows 14 rows; at 17 px with 7.5 px padding a row is 35 px, and the body (416) holds a header and ten */
export const APPENDIX_ROWS = 10;
export const TIMELINE_EVENTS = 8;
/** deck-4a (DD 1734 2, 3; DD 1814 C2): the cards' lines, the panels' notes, the band's text and its blue end */
export const CARD_LINE_BIG = 24;
export const CARD_LINE_SMALL = 28;
export const PANEL_NOTE_ONE = 60;
export const PANEL_NOTE_TWO = 40;
export const TAKEAWAY_TEXT = 40;
export const TAKEAWAY_EM = 16;
/** the head (MF 1938 3): the tab row is 1152 wide at most, less the edition at the right (15 px, 600) and this gap */
export const TABS_W = 1152;
export const BOARD_GAP = 48;
export const BOARD_PX = 15;
/** B-2: the level chart shows every one of these (kept for the board that brings a support level; not checked in 3b) */
export const LEVELS_NEEDED: readonly LevelKind[] = ["support", "resistance", "buyZone", "target1", "stop"];
/**
 * deck-3b (team-lead 1024, DD 1024): the levels a level chart needs while 3b lasts — a stop. The chart draws the levels
 * the symbol screen draws (the person's rules, chartLevels), and those have no support kind.
 */
export const LEVELS_NEEDED_3B: readonly LevelKind[] = ["stop"];

/** a text of the model's on a slide, with its limit */
interface ModelText {
  field: string;
  text: string;
  max: number;
}

/** a condition id written in the model's words: A2, D1, R3 (never inside a longer word or number) */
const COND_ID = /(?<![A-Za-z0-9])[ADR][1-8](?![0-9])/g;

/**
 * DD 1704 3: a gauges note names only the conditions that could bring the next stage — the unmet ones of the group its
 * next line counts (stages.noteIds). A met one is on already, an unknown one may never be read, and another group's
 * does not move that stage, so naming any of them leads the reader wrong.
 */
export function noteNames(note: string, focus: "escape" | "severe" | "recovery", st: NonNullable<DeckData["stages"]>): string[] {
  const line = focus === "recovery" ? st.next.recovery : st.next.escape;
  const allowed = new Set(focus === "recovery" ? st.noteIds.recovery : st.noteIds.escape);
  const all = [...st.conditions.escape, ...st.conditions.severe, ...st.conditions.recovery];
  // a row the slide does not draw is B2-rows' (team-lead 1456)
  const drawn = new Set(st.conditions[focus].map((c) => c.id));
  // team-lead 1137 3 (real-1: the same note three times): each says what to do — take the id out — and which ids this
  // slide's note may name instead (the allowed ones it draws: another is B2-rows'), or that it names none
  const may = [...allowed].filter((id) => drawn.has(id));
  const todo = may.length ? `빼요. 이 장의 note가 부를 수 있는 조건은 ${may.join("·")}${copula(may.at(-1)!)}` : "빼요. 이 장의 note는 조건 id 없이 써요";
  const out: string[] = [];
  for (const id of new Set(note.match(COND_ID) ?? [])) {
    if (allowed.has(id) || !drawn.has(id)) continue;
    const c = all.find((x) => x.id === id);
    if (!c) out.push(`note의 ${id}${topic(id)} 없는 조건이에요. ${todo}`);
    else if (c.status === "unknown") out.push(`note의 ${id}${topic(id)} 확인 불가라서 부르지 않아요. ${todo}`);
    else if (c.status === "met") out.push(`note의 ${id}${topic(id)} 이미 충족이에요. ${todo}`);
    else out.push(line ? `note의 ${id}${topic(id)} 다음 단계가 세는 조건이 아니에요(${line}). ${todo}` : `다음 단계 줄이 없어서 note가 조건(${id})을 부르지 않아요. ${todo}`);
  }
  return out;
}

/**
 * DD 1612, team-lead 1613: the deck speaks 해요체 — a sentence that ends in 다 (해라체, 합쇼체: 이르다, 가른다, 합니다) is
 * a fail; a noun or a particle that ends in 다 (과다, 바다, 보다, 마다) is not a sentence end
 */
const VOICE_OK = /(?:과다|바다|보다|마다)$/;
export function voiceEnd(text: string): string | null {
  for (const sentence of String(text ?? "").split(/[.?!…]+/)) {
    const last = (sentence.trim().split(/\s+/).at(-1) ?? "").replace(/[^가-힣]+$/, "");
    if (/다$/.test(last) && !VOICE_OK.test(last)) return last;
  }
  return null;
}

/** the condition rows a text names: A/D/R and a number, a range (D1~D5, A1–A8) spread out (DD 1455) */
const ROW_RE = /(?<![A-Za-z0-9])([ADR])(\d{1,2})(?:\s*[~∼〜–—-]\s*([ADR])?(\d{1,2}))?(?![0-9])/g;
export function rowTokens(text: string): { text: string; ids: string[] }[] {
  return [...text.matchAll(ROW_RE)].map((m) => {
    const [all, l, a, l2, b] = m as unknown as [string, string, string, string | undefined, string | undefined];
    if (b === undefined) return { text: all, ids: [`${l}${a}`] };
    const lo = Number(a);
    const hi = Number(b);
    if ((l2 && l2 !== l) || hi < lo || hi - lo > 20) return { text: all, ids: [`${l}${a}`, `${l2 ?? l}${b}`] };
    return { text: all, ids: Array.from({ length: hi - lo + 1 }, (_, i) => `${l}${lo + i}`) };
  });
}

/** every text the model wrote on a slide, with its limit (DD 1935 §5-2) */
export function modelTexts(s: Slide): ModelText[] {
  const out: ModelText[] = [
    { field: "kicker", text: s.kicker, max: 16 },
    { field: "headline", text: s.headline, max: 30 },
  ];
  // real-3: a field the model must write is listed even when missing, so validateDeck says it is empty (render needs it)
  const add = (field: string, text: unknown, max: number) => {
    out.push({ field, text: text as string, max });
  };
  // a table cell may be left out (an empty cell); one that is there is listed, text or not
  const cell = (field: string, text: unknown, max: number) => {
    if (text !== undefined && text !== null) out.push({ field, text: text as string, max });
  };
  switch (s.kind) {
    case "hero":
      add("lead", s.lead, 80);
      break;
    case "numbers3":
      // the label is checked in validateDeck's numbers3 case: it is the figure's name, or for a figure without one ≤10
      (s.items ?? []).forEach((it, i) => add(`items[${i}].note`, it.note, 30));
      break;
    case "signal-board":
    case "gauges":
    case "level-chart":
      add("note", s.note, 40);
      break;
    case "issue+capture":
      (s.captures ?? []).forEach((c, i) => add(`captures[${i}].caption`, c.caption, 40));
      (s.points ?? []).forEach((p, i) => {
        add(`points[${i}].label`, p.label, 8);
        add(`points[${i}].text`, p.text, 50);
      });
      break;
    case "table":
    case "appendix":
      (s.columns ?? []).forEach((c, i) => add(`columns[${i}].label`, c.label, 10));
      (s.rows ?? []).forEach((r, i) => Object.entries(r ?? {}).forEach(([k, v]) => cell(`rows[${i}].${k}`, v, 24)));
      break;
    case "roe-pbr":
    case "flows":
      (s.notes ?? []).forEach((n, i) => add(`notes[${i}]`, n, 40));
      break;
    case "scenarios":
      (s.cols ?? []).forEach((c, i) => {
        add(`cols[${i}].name`, c.name, 12);
        (c.triggers ?? []).forEach((t, k) => add(`cols[${i}].triggers[${k}]`, t, 30));
      });
      break;
    case "risks":
      (s.items ?? []).forEach((it, i) => add(`items[${i}].text`, it.text, 40));
      break;
    case "if-then":
      (s.rows ?? []).forEach((r, i) => {
        add(`rows[${i}].if`, r.if, 30);
        add(`rows[${i}].then`, r.then, 30);
        add(`rows[${i}].basis`, r.basis, 30);
      });
      break;
    // deck-4a (DD 1734 2, agent-runtime 1800 2): the big card's line ≤24, a small card's question ≤28
    case "stat-cards":
      (s.cards ?? []).forEach((c, i) => add(`cards[${i}].line`, c?.line, i === 0 ? CARD_LINE_BIG : CARD_LINE_SMALL));
      break;
    // snap-x-search (DD 1051 2): each row's line (its id is data's: validateDeck)
    case "talk":
      (s.rows ?? []).forEach((r, i) => add(`rows[${i}].line`, r?.line, TALK_LINE_MAX));
      break;
    // DD 1814 C2: a note ≤60 beside one panel, ≤40 each beside two (half of 1120, two lines)
    case "line-threshold": {
      const two = (s.panels ?? []).length > 1;
      (s.panels ?? []).forEach((p, i) => add(`panels[${i}].note`, p?.note, two ? PANEL_NOTE_TWO : PANEL_NOTE_ONE));
      break;
    }
    default:
      break;
  }
  // DD 1734 3: the band's text ≤40 on the kinds that may close on one (its shape and em are validateDeck's)
  const tk = (s as { takeaway?: { text?: unknown } }).takeaway;
  if (tk && typeof tk === "object" && !Array.isArray(tk) && TAKEAWAY_KINDS.includes(s.kind)) add("takeaway.text", tk.text, TAKEAWAY_TEXT);
  return out;
}

/** the figure ids a slide names outside its texts */
function slideRefs(s: Slide): { field: string; id: string }[] {
  switch (s.kind) {
    case "numbers3":
      return (s.items ?? []).map((it, i) => ({ field: `items[${i}].ref`, id: it.ref }));
    case "scenarios":
      return (s.cols ?? []).flatMap((c, i) => [
        ...(c.probRef ? [{ field: `cols[${i}].probRef`, id: c.probRef }] : []),
        ...(c.amplitudeRef ? [{ field: `cols[${i}].amplitudeRef`, id: c.amplitudeRef }] : []),
      ]);
    case "risks":
      return (s.items ?? []).flatMap((it, i) => [
        { field: `items[${i}].ref`, id: it.ref },
        { field: `items[${i}].thresholdRef`, id: it.thresholdRef },
      ]);
    case "stat-cards":
      return (s.cards ?? []).map((c, i) => ({ field: `cards[${i}].ref`, id: c?.ref }));
    case "line-threshold":
      return (s.panels ?? []).map((p, i) => ({ field: `panels[${i}].ref`, id: p?.ref }));
    default:
      return [];
  }
}

/**
 * team-lead 1137 4: every rule id a deck's checks can give (validateDeck, its text checks, the job's and the render
 * checks'), the only words a failed scheduled try's log line may carry (a test reads deck/ for any id missing here)
 */
export const DECK_RULES: readonly string[] = [
  "B2-captures", "B2-cards", "B2-clip", "B2-column", "B2-conflict", "B2-disclaimer", "B2-dot", "B2-font",
  "B2-hero64", "B2-icon", "B2-label", "B2-levels", "B2-mixed", "B2-name", "B2-next", "B2-note", "B2-ofl", "B2-once",
  "B2-order", "B2-overlap", "B2-pages", "B2-pair", "B2-person", "B2-relation", "B2-repeat", "B2-risks", "B2-rows",
  "B2-said", "B2-same", "B2-sections", "B2-series", "B2-server", "B2-size", "B2-source", "B2-takeaway", "B2-talk", "B2-then",
  "B2-threshold", "B2-trigger", "B2-value", "B2-voice", "B2-word", "copy", "FA4-1", "FA4-10", "FA4-11", "FA4-12",
  "FA4-2", "FA4-3", "FA4-4", "FA4-6", "FA4-7", "FA4-8", "FA4-9", "FA7", "limit", "schema",
];

/** a try's fails as one log field: each rule id of DECK_RULES with its count, most first (any other id is "other") */
export function ruleCounts(fails: readonly { rule: string }[]): string {
  const n = new Map<string, number>();
  for (const f of fails) {
    const r = DECK_RULES.includes(f.rule) ? f.rule : "other";
    n.set(r, (n.get(r) ?? 0) + 1);
  }
  return [...n].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map(([r, c]) => `${r}×${c}`).join(" ") || "none";
}

/**
 * snap-x-search (DD 1051 2): how a talk line ends — what the post said, as said (…다고 썼어요, …라고 밝혔어요, …다고
 * 전했어요)
 */
export const TALK_END = /[다라]고 (썼|밝혔|전했)어요$/;
/** DD 1051 3: a talk id (data.talk's key), and the words that say an X post — both only on the talk slide */
export const TALK_ID = /(?<![A-Za-z0-9_])talk_\d+(?![A-Za-z0-9_])/;
export const X_WORDS = /(?<![A-Za-z])X\s*(?:게시글|게시물|에서)|트윗|트위터/;

/**
 * DD 1051 2: what a talk line may not hold (its length, a person's name and FA4's words are validateDeck's): it ends as
 * said speech; no figure id (no value of ours in their mouth); no number but inside a name that begins with a letter
 * (HBM3E, S&P500), no percent and no currency; no handle and no link; in Korean (four Latin words in a row is the post
 * copied)
 */
export function talkLineFaults(line: string): string[] {
  const out: string[] = [];
  const t = line.trim();
  if (!TALK_END.test(t)) out.push("전한 말로 끝내요(…다고 썼어요, …라고 밝혔어요, …다고 전했어요)");
  if (/[{}]/.test(t)) out.push("{id}는 쓰지 않아요. 게시글이 한 말만 옮겨요");
  const bare = (t.match(/[A-Za-z0-9０-９&+.\-]+/g) ?? []).find((x) => /[0-9０-９]/.test(x) && !/^[A-Za-z]/.test(x));
  if (bare) out.push(`숫자는 쓰지 않아요("${bare}"). 이름 속 숫자(HBM3E, S&P500)만 돼요`);
  if (/[%％‰]|퍼센트|포인트/.test(t)) out.push("퍼센트와 포인트는 쓰지 않아요");
  if (/[$€£¥₩￦]/.test(t)) out.push("통화 기호는 쓰지 않아요");
  if (/@/.test(t)) out.push("@와 계정 이름은 쓰지 않아요");
  if (/https?:|www\.|\.com(?![A-Za-z])|t\.co\//i.test(t)) out.push("링크는 쓰지 않아요");
  if (/[A-Za-z][A-Za-z'’-]*(?:\s+[A-Za-z][A-Za-z'’-]*){3,}/.test(t)) out.push("원문을 옮기지 말고 한국어로 써요");
  return out;
}

/** a capture as the kept page may carry it: the picture itself, never a link (lead 1651 1) */
export const CAPTURE_SRC = /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+=*$/;

const count = (n: unknown, lo: number, hi: number) => Array.isArray(n) && n.length >= lo && n.length <= hi;

/** the captures a slide can draw (an asset the store no longer has is left out, and said) */
export function presentCaptures(s: Slide, data: DeckData): { assetId: string; caption: string }[] {
  return s.kind === "issue+capture" ? (s.captures ?? []).filter((c) => data.captures[c.assetId]) : [];
}

/**
 * team-lead 1646 2 (real-5's 14, DD 1643): the deck rules a dropped slide can break, one key each — numbers3 or
 * stat-cards in the first three, each run of three of a kind (appendix aside), eight kinds, a quarter a kind, appendix and
 * sources together, a slide in every section, the sections' first runs in the order of sections (DD 1736: a dropped
 * slide that was its section's first run moves the section behind a later one), no talk slide in the first three. A slide
 * is said to drop only when the deck without it has no key the deck with it has not
 */
export function deckShapeKeys(slides: readonly (Slide | null | undefined)[], sections: readonly unknown[]): Set<string> {
  const keys = new Set<string>();
  const N = slides.length;
  const first3 = slides.slice(0, 3).map((s) => s?.kind);
  if (!first3.includes("numbers3") && !first3.includes("stat-cards")) keys.add("first3");
  if (first3.includes("talk")) keys.add("talk");
  const runs = new Map<string, number>();
  for (let i = 0; i < N; ) {
    const k = slides[i]?.kind;
    let j = i;
    while (j + 1 < N && slides[j + 1]?.kind === k) j++;
    if (typeof k === "string" && k !== "appendix" && j - i + 1 >= 3) {
      runs.set(k, (runs.get(k) ?? 0) + 1);
      keys.add(`run ${k} ${runs.get(k)}`);
    }
    i = j + 1;
  }
  const byKind = new Map<string, number>();
  for (const s of slides) if (s?.kind) byKind.set(s.kind, (byKind.get(s.kind) ?? 0) + 1);
  if (byKind.size < 8) keys.add("kinds");
  for (const [k, c] of byKind) if (c / N > 0.25) keys.add(`quarter ${k}`);
  if (((byKind.get("appendix") ?? 0) + (byKind.get("sources") ?? 0)) / N > 0.25) keys.add("back");
  for (const x of sections) if (!slides.some((s) => s && s.kind !== "hero" && s.kind !== "disclaimer" && (s as { section?: unknown }).section === x)) keys.add(`section ${String(x)}`);
  const order: string[] = [];
  for (const s of slides) {
    const x = (s as { section?: unknown } | null | undefined)?.section;
    if (!s || s.kind === "hero" || s.kind === "disclaimer" || !sections.includes(x) || order.includes(String(x))) continue;
    order.push(String(x));
  }
  if (order.some((x, k) => k > 0 && sections.indexOf(x) < sections.indexOf(order[k - 1]!))) keys.add("order");
  return keys;
}

/**
 * `board`: the edition the head draws at its right (deck-4a: DECK4A_DRAWN), whose room the tab row leaves (MF 1938 3)
 */
export function validateDeck(spec: DeckSpec, data: DeckData, o: { personNames?: readonly string[]; board?: string; kinds?: readonly string[] } = {}): DeckFail[] {
  const fails: DeckFail[] = [];
  const fail = (rule: string, what: string, n?: number, kind?: string) => fails.push({ ...(n ? { n } : {}), ...(kind ? { kind } : {}), rule, what });
  if (!spec || !Array.isArray(spec.slides) || !Array.isArray(spec.sections) || !Array.isArray(spec.summary)) {
    fail("schema", "sections, summary, slides가 모두 배열이어야 해요");
    return fails;
  }
  const words = data.words ?? {};
  // team-lead 1339 A: the person's name is in no text (real-2's disclaimer had it past the note); spaces are left out on
  // both sides, so 하늘님, 하늘 님 and a padded name are all found; a fail never repeats the name
  const squeeze = (x: string) => x.replace(/\s+/g, "").toLowerCase();
  // team-lead 1418: where the name lies inside one of the menu's own words in a text (a figure's name, a stage word),
  // that place is not the person's name (no deck could leave it out); every other place is looked at
  const vocab = [...new Set([...Object.values(data.figures).map((f) => f.name ?? ""), ...Object.values(words)].map(squeeze).filter(Boolean))];
  const people = (o.personNames ?? []).map(squeeze).filter((x) => chars(x) >= 2);
  const placesOf = (t: string, w: string): number[] => {
    const out: number[] = [];
    for (let i = t.indexOf(w); i >= 0; i = t.indexOf(w, i + 1)) out.push(i);
    return out;
  };
  const named = (text: string): boolean => {
    if (!people.length) return false;
    const t = squeeze(text);
    const menu = vocab.flatMap((w) => placesOf(t, w).map((i) => [i, i + w.length] as const));
    return people.some((p) => placesOf(t, p).some((i) => !menu.some(([a, b]) => a <= i && i + p.length <= b)));
  };
  // DD 1345 F5: the server writes the sources; a cell that only names one says it twice
  const sourceNames = new Set(Object.entries(data.sources ?? {}).flatMap(([k, v]) => [k, v.name, v.name.replace(/\s*\(.*\)$/, "")]).map(squeeze).filter(Boolean));
  const refsOf = (text: string) => [...String(text ?? "").matchAll(REF_RE)].map((m) => m[1]!);
  /** deck-3c: the one line a condition names (a threshold, or a figure with of), when it names exactly one */
  const lineOf = (text: string) => {
    const ids = [...new Set(refsOf(text).filter((id) => data.figures[id]?.role === "threshold" || data.figures[id]?.of))];
    return ids.length === 1 ? ids[0]! : null;
  };
  // team-lead 1339 B: a word in braces begins with its own head (탈출 3단계 방어 준비); after that head it says it twice
  const doubled = (text: string): string[] =>
    [...text.matchAll(REF_RE)].flatMap((m) => {
      const head = (words[m[1]!] ?? "").trim().split(/\s+/)[0];
      if (!head) return [];
      const before = text.slice(0, m.index).replace(/\s+$/, "");
      // DD 1455: 탈출 단계는 {escape_label} too
      return new RegExp(`(^|[^가-힣])${head.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(\\s*단계)?(은|는|이|가|도|의|:)?$`).test(before) ? [`{${m[1]}} 앞의 "${head}": 같은 낱말이 두 번이에요(빼요)`] : [];
    });

  // sections (tabs) and the summary lines
  if (!count(spec.sections, 4, 8)) fail("schema", `sections는 4–8개예요(지금 ${spec.sections.length}개)`);
  if (new Set(spec.sections).size !== spec.sections.length) fail("schema", "sections 이름이 겹쳐요");
  spec.sections.forEach((name, i) => {
    if (typeof name !== "string" || !name.trim()) fail("schema", `sections[${i}]가 비었어요`);
    else {
      if (chars(name) > 8) fail("limit", `sections[${i}] "${name}"${topic(name)} 8자까지예요${cut(chars(name), 8)}`);
      for (const f of lintModelText(name)) fail(f.rule, `sections[${i}]: ${f.what}`);
      if (named(name)) fail("B2-person", `sections[${i}]: 사람 이름은 쓰지 않아요`);
    }
  });
  const tabsW = spec.sections.reduce((w, x) => w + textW(String(x ?? ""), 19), 0) + 28 * Math.max(0, spec.sections.length - 1);
  const tabsRoom = o.board ? Math.floor(TABS_W - textW(o.board, BOARD_PX) - BOARD_GAP) : TABS_W;
  if (tabsW > tabsRoom) fail("limit", o.board ? `탭 줄이 ${tabsRoom}px보다 넓어요(오른쪽에 판 이름이 있어요. 섹션 이름을 줄여요)` : "탭 줄이 1152px보다 넓어요(섹션 이름을 줄여요)");
  if (!count(spec.summary, 3, 5)) fail("schema", `summary는 3–5줄이에요(지금 ${spec.summary.length}줄)`);
  spec.summary.forEach((line, i) => {
    const f = fill(String(line ?? ""), data.figures, words);
    if (f.missing.length) fail("schema", `summary[${i}]: 없는 데이터 id ${f.missing.map((m) => `{${m}}`).join(", ")}`);
    if (chars(f.plain) > 60) fail("limit", `summary[${i}]는 60자까지예요${cutAs(String(line ?? ""), f.plain, 60)}`);
    for (const x of lintModelText(String(line ?? ""))) fail(x.rule, `summary[${i}]: ${x.what}`);
    const v = voiceEnd(String(line ?? ""));
    if (v) fail("B2-voice", `summary[${i}]: 해요체로 써요("${v}")`);
    if (named(String(line ?? ""))) fail("B2-person", `summary[${i}]: 사람 이름은 쓰지 않아요`);
    for (const x of doubled(String(line ?? ""))) fail("B2-word", `summary[${i}]: ${x}`);
    // deck-3c-4a (team-lead 1928, 0832 4): where it says a reading is now
    for (const x of stateFaults(`summary[${i}]`, String(line ?? ""), data.figures)) fail("B2-relation", x);
  });

  const slides = spec.slides;
  const N = slides.length;
  // team-lead 1609: which way (real-4 sent 23 twice); 1928: and how many, as FA4-7 says (real-7 added one to 22, then sent 23 again)
  // deck-3c-4b (DD 0905 5-4): what to add with, counted — the kinds of new content with room at 24 under FA4-7, and the
  // menu's readings no slide or line uses yet (3 or more) for a numbers3 or a table with room; never appendix or sources
  const addWith = (): string => {
    const cap = Math.floor(DECK_MIN / 4);
    const room = (k: string) => cap - slides.filter((s) => s?.kind === k).length;
    const fresh = (["risks", "scenarios", "if-then"] as const).filter((k) => room(k) > 0).map((k) => `${k} ${room(k)}`);
    const used = new Set<string>([...JSON.stringify(spec).matchAll(REF_RE)].map((m) => m[1]!));
    for (const s of slides) if (s) for (const r of slideRefs(s)) used.add(r.id);
    const drawn = new Set(slides.flatMap((s) => DRAWN_IDS[String(s?.kind)] ?? []));
    const unused = Object.entries(data.figures).filter(([id, f]) => !f.role && !f.of && typeof f.value === "number" && !used.has(id) && !drawn.has(id)).length;
    const holds = (["numbers3", "table"] as const).filter((k) => room(k) > 0);
    return [
      fresh.length ? ` 새 내용으로 더할 수 있는 장: ${fresh.join(", ")}.` : "",
      unused >= 3 && holds.length ? ` 아직 쓰지 않은 지표 ${unused}개는 ${holds.join("나 ")}로 더해도 돼요.` : "",
      " 부록과 출처로 채우지 않아요.",
    ].join("");
  };
  if (N < DECK_MIN || N > DECK_MAX) fail("B2-pages", `장 수는 ${DECK_MIN}–${DECK_MAX}장이에요(지금 ${N}장). ${N < DECK_MIN ? `${DECK_MIN - N}장 이상 더해요.${addWith()}` : `${N - DECK_MAX}장 이상 빼요`}`);
  let captures = 0;

  /**
   * deck-3c-3b (DD 2208; DD 1455): what a table's or an appendix's rows may hold. A line is a threshold or a figure with
   * of (a 200-day line, a stop); a reading is any other figure. Spaces never count in a name
   */
  const isLine = (id: string) => data.figures[id]?.role === "threshold" || !!data.figures[id]?.of;
  const nameOf = (id: string) => squeeze(data.figures[id]?.name ?? "");
  const tableRows = (s: TableSlide, at: (rule: string, what: string) => void, idx: number) => {
    const cols = s.columns ?? [];
    const c0 = cols[0]?.key;
    const cell = (r: Record<string, string> | undefined, key: string) => refsOf(String(r?.[key] ?? ""));
    // team-lead 1949 1 (real-3: 22 and 23, every row a drawn slide's count, sent back row by row twice and left as they
    // were: taking each row out empties the table): one fail for the slide, to drop it while the deck stays at DECK_MIN or
    // more, else to make it another slide of values no picture shows
    const whole = allSaid[idx];
    if (whole) at("B2-said", saidWhole(idx, "rows", "행이"));
    (s.rows ?? []).forEach((r, k) => {
      // K5 (Say it once): a cell naming what a drawn slide of the deck draws says it twice
      for (const c of cols) for (const id of cell(r, c.key)) {
        const by = drawnAt.get(id);
        if (by && !whole) at("B2-said", `rows[${k}].${c.key}: {${id}}는 ${by}장 그림에 이미 있어요. 이 행을 빼거나, 그림에 없는 값을 써요`);
      }
      const figs = [...new Set(cols.slice(1).flatMap((c) => cell(r, c.key)).filter((id) => data.figures[id]))];
      const vals = figs.filter((id) => !isLine(id));
      const lines = figs.filter(isLine);
      const ofOf = (id: string) => data.figures[id]?.of;
      // the name cell (One Voice): the row's figure as the menu names it, in part; for a line, its reading's name will
      // do (근원 CPI 전월 대비 | {core_cpi_th}); a group's name (변동성 for VIX) is no figure's
      const name = c0 ? String(r?.[c0] ?? "") : "";
      const namedIds = [...vals, ...lines.map(ofOf).filter((id): id is string => !!id && !!data.figures[id]), ...lines].filter((id) => nameOf(id));
      // a person's name in the cell is B2-person's, and no fail repeats it
      if (name.trim() && !refsOf(name).length && !named(name) && namedIds.length && !namedIds.some((id) => nameOf(id).includes(squeeze(name))))
        at("B2-name", `rows[${k}].${c0}: "${name.trim()}"${josa(name, "는")} 이 행 값의 이름이 아니에요. 이름을 그대로 써요(${data.figures[namedIds[0]!]!.name})`);
      // the row's pair: a line beside a reading is that reading's line, or the line it is measured from (its name begins
      // the reading's: TQQQ 손절 | TQQQ 손절까지); a row of lines only has one figure's lines, or one kind of line of
      // several (DD 0041 2: each line's own words the same, 200일선 | {spx_ma200} | {kospi_ma200})
      const whose = (id: string) => (ofOf(id) ? `{${id}}는 {${ofOf(id)}}의 선` : `{${id}}는 짝 지표가 없는 선`);
      if (vals.length) {
        // team-lead 1031 3 (real-4's 12 and 21, real-3's 24: {yen_1m} and {unrate} have no line in the menu, so "the same
        // reading's line" could not be written, and an emptied cell is schema's): the reading's own lines named, or none
        // and the row to drop (a one-row table: a row of a reading that has one)
        const own = Object.keys(data.figures).filter((id) => vals.includes(data.figures[id]?.of ?? ""));
        const ids = vals.map((v) => `{${v}}`).join(", ");
        for (const l of lines)
          if (!vals.includes(ofOf(l) ?? "") && !(nameOf(l) && vals.some((v) => nameOf(v).startsWith(nameOf(l)))))
            at("B2-pair", own.length
              ? `rows[${k}]: ${whose(l)}인데 이 행 값은 ${ids}예요. 같은 지표의 선(${own.map((x) => `{${x}}`).join(", ")})을 써요`
              : `rows[${k}]: ${ids}에는 메뉴에 선이 없어요(${whose(l)}이에요). ${(s.rows ?? []).length > 1 ? "이 행을 빼요" : "이 행을 선이 있는 지표의 행으로 바꿔요"}`);
      } else if (lines.length > 1) {
        const key = (id: string) => ofOf(id) ?? `#${id}`;
        // DD 0905 2: one line's words may end the other's at a word's boundary (6개월 최저 대비 악화 신호 기준 and
        // 악화 신호 기준 are both 악화 lines; 200일선 does not end in a word 50일선)
        const tails = lines.map((l) => lineTail(l, data.figures));
        const kin = (a: string, b: string) => a === b || a.endsWith(` ${b}`) || b.endsWith(` ${a}`);
        const oneKind = tails.every((a) => a && tails.every((b) => kin(a, b)));
        const other = oneKind ? undefined : lines.find((l) => key(l) !== key(lines[0]!));
        if (other) at("B2-pair", `rows[${k}]: ${whose(lines[0]!)}인데 ${whose(other)}이에요. 한 행에는 한 지표의 선이나, 이름 끝이 같은 선(200일선끼리)만 써요`);
      }
    });
    // a cell of a reading and a line mixed (DD 1455, 2208; agent-runtime 2300: the cell, not the column), the name
    // column's too (DD 0041 3)
    (s.rows ?? []).forEach((r, k) => {
      for (const c of cols) {
        const ids = cell(r, c.key).filter((id) => data.figures[id]);
        const v = ids.find((id) => !isLine(id));
        const l = ids.find(isLine);
        if (v && l) at("B2-mixed", `rows[${k}].${c.key}: 한 칸에 값({${v}})과 선({${l}})이 함께 있어요. 값과 선은 다른 칸에 써요`);
      }
    });
    // deck-3c-4a column rule (DD 2320-b, 2336, 0041, 0905 3): a column holds rule thresholds or measured readings, never
    // both; a figure's line (of, no role: a moving average, a stop, the policy rate's upper bound) may sit in any column. A
    // mixed cell is B2-mixed's alone; the fewer go back, and in a tie the readings (DD 2320-b: a reading in a 기준 column)
    for (const c of cols.slice(1)) {
      const th: [number, string][] = [];
      const rd: [number, string][] = [];
      (s.rows ?? []).forEach((r, k) => {
        const ids = cell(r, c.key).filter((id) => data.figures[id]);
        const v = ids.filter((id) => !isLine(id));
        if (v.length && ids.some(isLine)) return;
        for (const id of ids) if (data.figures[id]!.role === "threshold") th.push([k, id]);
        for (const id of v) rd.push([k, id]);
      });
      if (!th.length || !rd.length) continue;
      if (rd.length <= th.length) for (const [k, id] of rd) at("B2-column", `rows[${k}].${c.key}: {${id}}는 잰 값인데, 이 열의 다른 칸은 기준이에요. 한 열에는 한 갈래만 써요`);
      else for (const [k, id] of th) at("B2-column", `rows[${k}].${c.key}: {${id}}는 기준인데, 이 열의 다른 칸은 잰 값이에요. 한 열에는 한 갈래만 써요`);
    }
  };

  // DD 1345 F1 (b, c): the first slide that draws each id, and the numbers3 figures used so far
  const drawnAt = new Map<string, number>();
  slides.forEach((s, i) => {
    for (const id of DRAWN_IDS[String(s?.kind)] ?? []) if (!drawnAt.has(id)) drawnAt.set(id, i + 1);
  });
  // a table or an appendix every row of which names only what drawn slides show (real-3's 22: {worse_met}, {severe_met},
  // {recover_met}), and stat-cards or numbers3 every card or item of which is one (team-lead 1031 2, real-4's 3: the met
  // counts, then the core counts, then the met counts again): the slides drawing it; the first ones, as many as the deck
  // has above DECK_MIN and each only when the deck without it (and the ones before it) keeps the deck's rules (team-lead
  // 1646 2), are to be dropped
  const allSaid = slides.map((s): number[] | null => {
    if (s && (s.kind === "stat-cards" || s.kind === "numbers3")) {
      const list = (s.kind === "stat-cards" ? s.cards : s.items) as readonly ({ ref?: unknown } | null)[] | undefined;
      if (!Array.isArray(list) || !list.length) return null;
      const by = list.map((c) => drawnAt.get(String(c?.ref)));
      return by.every((x) => x !== undefined) ? [...new Set(by as number[])].sort((a, b) => a - b) : null;
    }
    if (!s || (s.kind !== "table" && s.kind !== "appendix")) return null;
    const t = s as TableSlide;
    if (!Array.isArray(t.rows) || !t.rows.length) return null;
    const by = new Set<number>();
    for (const r of t.rows) {
      const ids = (t.columns ?? []).flatMap((c) => refsOf(String(r?.[c.key] ?? "")));
      if (!ids.length || ids.some((id) => !drawnAt.has(id))) return null;
      for (const id of ids) by.add(drawnAt.get(id)!);
    }
    return [...by].sort((a, b) => a - b);
  });
  const dropIdx = new Set<number>();
  const kept = deckShapeKeys(slides, spec.sections);
  for (const [i, b] of allSaid.entries()) {
    if (!b) continue;
    const rest = slides.filter((_, j) => j !== i && !dropIdx.has(j));
    if (rest.length < DECK_MIN) break;
    if ([...deckShapeKeys(rest, spec.sections)].every((k) => kept.has(k))) dropIdx.add(i);
  }
  /** the one fail of a slide allSaid names: `rows: 모든 행이 …`, `cards: 모든 카드가 …`, `items: 모든 항목이 …` */
  const saidWhole = (idx: number, field: string, all: string): string =>
    `${field}: 모든 ${all} ${allSaid[idx]!.join("·")}장 그림에 이미 있는 값이에요. ${dropIdx.has(idx) ? `이 장을 빼요(빼도 ${DECK_MIN}장 이상이에요)` : "이 장을 그림에 없는 값을 쓰는 장으로 바꿔요"}`;
  // deck-4a (DD 1814 B1): a big number once — numbers3 and stat-cards together
  const n3Used = new Map<string, { n: number; kind: string }>();
  // deck-3c-3b K1 (DD 2208): a note said twice says nothing new on its second slide; the first slide that wrote each
  const noteAt = new Map<string, { n: number; symbol?: string }>();
  slides.forEach((s, i) => {
    const n = i + 1;
    const kind = s?.kind;
    if (!s || !(DECK_KINDS as readonly string[]).includes(kind)) {
      fail("schema", `모르는 kind "${String(kind)}"`, n);
      return;
    }
    const at = (rule: string, what: string) => fail(rule, what, n, kind);
    const bigOnce = (field: string, ref: unknown) => {
      const used = n3Used.get(String(ref));
      if (used) at("B2-once", `${field} {${String(ref)}}는 ${used.n}장 ${used.kind}에서 이미 썼어요`);
      else if (typeof ref === "string") n3Used.set(ref, { n, kind });
    };
    const tabbed = kind !== "hero" && kind !== "disclaimer";
    if (tabbed && !spec.sections.includes(s.section ?? "")) at("schema", `section "${s.section ?? ""}"이 sections에 없어요`);
    if (!tabbed && s.section) at("schema", `${kind} 장에는 section이 없어요(탭 없음)`);

    // the texts: limits, references, and what the model may not write
    let long = 0;
    for (const t of modelTexts(s)) {
      if (t.text !== undefined && t.text !== null && typeof t.text !== "string") {
        at("schema", `${t.field}는 글로 써요`);
        continue;
      }
      if (typeof t.text !== "string" || !t.text.trim()) {
        at("schema", `${t.field}가 비었어요`);
        continue;
      }
      const f = fill(t.text, data.figures, words);
      if (f.missing.length) at("schema", `${t.field}: 없는 데이터 id ${f.missing.map((m) => `{${m}}`).join(", ")}`);
      const len = chars(f.plain);
      if (len > t.max) at("limit", `${t.field}는 ${t.max}자까지예요${cutAs(t.text, f.plain, t.max)}`);
      // snap-x-search (DD 1051 2): a talk line has its own length and its own rule for digits (talkLineFaults)
      const talkLine = kind === "talk" && /^rows\[\d+\]\.line$/.test(t.field);
      if (len > 40 && isSentence(f.plain) && !talkLine) long++;
      for (const x of lintModelText(t.text)) if (!(talkLine && x.rule === "FA4-9")) at(x.rule, `${t.field}: ${x.what}`);
      const voice = voiceEnd(t.text);
      if (voice) at("B2-voice", `${t.field}: 해요체로 써요("${voice}")`);
      if (named(t.text)) at("B2-person", `${t.field}: 사람 이름은 쓰지 않아요`);
      for (const x of doubled(t.text)) at("B2-word", `${t.field}: ${x}`);
      for (const id of refsOf(t.text)) if ((DRAWN_IDS[kind] ?? []).includes(id)) at("B2-said", `${t.field}: {${id}}는 그림이 이미 보여요(빼요)`);
      if (t.field === "note" || /^notes\[\d+\]$/.test(t.field) || /^panels\[\d+\]\.note$/.test(t.field)) {
        const same = t.text.replace(/\s+/g, " ").trim();
        const first = noteAt.get(same);
        // deck-3c-4b (DD 0905 5-3): two symbols' level-charts — name both, and what only this symbol's may say
        const sym = kind === "level-chart" ? String((s as { symbol?: unknown }).symbol ?? "").trim() : "";
        if (first && sym && first.symbol)
          at("B2-same", `${t.field}: ${first.n}장(${first.symbol}) note와 글자째 같아요. 이 장은 ${sym}${copula(sym)}. ${sym}에서만 볼 것을 써요(손절까지 거리).`);
        else if (first) at("B2-same", `${t.field}: ${first.n}장 note와 글자째 같아요. 이 장에서만 볼 것을 써요`);
        else noteAt.set(same, { n, ...(sym ? { symbol: sym } : {}) });
      }
    }
    if (long >= 3) at("FA4-1", `40자가 넘는 문장이 ${long}개예요(2개까지)`);
    // deck-4a (DD 1734 3, DD 1955 1): the band only where it may close the slide; em the text's end, no number in blue
    const tk = (s as { takeaway?: unknown }).takeaway;
    if (tk !== undefined) {
      if (!TAKEAWAY_KINDS.includes(kind)) at("schema", `takeaway는 ${TAKEAWAY_KINDS.join(", ")} 장에만 둬요`);
      else if (!tk || typeof tk !== "object" || Array.isArray(tk)) at("schema", "takeaway는 {text, em?}이에요");
      else {
        const { text, em } = tk as { text?: unknown; em?: unknown };
        if (em !== undefined) {
          if (typeof em !== "string" || !em.trim()) at("schema", "takeaway.em은 글로 써요(없으면 빼요)");
          else {
            if (chars(em) > TAKEAWAY_EM) at("limit", `takeaway.em은 ${TAKEAWAY_EM}자까지예요${cut(chars(em), TAKEAWAY_EM)}`);
            // team-lead 1031 1 (real-4: "200일선 위예요", sent back four times as it was): the text's last words with no digit
            // and no id, as many as fit TAKEAWAY_EM; none: em goes
            if (/[0-9０-９{}]/.test(em)) {
              const what = /[0-9０-９]/.test(em) ? (/[{}]/.test(em) ? "숫자와 {id}" : "숫자") : "{id}";
              const ws = typeof text === "string" ? text.trim().split(/\s+/) : [];
              let end = "";
              for (let i = ws.length - 1; i >= 0 && !/[0-9０-９{}]/.test(ws[i]!) && chars(end ? `${ws[i]} ${end}` : ws[i]!) <= TAKEAWAY_EM; i--) end = end ? `${ws[i]} ${end}` : ws[i]!;
              at("B2-takeaway", `takeaway.em "${em.trim()}"에 ${what}가 있어요. ${end ? `em을 ${what} 없는 끝 조각 "${end}"${ro(end)} 바꾸거나 빼요` : `text의 끝에 ${what} 없는 조각이 없어요. em을 빼요`}`);
            }
            // team-lead 1949 2 (real-3: 기준선 아래에서, the middle of its text, sent back twice): the fail shows the text's end
            if (typeof text === "string" && !text.trimEnd().endsWith(em.trim())) {
              const tail = text.trim().split(/\s+/).at(-1) ?? "";
              at("B2-takeaway", `takeaway.em "${em.trim()}"${topic(em.trim())} text의 끝이 아니에요. "…${tail}"${ro(tail)} 끝나는 조각으로 써요`);
            }
          }
        }
        // DD 1734 3: where it says a reading is now, as a summary line
        if (typeof text === "string") for (const w of stateFaults("takeaway.text", text, data.figures)) at("B2-relation", w);
      }
    }
    for (const r of slideRefs(s)) if (!data.figures[r.id]) at("schema", `${r.field}: 없는 데이터 id {${r.id}}`);

    // each kind's own shape, and the data it needs
    switch (s.kind) {
      case "hero":
        if (s.highlight && !(String(s.headline ?? "").includes(s.highlight) || String(s.lead ?? "").includes(s.highlight))) at("schema", "highlight는 헤드라인이나 리드의 일부여야 해요");
        if (s.mark && !s.highlight) at("schema", "mark는 highlight를 둘러요(highlight가 없어요)");
        break;
      case "numbers3":
        if (!count(s.items, 3, 3)) at("schema", "items는 꼭 3개예요");
        if (allSaid[n - 1]) at("B2-said", saidWhole(n - 1, "items", "항목이"));
        // team-lead 1339 (가), DD 1309-b 3: a named figure's label is its name — empty, the server writes it; written, the
        // name to the letter; a name over N3_NAME_MAX is no numbers3 figure. A figure without a name: a label ≤10
        (s.items ?? []).forEach((it, k) => {
          const f = data.figures[it?.ref];
          const label = typeof it?.label === "string" ? it.label : "";
          if (label.trim() && named(label)) at("B2-person", `items[${k}].label: 사람 이름은 쓰지 않아요`);
          const by = drawnAt.get(String(it?.ref));
          if (by && !allSaid[n - 1]) at("B2-said", `items[${k}].ref {${it.ref}}는 ${by}장 그림이 이미 보여요. 그림에 없는 값으로 바꿔요`);
          bigOnce(`items[${k}].ref`, it?.ref);
          if (f?.name) {
            if (label.trim() && label !== f.name) at("B2-label", `items[${k}].label은 비우거나 메뉴 이름 그대로 써요`);
            if (chars(f.name) > N3_NAME_MAX) at("B2-label", `items[${k}].ref {${it.ref}}는 이름이 ${N3_NAME_MAX}자를 넘어 numbers3에 못 써요(표에 써요)`);
            return;
          }
          if (!label.trim()) return at("schema", `items[${k}].label가 비었어요`);
          const t = fill(label, data.figures, words);
          if (t.missing.length) at("schema", `items[${k}].label: 없는 데이터 id ${t.missing.map((m) => `{${m}}`).join(", ")}`);
          if (chars(t.plain) > 10) at("limit", `items[${k}].label는 10자까지예요${cutAs(label, t.plain, 10)}`);
          for (const x of lintModelText(label)) at(x.rule, `items[${k}].label: ${x.what}`);
        });
        break;
      case "signal-board":
        if (!data.stages) at("schema", "단계 데이터가 없어요");
        break;
      case "gauges":
        if (!data.stages) at("schema", "단계 데이터가 없어요");
        if (!["escape", "severe", "recovery"].includes(s.focus)) at("schema", "focus는 escape, severe, recovery 중 하나예요");
        else if (data.stages) {
          for (const f of noteNames(String(s.note ?? ""), s.focus, data.stages)) at("B2-note", f);
          // DD 1944, team-lead 1735 1-4 (real-2's 게이지 headline: A1부터 A8까지의 조건): the headline names no condition id
          // at all, a drawn one either (the rows are the slide's); the headline is B2-note's alone, so B2-rows skips it
          const headIds = rowTokens(String(s.headline ?? ""));
          if (headIds.length) at("B2-note", `headline에는 조건 id를 쓰지 않아요(${headIds.map((t) => t.text).join(", ")}). 빼요`);
          // DD 1455, team-lead 1456: the rows a gauges slide names are rows it draws (real-3: 악화 신호 D1~D5 over A1–A8)
          const rows = (data.stages.conditions[s.focus] ?? []).map((c) => c.id);
          const span = rows.length ? `${rows[0]}–${rows.at(-1)}` : "없음";
          for (const [field, text] of [["kicker", s.kicker], ["note", s.note]] as const)
            for (const t of rowTokens(String(text ?? ""))) if (t.ids.some((id) => !rows.includes(id))) at("B2-rows", `${field}: 이 장에 없는 줄 ${t.text}(이 장은 ${span})`);
        }
        break;
      case "issue+capture": {
        if (!count(s.captures, 1, 2)) at("schema", "captures는 1–2장이에요");
        if (!count(s.points, 2, 3)) at("schema", "points는 2–3개예요");
        (s.points ?? []).forEach((p, k) => {
          if (!GRADES.includes(p.grade)) at("schema", `points[${k}].grade는 A, B+, B, C 중 하나예요`);
        });
        const here = presentCaptures(s, data);
        if ((s.captures ?? []).length && !here.length) at("FA4-11", "보여 줄 캡처가 없어요(캡처 저장소에 없는 asset)");
        // lead 1651 1: the kept page loads nothing from outside, so a capture is a data: picture
        for (const cp of here) if (!CAPTURE_SRC.test(data.captures[cp.assetId]!.src)) at("FA4-11", `캡처 ${cp.assetId}는 data: 그림이 아니에요`);
        captures += here.length;
        break;
      }
      case "table":
      case "appendix": {
        const max = s.kind === "table" ? TABLE_ROWS : APPENDIX_ROWS;
        if (!count(s.columns, 2, s.kind === "table" ? 6 : 5)) at("schema", `columns는 2–${s.kind === "table" ? 6 : 5}개예요`);
        if (!count(s.rows, 1, max)) at(s.kind === "table" ? "FA7" : "schema", `rows는 ${max}행까지예요(지금 ${(s.rows ?? []).length}행)${s.kind === "table" ? ", 넘으면 appendix로 보내요" : ""}`);
        const keys = new Set((s.columns ?? []).map((c) => c.key));
        (s.rows ?? []).forEach((r, k) => {
          for (const key of keys) if (!(key in (r ?? {}))) at("schema", `rows[${k}]에 ${key} 칸이 없어요`);
        });
        for (const key of keys) if ((s.rows ?? []).some((r) => sourceNames.has(squeeze(String(r?.[key] ?? ""))))) at("B2-source", `${key} 칸: 출처는 서버가 적어요`);
        if (s.highlightRow != null && !(Number.isInteger(s.highlightRow) && s.highlightRow >= 0 && s.highlightRow < (s.rows ?? []).length)) at("schema", "highlightRow가 행 밖이에요");
        tableRows(s, at, n - 1);
        break;
      }
      case "grid11":
        if (!data.core11 || data.core11.items.length !== 11) at("schema", "11지표 데이터가 없어요");
        break;
      case "roe-pbr":
        if (!data.valuation?.[s.company]) at("schema", `역산 데이터에 ${s.company}가 없어요`);
        if (!count(s.notes, 2, 2)) at("schema", "notes는 2줄이에요");
        break;
      case "flows":
        if (!data.flows?.[s.symbol]) at("schema", `수급 데이터에 ${s.symbol}가 없어요`);
        if (!count(s.notes, 0, 2)) at("schema", "notes는 2줄까지예요");
        break;
      case "level-chart": {
        const c = data.charts?.[s.symbol];
        if (!c) at("schema", `차트 데이터에 ${s.symbol}가 없어요`);
        else {
          const have = new Set(c.input.levels.filter((l) => Number.isFinite(l.price)).map((l) => l.kind));
          const lack = LEVELS_NEEDED_3B.filter((k) => !have.has(k));
          if (lack.length) at("B2-levels", `레벨 차트에 ${lack.join(", ")}이 없어요`);
        }
        break;
      }
      case "scenarios":
        if (!count(s.cols, 3, 3)) at("schema", "cols는 꼭 3개예요");
        (s.cols ?? []).forEach((c, k) => {
          if (!count(c.triggers, 1, 3)) at("schema", `cols[${k}].triggers는 1–3개예요`);
          // DD 1345 F2: a scenario is a condition, not today's reading: a line only, never a reading or a stage; team-lead
          // 1717: a line as if-then's (a threshold, or a figure with of: a 200-day line, a stop — real-6 called a stop a value)
          (c.triggers ?? []).forEach((t, j) => {
            for (const id of refsOf(t)) {
              if (data.figures[id]?.role === "threshold" || data.figures[id]?.of || !(data.figures[id] || id in words)) continue;
              const where = `cols[${k}].triggers[${j}] {${id}}`;
              if (!data.figures[id]) { at("B2-trigger", `${where}: 기준선만 불러요`); continue; }
              // team-lead 1609: the lines it may be held to (real-4 sent the same eight readings twice)
              const lines = Object.entries(data.figures).filter(([, f]) => f.of === id).map(([l]) => `{${l}}`);
              at("B2-trigger", lines.length ? `${where}는 값이라 못 불러요. 이름은 글로 쓰고, 선은 ${lines.join("·")}만 불러요` : `${where}는 값이라 못 불러요`);
            }
            const one = lineOf(String(t ?? ""));
            if (one) for (const w of relationFaults(`cols[${k}].triggers[${j}]`, String(t), data.figures[one]!.of ?? "", one, data.figures, false)) at("B2-relation", w);
          });
        });
        break;
      case "timeline":
        if (!data.events?.list.length) at("schema", "이벤트 데이터가 없어요");
        else if (data.events.list.length > TIMELINE_EVENTS) at("schema", `이벤트가 ${data.events.list.length}개예요(${TIMELINE_EVENTS}개까지, 나머지는 appendix로 보내요)`);
        for (const e of data.events?.list ?? []) if (e.amplitudeRef && !data.figures[e.amplitudeRef]) at("schema", `이벤트 "${e.title}"의 진폭 ${e.amplitudeRef}가 figures에 없어요`);
        break;
      case "risks":
        if (!count(s.items, 3, 5)) at("B2-risks", "risks는 3–5개예요(반증 조건 3개 이상)");
        // DD 1309-b 4: a count or a reading is no line to cross; only a rule's number is (an unknown id is said above)
        // team-lead 1443 b, 1456: always the ref's own line — a threshold or a 200-day line whose of is the ref (a KOSPI
        // risk is not held to an S&P500 line); a figure no line is of is no risk item
        (s.items ?? []).forEach((it, k) => {
          const th = data.figures[it?.thresholdRef];
          let rel = 0;
          if (th && data.figures[it?.ref]) {
            if (th.role !== "threshold" && !th.of) at("B2-threshold", `items[${k}].thresholdRef {${it.thresholdRef}}는 기준선이 아니에요`);
            else if (!Object.values(data.figures).some((f) => f.of === it.ref)) at("B2-threshold", `items[${k}].ref {${it.ref}}에는 기준선이 없어요`);
            else if (th.of !== it.ref) at("B2-threshold", `items[${k}].thresholdRef {${it.thresholdRef}}는 {${it.ref}}의 기준이 아니에요`);
            else for (const w of relationFaults(`items[${k}].text`, String(it.text ?? ""), it.ref, it.thresholdRef, data.figures, true)) {
              rel++;
              at("B2-relation", w);
            }
          }
          // deck-3c-5 (agent-runtime 1653, team-lead 1658): where the text says the reading is now, as a summary line (real-9
          // 20장: S&P500이 50일선 아래에 있어, over it), unless its relation went back already (아래를 유지하고: one what)
          if (!rel) for (const w of stateFaults(`items[${k}].text`, String(it?.text ?? ""), data.figures)) at("B2-relation", w);
        });
        break;
      case "if-then":
        if (!count(s.rows, 1, 6)) at("FA7", "if-then은 6행까지예요");
        // DD 1345 F3: then is a 관찰 or a 검토 (점검 and other verbs are advice)
        (s.rows ?? []).forEach((r, k) => {
          const then = typeof r?.then === "string" ? r.then.trim() : "";
          if (then && !/(관찰|검토)(해요)?\.?$/.test(then)) at("B2-then", `rows[${k}].then은 관찰이나 검토로 끝나요`);
          // DD 1612, team-lead 1613: if holds a reading to a line — it names lines only (a threshold, or a figure with of: a
          // 200-day line, a stop); the reading goes in basis (real-4: 4.50%가 5.0%를 넘으면)
          for (const id of refsOf(String(r?.if ?? ""))) {
            const f = data.figures[id];
            if (f?.role === "threshold" || f?.of || !(f || id in words)) continue;
            const where = `rows[${k}].if {${id}}`;
            if (!f) { at("B2-trigger", `${where}: 선만 불러요`); continue; }
            const lines = Object.entries(data.figures).filter(([, g]) => g.of === id).map(([l]) => `{${l}}`);
            at("B2-trigger", lines.length ? `${where}는 값이라 못 불러요. 이름은 글로 쓰고, 선은 ${lines.join("·")}만 불러요. 값은 basis에 둬요` : `${where}는 값이라 못 불러요. 값은 basis에 둬요`);
          }
          const one = lineOf(String(r?.if ?? ""));
          if (one) for (const w of relationFaults(`rows[${k}].if`, String(r.if), data.figures[one]!.of ?? "", one, data.figures, false)) at("B2-relation", w);
        });
        break;
      case "disclaimer":
        if (typeof s.playbook !== "boolean") at("schema", "playbook은 true나 false예요");
        break;
      // deck-4a (agent-runtime 1800 2, DD 1734 2): three cards, each a figure whose value is a number; a big number once
      case "stat-cards":
        if (!count(s.cards, 3, 3)) at("B2-cards", "cards는 꼭 3개예요(큰 카드 하나, 작은 카드 둘)");
        if (allSaid[n - 1]) at("B2-said", saidWhole(n - 1, "cards", "카드가"));
        (s.cards ?? []).forEach((c, k) => {
          const f = data.figures[c?.ref];
          if (!f) return;
          if (typeof f.value !== "number") at("B2-cards", `cards[${k}].ref {${c.ref}}는 값이 수가 아니에요. 카드에는 값이 수인 지표만 써요`);
          const by = drawnAt.get(String(c.ref));
          if (by && !allSaid[n - 1]) at("B2-said", `cards[${k}].ref {${c.ref}}는 ${by}장 그림이 이미 보여요. 그림에 없는 값으로 바꿔요`);
          bigOnce(`cards[${k}].ref`, c.ref);
        });
        break;
      // one or two panels, each a reading the deck has a series of (with its rule lines: deck/series.ts); the notes as a
      // summary line (where a reading is now)
      case "line-threshold": {
        if (!count(s.panels, 1, 2)) at("schema", "panels는 1–2개예요");
        const have = Object.keys(data.series ?? {}).map((x) => `{${x}}`);
        (s.panels ?? []).forEach((p, k) => {
          if (!data.figures[p?.ref]) return;
          if (!data.series?.[p.ref]) at("B2-series", `panels[${k}].ref {${p.ref}}는 그릴 시계열이 없어요${have.length ? `(시계열: ${have.join("·")})` : ""}`);
          for (const w of stateFaults(`panels[${k}].note`, String(p?.note ?? ""), data.figures)) at("B2-relation", w);
        });
        break;
      }
      case "market-table":
        if (!data.market?.rows.length) at("schema", "시장 표 데이터가 없어요");
        break;
      // snap-x-search (DD 1051 2): two to four rows, each a post of data.talk once, in said speech; the kicker and the
      // headline the server's; and only in a deck with two posts or more
      case "talk": {
        const posts = data.talk ?? {};
        if (Object.keys(posts).length < TALK_ROWS_MIN) at("B2-talk", `talk 장에 쓸 게시글이 ${TALK_ROWS_MIN}개보다 적어요. talk 장을 빼요`);
        if (!count(s.rows, TALK_ROWS_MIN, TALK_ROWS_MAX)) at("B2-talk", `rows는 ${TALK_ROWS_MIN}–${TALK_ROWS_MAX}행이에요`);
        if (s.kicker !== TALK_KICKER || s.headline !== TALK_HEADLINE) at("B2-talk", `kicker와 headline은 "${TALK_KICKER}", "${TALK_HEADLINE}"${copula(TALK_HEADLINE)}`);
        const seen = new Set<string>();
        (s.rows ?? []).forEach((r, k) => {
          const id = typeof r?.id === "string" ? r.id : "";
          if (!Object.hasOwn(posts, id)) at("B2-talk", `rows[${k}].id ${String(id)}${topic(String(id))} 메뉴의 talk id가 아니에요`);
          else if (seen.has(id)) at("B2-talk", `rows[${k}].id ${id}${objp(id)} 두 번 썼어요`);
          seen.add(id);
          if (typeof r?.line === "string" && r.line.trim()) for (const w of talkLineFaults(r.line)) at("B2-talk", `rows[${k}].line: ${w}`);
        });
        break;
      }
      default:
        break;
    }
  });

  // snap-x-search (DD 1051 3): an X post is said only on the talk slide — its id in no other slide (any field), and the
  // words that say an X post in no other slide's text, no summary line and no tab
  slides.forEach((s, i) => {
    if (!s || s.kind === "talk" || !(DECK_KINDS as readonly string[]).includes(s.kind)) return;
    const m = TALK_ID.exec(JSON.stringify(s));
    if (m) fail("B2-talk", `${m[0]}${topic(m[0])} talk 장의 rows에만 써요`, i + 1, s.kind);
    for (const t of modelTexts(s)) if (typeof t.text === "string" && X_WORDS.test(t.text)) fail("B2-talk", `${t.field}: X 게시글 이야기는 talk 장에서만 해요`, i + 1, s.kind);
  });
  spec.summary.forEach((line, i) => {
    if (TALK_ID.test(String(line ?? ""))) fail("B2-talk", `summary[${i}]: talk id는 talk 장의 rows에만 써요`);
    if (X_WORDS.test(String(line ?? ""))) fail("B2-talk", `summary[${i}]: X 게시글 이야기는 talk 장에서만 해요`);
  });
  spec.sections.forEach((name, i) => {
    if (TALK_ID.test(String(name ?? "")) || X_WORDS.test(String(name ?? ""))) fail("B2-talk", `sections[${i}]: X 게시글 이야기는 talk 장에서만 해요`);
  });

  // B-2: a figure another source disputes is written with the other value, which only a figure's own slot does
  // (numbers3, a table cell, a risk); named only inside a sentence, the conflict would go unsaid
  const inSentences = new Set<string>();
  const inSlots = new Set<string>();
  for (const s of slides) {
    if (!s || !(DECK_KINDS as readonly string[]).includes(s.kind)) continue;
    for (const r of slideRefs(s)) inSlots.add(r.id);
    if (s.kind === "table" || s.kind === "appendix")
      for (const row of s.rows ?? []) for (const v of Object.values(row ?? {})) {
        const m = /^\{([A-Za-z0-9_.:-]{1,40})\}$/.exec(String(v).trim());
        if (m) inSlots.add(m[1]!);
      }
    for (const t of modelTexts(s)) if (typeof t.text === "string") for (const m of t.text.matchAll(REF_RE)) inSentences.add(m[1]!);
  }
  for (const line of spec.summary) for (const m of String(line ?? "").matchAll(REF_RE)) inSentences.add(m[1]!);
  for (const id of inSentences) if (data.figures[id]?.conflict && !inSlots.has(id)) fail("B2-conflict", `{${id}}는 다른 출처와 값이 달라요. numbers3, 표, risks 칸에 한 번은 써요(두 값을 함께 적어요)`);

  // the deck as a whole (FA4 #7, #12; B-2)
  if (N) {
    if (slides[0]?.kind !== "hero") fail("B2-order", "첫 장은 hero예요");
    if (slides[N - 1]?.kind !== "disclaimer") fail("B2-disclaimer", "마지막 장은 disclaimer예요");
    if (slides.filter((s) => s?.kind === "disclaimer").length !== 1) fail("B2-disclaimer", "disclaimer는 마지막 장 하나뿐이에요");
    if (slides.filter((s) => s?.kind === "hero").length !== 1) fail("B2-order", "hero는 첫 장 하나뿐이에요");
    const first3 = slides.slice(0, 3).map((s) => s?.kind);
    // DD 2152 3: stat-cards fills the place too (both lead with big numbers); named only to a deck that may use it
    if (!first3.includes("numbers3") && !first3.includes("stat-cards")) fail("FA4-12", o.kinds?.includes("stat-cards") ? "numbers3나 stat-cards가 첫 3장 안에 있어야 해요" : "numbers3가 첫 3장 안에 있어야 해요");
    // team-lead 1137 2 (real-1: a fail for each three, and the run of four the model made of two): one fail a run of three
    // or more of one kind (appendix aside), at its first slide, naming the run and how many other slides it needs
    for (let i = 0; i < N; ) {
      const k = slides[i]?.kind;
      let j = i;
      while (j + 1 < N && slides[j + 1]?.kind === k) j++;
      const len = j - i + 1;
      if (typeof k === "string" && k !== "appendix" && len >= 3) {
        // team-lead 1949 3 (real-3: told to put slides between, the model left 10–12 a run): the slides to change, every
        // third one (the middle of three; each stays inside the run), and the menu's content kinds to change them to
        // (addWith's): not the run's, with room under the quarter for all of them
        const off = len % 3 === 0 ? 1 : 2;
        const change = Array.from({ length: Math.floor(len / 3) }, (_, q) => i + off + 3 * q);
        const cap = Math.floor(N / 4);
        const kinds = (["risks", "scenarios", "if-then"] as const).filter(
          (x) => x !== k && (!o.kinds || o.kinds.includes(x)) && slides.filter((t) => t?.kind === x).length + change.length <= cap,
        );
        fail("FA4-7", `${i + 1}–${j + 1}장이 같은 kind(${k})로 이어져요. 같은 kind는 2장 연속까지예요. ${change.map((p) => p + 1).join("·")}장을 다른 kind${kinds.length ? `(${kinds.join(", ")})` : ""}로 바꿔요`, i + 1, k);
      }
      i = j + 1;
    }
    const byKind = new Map<string, number>();
    for (const s of slides) if (s?.kind) byKind.set(s.kind, (byKind.get(s.kind) ?? 0) + 1);
    if (N >= DECK_MIN && byKind.size < 8) fail("FA4-7", `kind가 ${byKind.size}종류예요(8종류 이상)`);
    // team-lead 1648, DD 1651: the cap at this count, and change the rest rather than cut them (real-5: cutting tables
    // to 7 of 22 still failed and left too few slides)
    for (const [k, c] of byKind) if (c / N > 0.25) fail("FA4-7", `${k} 장은 ${N}장 중 ${Math.floor(N / 4)}장까지예요(지금 ${c}장). 넘는 ${c - Math.floor(N / 4)}장은 빼지 말고 다른 kind로 바꿔요`);
    const back = (byKind.get("appendix") ?? 0) + (byKind.get("sources") ?? 0);
    if (back / N > 0.25) fail("FA4-12", `appendix와 sources가 ${back}장으로 전체의 25%를 넘어요`);
    if (!byKind.has("risks")) fail("B2-risks", "risks 장이 없어요");
    // deck-3c (team-lead 1852 A, DD 1856): the tabs are the deck's sections in order — each section's slides in one run,
    // in the order of sections, and none without a slide (real-2: 7 runs over 5 tabs; real-6: 15 over 6)
    const runs: { sec: string; from: number; to: number }[] = [];
    slides.forEach((s, i) => {
      if (!s || s.kind === "hero" || s.kind === "disclaimer" || !spec.sections.includes(s.section ?? "")) return;
      const last = runs[runs.length - 1];
      if (last && last.sec === s.section) last.to = i + 1;
      else runs.push({ sec: s.section!, from: i + 1, to: i + 1 });
    });
    const sec = (x: string) => `section "${x}"`;
    runs.forEach((r, k) => {
      const before = runs.slice(0, k).reverse().find((x) => x.sec === r.sec);
      if (before) fail("B2-sections", `${sec(r.sec)}${josa(r.sec, "가")} ${r.from}장에서 다시 나와요(앞 토막 ${before.from === before.to ? before.from : `${before.from}–${before.to}`}장). 한 섹션의 장은 한데 모아요`);
    });
    const order = [...new Set(runs.map((r) => r.sec))];
    const turn = order.findIndex((x, k) => k > 0 && spec.sections.indexOf(x) < spec.sections.indexOf(order[k - 1]!));
    if (turn > 0) fail("B2-sections", `장의 section 순서가 sections와 달라요("${order[turn - 1]}"${josa(order[turn - 1]!, "이")} "${order[turn]}"보다 먼저예요). 장을 옮기거나 sections 순서를 바꿔요`);
    // team-lead 1928 (b): while a slide has no tab of sections, schema says so and no tab is called empty (real-7 draft 1:
    // 20 slides with none, then six empty tabs said again)
    const placed = slides.every((s) => !s || s.kind === "hero" || s.kind === "disclaimer" || spec.sections.includes(s.section ?? ""));
    if (placed) for (const x of spec.sections) if (!order.includes(x)) fail("B2-sections", `${sec(x)}에 장이 없어요. sections에서 빼거나 장을 둬요`);
    // DD 1309-b 2 (team-lead 1309): a slide the server draws comes once; drawn twice it says the same thing twice
    // deck-4a: market-table once (its ten rows are the server's), a series once in the deck (two panels of one slide too)
    const drawn = new Map<string, number>();
    slides.forEach((s, i) => {
      const keys = !s
        ? []
        : s.kind === "signal-board" || s.kind === "grid11" || s.kind === "sources" || s.kind === "market-table"
          ? [s.kind]
          : s.kind === "gauges"
            ? [`gauges(${String(s.focus)})`]
            : s.kind === "level-chart"
              ? [`level-chart(${String(s.symbol)})`]
              : s.kind === "line-threshold"
                ? (Array.isArray(s.panels) ? s.panels : []).map((p) => `line-threshold(${String(p?.ref)})`)
                : [];
      for (const key of keys) {
        const first = drawn.get(key);
        if (first === i + 1) fail("B2-repeat", `${key}: 두 판이 같은 시계열이에요. 다른 시계열을 그려요`, i + 1, s!.kind);
        else if (first) fail("B2-repeat", `${key}는 한 장만 써요(${first}장과 같은 그림)`, i + 1, s!.kind);
        else drawn.set(key, i + 1);
      }
    });
    // snap-x-search (DD 1051 2): one talk slide at most, not among the first three, and before sources
    const talks = slides.flatMap((s, i) => (s?.kind === "talk" ? [i] : []));
    const src = slides.findIndex((s) => s?.kind === "sources");
    if (talks.length > 1) fail("B2-talk", `talk 장은 한 장까지예요(지금 ${talks.length}장)`, talks[1]! + 1, "talk");
    for (const i of talks) {
      if (i < 3) fail("B2-talk", "talk 장은 첫 3장에 두지 않아요", i + 1, "talk");
      if (src >= 0 && i > src) fail("B2-talk", `talk 장은 sources(${src + 1}장)보다 앞에 둬요`, i + 1, "talk");
    }
    // deck-3b (team-lead 1022 1): three captures only when the deck has a capture store to draw from; 3b has none
    if (Object.keys(data.captures ?? {}).length && captures < 3) fail("B2-captures", `실제 캡처가 ${captures}장이에요(3장 이상)`);
  }
  return fails;
}
