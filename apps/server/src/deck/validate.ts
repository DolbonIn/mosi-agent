/**
 * The checks the slide JSON must pass before a page is drawn (DD 1935 §5-2 limits, §5-3 rows that JSON can decide, B-2).
 * A broken rule goes back to the model with these words (§5-2 said one rewrite; team-lead 1309 gives the model's tool two,
 * the third draft is the last); the DOM checks (font sizes,
 * overlaps, clipping) come after rendering. Every text of the model's is counted as read, with its figures filled.
 */
import { textW, type LevelKind } from "@pickle/quant";
import { chars, fill, isSentence, josa, lintModelText, REF_RE } from "./text";
import { DECK_KINDS, GRADES, type DeckData, type DeckFail, type DeckFigure, type DeckSpec, type Slide, type TableSlide } from "./types";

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
  const out: string[] = [];
  for (const id of new Set(note.match(COND_ID) ?? [])) {
    if (allowed.has(id) || !drawn.has(id)) continue;
    const c = all.find((x) => x.id === id);
    if (!c) out.push(`note가 부르는 ${id}는 없는 조건이에요`);
    else if (c.status === "unknown") out.push(`note가 부르는 ${id}는 확인 불가라서 부르지 않아요`);
    else if (c.status === "met") out.push(`note가 부르는 ${id}는 이미 충족이에요`);
    else out.push(line ? `note가 부르는 ${id}는 다음 단계가 세는 조건이 아니에요(${line})` : `다음 단계 줄이 없어서 note가 조건(${id})을 부르지 않아요`);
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
    default:
      break;
  }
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
    default:
      return [];
  }
}

/** a capture as the kept page may carry it: the picture itself, never a link (lead 1651 1) */
export const CAPTURE_SRC = /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+=*$/;

const count = (n: unknown, lo: number, hi: number) => Array.isArray(n) && n.length >= lo && n.length <= hi;

/** the captures a slide can draw (an asset the store no longer has is left out, and said) */
export function presentCaptures(s: Slide, data: DeckData): { assetId: string; caption: string }[] {
  return s.kind === "issue+capture" ? (s.captures ?? []).filter((c) => data.captures[c.assetId]) : [];
}

export function validateDeck(spec: DeckSpec, data: DeckData, o: { personNames?: readonly string[] } = {}): DeckFail[] {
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
      if (chars(name) > 8) fail("limit", `sections[${i}] "${name}"은 8자까지예요`);
      for (const f of lintModelText(name)) fail(f.rule, `sections[${i}]: ${f.what}`);
      if (named(name)) fail("B2-person", `sections[${i}]: 사람 이름은 쓰지 않아요`);
    }
  });
  const tabsW = spec.sections.reduce((w, x) => w + textW(String(x ?? ""), 19), 0) + 28 * Math.max(0, spec.sections.length - 1);
  if (tabsW > 1152) fail("limit", "탭 줄이 1152px보다 넓어요(섹션 이름을 줄여요)");
  if (!count(spec.summary, 3, 5)) fail("schema", `summary는 3–5줄이에요(지금 ${spec.summary.length}줄)`);
  spec.summary.forEach((line, i) => {
    const f = fill(String(line ?? ""), data.figures, words);
    if (f.missing.length) fail("schema", `summary[${i}]: 없는 데이터 id ${f.missing.map((m) => `{${m}}`).join(", ")}`);
    if (chars(f.plain) > 60) fail("limit", `summary[${i}]는 60자까지예요(지금 ${chars(f.plain)}자)`);
    for (const x of lintModelText(String(line ?? ""))) fail(x.rule, `summary[${i}]: ${x.what}`);
    const v = voiceEnd(String(line ?? ""));
    if (v) fail("B2-voice", `summary[${i}]: 해요체로 써요("${v}")`);
    if (named(String(line ?? ""))) fail("B2-person", `summary[${i}]: 사람 이름은 쓰지 않아요`);
    for (const x of doubled(String(line ?? ""))) fail("B2-word", `summary[${i}]: ${x}`);
  });

  const slides = spec.slides;
  const N = slides.length;
  // team-lead 1609: which way (real-4 sent 23 twice); 1928: and how many, as FA4-7 says (real-7 added one to 22, then sent 23 again)
  if (N < DECK_MIN || N > DECK_MAX) fail("B2-pages", `장 수는 ${DECK_MIN}–${DECK_MAX}장이에요(지금 ${N}장). ${N < DECK_MIN ? `${DECK_MIN - N}장 이상 더해요` : `${N - DECK_MAX}장 이상 빼요`}`);
  let captures = 0;

  /**
   * deck-3c-3b (DD 2208; DD 1455): what a table's or an appendix's rows may hold. A line is a threshold or a figure with
   * of (a 200-day line, a stop); a reading is any other figure. Spaces never count in a name
   */
  const isLine = (id: string) => data.figures[id]?.role === "threshold" || !!data.figures[id]?.of;
  const nameOf = (id: string) => squeeze(data.figures[id]?.name ?? "");
  const tableRows = (s: TableSlide, at: (rule: string, what: string) => void) => {
    const cols = s.columns ?? [];
    const c0 = cols[0]?.key;
    const cell = (r: Record<string, string> | undefined, key: string) => refsOf(String(r?.[key] ?? ""));
    (s.rows ?? []).forEach((r, k) => {
      // K5 (Say it once): a cell naming what a drawn slide of the deck draws says it twice
      for (const c of cols) for (const id of cell(r, c.key)) {
        const by = drawnAt.get(id);
        if (by) at("B2-said", `rows[${k}].${c.key}: {${id}}는 ${by}장 그림에 이미 있어요. 이 행을 빼거나, 그림에 없는 값을 써요`);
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
      // the reading's: TQQQ 손절 | TQQQ 손절까지); a row of lines only has one figure's lines
      const whose = (id: string) => (ofOf(id) ? `{${id}}는 {${ofOf(id)}}의 선` : `{${id}}는 짝 지표가 없는 선`);
      if (vals.length) {
        for (const l of lines)
          if (!vals.includes(ofOf(l) ?? "") && !(nameOf(l) && vals.some((v) => nameOf(v).startsWith(nameOf(l)))))
            at("B2-pair", `rows[${k}]: ${whose(l)}인데 이 행 값은 ${vals.map((v) => `{${v}}`).join(", ")}예요. 같은 지표의 선을 써요`);
      } else if (lines.length > 1) {
        const key = (id: string) => ofOf(id) ?? `#${id}`;
        const other = lines.find((l) => key(l) !== key(lines[0]!));
        if (other) at("B2-pair", `rows[${k}]: ${whose(lines[0]!)}인데 ${whose(other)}이에요. 한 행에는 한 지표의 선만 써요`);
      }
    });
    // a cell of a reading and a line mixed (DD 1455, 2208; agent-runtime 2300: the cell, not the column)
    (s.rows ?? []).forEach((r, k) => {
      for (const c of cols.slice(1)) {
        const ids = cell(r, c.key).filter((id) => data.figures[id]);
        const v = ids.find((id) => !isLine(id));
        const l = ids.find(isLine);
        if (v && l) at("B2-mixed", `rows[${k}].${c.key}: 한 칸에 값({${v}})과 선({${l}})이 함께 있어요. 값과 선은 다른 칸에 써요`);
      }
    });
  };

  // DD 1345 F1 (b, c): the first slide that draws each id, and the numbers3 figures used so far
  const drawnAt = new Map<string, number>();
  slides.forEach((s, i) => {
    for (const id of DRAWN_IDS[String(s?.kind)] ?? []) if (!drawnAt.has(id)) drawnAt.set(id, i + 1);
  });
  const n3Used = new Map<string, number>();
  // deck-3c-3b K1 (DD 2208): a note said twice says nothing new on its second slide; the first slide that wrote each
  const noteAt = new Map<string, number>();
  slides.forEach((s, i) => {
    const n = i + 1;
    const kind = s?.kind;
    if (!s || !(DECK_KINDS as readonly string[]).includes(kind)) {
      fail("schema", `모르는 kind "${String(kind)}"`, n);
      return;
    }
    const at = (rule: string, what: string) => fail(rule, what, n, kind);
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
      if (len > t.max) at("limit", `${t.field}는 ${t.max}자까지예요(지금 ${len}자)`);
      if (len > 40 && isSentence(f.plain)) long++;
      for (const x of lintModelText(t.text)) at(x.rule, `${t.field}: ${x.what}`);
      const voice = voiceEnd(t.text);
      if (voice) at("B2-voice", `${t.field}: 해요체로 써요("${voice}")`);
      if (named(t.text)) at("B2-person", `${t.field}: 사람 이름은 쓰지 않아요`);
      for (const x of doubled(t.text)) at("B2-word", `${t.field}: ${x}`);
      for (const id of refsOf(t.text)) if ((DRAWN_IDS[kind] ?? []).includes(id)) at("B2-said", `${t.field}: {${id}}는 그림이 이미 보여요(빼요)`);
      if (t.field === "note" || /^notes\[\d+\]$/.test(t.field)) {
        const same = t.text.replace(/\s+/g, " ").trim();
        const first = noteAt.get(same);
        if (first) at("B2-same", `${t.field}: ${first}장 note와 글자째 같아요. 이 장에서만 볼 것을 써요`);
        else noteAt.set(same, n);
      }
    }
    if (long >= 3) at("FA4-1", `40자가 넘는 문장이 ${long}개예요(2개까지)`);
    for (const r of slideRefs(s)) if (!data.figures[r.id]) at("schema", `${r.field}: 없는 데이터 id {${r.id}}`);

    // each kind's own shape, and the data it needs
    switch (s.kind) {
      case "hero":
        if (s.highlight && !(String(s.headline ?? "").includes(s.highlight) || String(s.lead ?? "").includes(s.highlight))) at("schema", "highlight는 헤드라인이나 리드의 일부여야 해요");
        if (s.mark && !s.highlight) at("schema", "mark는 highlight를 둘러요(highlight가 없어요)");
        break;
      case "numbers3":
        if (!count(s.items, 3, 3)) at("schema", "items는 꼭 3개예요");
        // team-lead 1339 (가), DD 1309-b 3: a named figure's label is its name — empty, the server writes it; written, the
        // name to the letter; a name over N3_NAME_MAX is no numbers3 figure. A figure without a name: a label ≤10
        (s.items ?? []).forEach((it, k) => {
          const f = data.figures[it?.ref];
          const label = typeof it?.label === "string" ? it.label : "";
          if (label.trim() && named(label)) at("B2-person", `items[${k}].label: 사람 이름은 쓰지 않아요`);
          const by = drawnAt.get(String(it?.ref));
          if (by) at("B2-said", `items[${k}].ref {${it.ref}}는 ${by}장 그림이 이미 보여요`);
          const used = n3Used.get(String(it?.ref));
          if (used) at("B2-once", `items[${k}].ref {${it.ref}}는 ${used}장 numbers3에서 이미 썼어요`);
          else if (typeof it?.ref === "string") n3Used.set(it.ref, n);
          if (f?.name) {
            if (label.trim() && label !== f.name) at("B2-label", `items[${k}].label은 비우거나 메뉴 이름 그대로 써요`);
            if (chars(f.name) > N3_NAME_MAX) at("B2-label", `items[${k}].ref {${it.ref}}는 이름이 ${N3_NAME_MAX}자를 넘어 numbers3에 못 써요(표에 써요)`);
            return;
          }
          if (!label.trim()) return at("schema", `items[${k}].label가 비었어요`);
          const t = fill(label, data.figures, words);
          if (t.missing.length) at("schema", `items[${k}].label: 없는 데이터 id ${t.missing.map((m) => `{${m}}`).join(", ")}`);
          if (chars(t.plain) > 10) at("limit", `items[${k}].label는 10자까지예요(지금 ${chars(t.plain)}자)`);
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
          // DD 1455, team-lead 1456: the rows a gauges slide names are rows it draws (real-3: 악화 신호 D1~D5 over A1–A8)
          const rows = (data.stages.conditions[s.focus] ?? []).map((c) => c.id);
          const span = rows.length ? `${rows[0]}–${rows.at(-1)}` : "없음";
          for (const [field, text] of [["kicker", s.kicker], ["headline", s.headline], ["note", s.note]] as const)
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
        tableRows(s, at);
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
          if (!th || !data.figures[it?.ref]) return;
          if (th.role !== "threshold" && !th.of) at("B2-threshold", `items[${k}].thresholdRef {${it.thresholdRef}}는 기준선이 아니에요`);
          else if (!Object.values(data.figures).some((f) => f.of === it.ref)) at("B2-threshold", `items[${k}].ref {${it.ref}}에는 기준선이 없어요`);
          else if (th.of !== it.ref) at("B2-threshold", `items[${k}].thresholdRef {${it.thresholdRef}}는 {${it.ref}}의 기준이 아니에요`);
          else for (const w of relationFaults(`items[${k}].text`, String(it.text ?? ""), it.ref, it.thresholdRef, data.figures, true)) at("B2-relation", w);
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
      default:
        break;
    }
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
    if (!first3.includes("numbers3")) fail("FA4-12", "numbers3가 첫 3장 안에 있어야 해요");
    for (let i = 2; i < N; i++) {
      const k = slides[i]?.kind;
      if (k !== "appendix" && k === slides[i - 1]?.kind && k === slides[i - 2]?.kind) fail("FA4-7", `같은 kind ${k}가 3장 연속이에요(2장까지). 가운데 장을 다른 kind로 바꾸거나 옮겨요`, i + 1, k);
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
    const drawn = new Map<string, number>();
    slides.forEach((s, i) => {
      const key = !s ? null : s.kind === "signal-board" || s.kind === "grid11" || s.kind === "sources" ? s.kind : s.kind === "gauges" ? `gauges(${String(s.focus)})` : s.kind === "level-chart" ? `level-chart(${String(s.symbol)})` : null;
      if (!key) return;
      const first = drawn.get(key);
      if (first) fail("B2-repeat", `${key}는 한 장만 써요(${first}장과 같은 그림)`, i + 1, s!.kind);
      else drawn.set(key, i + 1);
    });
    // deck-3b (team-lead 1022 1): three captures only when the deck has a capture store to draw from; 3b has none
    if (Object.keys(data.captures ?? {}).length && captures < 3) fail("B2-captures", `실제 캡처가 ${captures}장이에요(3장 이상)`);
  }
  return fails;
}
