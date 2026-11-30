import { toApiError } from "../../../api/client";
import { createStore, useStore, type Store } from "../../../lib/createStore";
import { Button } from "../../../ui/Button";
import { ListSection } from "../../../ui/List";
import { presentSheet, type SheetApi, type SheetSource } from "../../../ui/Sheet";
import { investRes, reloadInvest } from "../data";
import { copyOf, InlineError, Placeholder, useAgentName } from "../parts";
import * as api from "./api";
import { REAL_BUSY_LABEL, REAL_CONFIRM_HINT, REAL_CONFIRM_LABEL, REAL_HOLD_LABEL, REAL_SHEET_TITLE, realRefusal, realSheetLead } from "./rules";
import type { InvestRealPreview, InvestRealTarget, InvestSettingsView } from "@pickle/protocol";

interface RealState {
  preview: InvestRealPreview | null;
  /** the server's sentence: the sheet could not be read, or an enable was refused (above the button, DD 2044 §4) */
  error: string | null;
  /** the first read failed: no list, nothing to press */
  failed: boolean;
  /** real_blocked: the button stays off */
  blocked: boolean;
  /** bumped on each refusal: the button starts over */
  round: number;
}

/**
 * The real-order sheet (DD 1935 §3-5, DD 2042-b §2·§3·§5, DD 2044 §4, DD 0010-b): opened from 투자 설정's 실제 주문
 * switch, which stays off. The title, the first sentence, the buttons and the busy label are the app's; the list, its
 * footnotes and the conditions are the server's sheet (`POST /api/invest/real/preview`, read from Toss when it opens).
 * 길게 눌러 켜기 (hold 1.2 s or two taps) signs `approve:<previewId>:<nonce>` with this device's key; once the server has
 * turned real orders on the sheet closes and the top bar's capsule turns to 실제 주문 (no toast). A refusal keeps the
 * sheet open with the server's sentence above the button.
 */
export function presentRealSheet(source: SheetSource) {
  const st = createStore<RealState>({ preview: null, error: null, failed: false, blocked: false, round: 0 });
  const read = () =>
    api.realPreview().then(
      (p) => st.patch({ preview: p, failed: false }),
      (e: unknown) => st.patch({ error: toApiError(e).message, failed: !st.get().preview }),
    );
  void read();
  presentSheet({
    source,
    title: REAL_SHEET_TITLE,
    render: () => <RealBody st={st} />,
    footer: (sheet) => <RealFoot st={st} sheet={sheet} read={read} />,
  });
}

/** the server's settings view after an enable or a disable: the mode at once (the capsule), then a fresh read */
export function applySettingsView(view: InvestSettingsView) {
  const st = investRes.store.get();
  if (st.data) investRes.store.set({ ...st, data: { ...st.data, mode: view.mode, settings: view } });
  void reloadInvest().catch(() => undefined);
}

function RealBody({ st }: { st: Store<RealState> }) {
  const { preview: p, failed } = useStore(st);
  const agent = useAgentName();
  return (
    <div className="iv-real">
      <p className="iv-real-lead t-copy">{copyOf(realSheetLead(agent))}</p>
      {!p ? (
        failed ? null : (
          <Placeholder rows={2} height={64} />
        )
      ) : (
        <>
          {p.empty ? (
            <ListSection className="iv-real-list is-empty" footer={foot([p.empty.foot, p.notHeld])}>
              <div className="list-row iv-real-empty">
                <span className="list-row-main">
                  <span className="list-row-text t-cell">
                    <span className="list-row-title t-copy">{copyOf(p.empty.text)}</span>
                  </span>
                </span>
              </div>
            </ListSection>
          ) : (
            <ListSection className="iv-real-list" footer={foot([p.bufferFoot, p.notHeld])}>
              {p.targets.map((t) => (
                <TargetRow key={t.ruleId} t={t} />
              ))}
            </ListSection>
          )}
          <ul className="iv-real-conds">
            {p.conditions.map((c) => (
              <li key={c} className="t-copy">
                {copyOf(c)}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** a stop that would be sold: `SOXL · 47주 전량`, its judging line, and the cards' note when it is judged intraday only */
function TargetRow({ t }: { t: InvestRealTarget }) {
  return (
    <div className="list-row iv-real-target" data-rule={t.ruleId}>
      <span className="list-row-main">
        <span className="list-row-text t-cell">
          <span className="list-row-title t-copy">{copyOf(t.head)}</span>
          <span className="list-row-sub t-copy">{copyOf(t.line)}</span>
          {t.note && <span className="iv-real-note t-copy">{copyOf(t.note)}</span>}
        </span>
      </span>
    </div>
  );
}

/** the list's footnotes, a paragraph each (footnote --label-2); none, no footer */
function foot(items: (string | null)[]) {
  const ps = items.filter((x): x is string => !!x);
  return ps.length ? (
    <>
      {ps.map((x) => (
        <p key={x} className="iv-foot-p">
          {copyOf(x)}
        </p>
      ))}
    </>
  ) : undefined;
}

function RealFoot({ st, sheet, read }: { st: Store<RealState>; sheet: SheetApi; read: () => Promise<void> }) {
  const s = useStore(st);
  const enable = async () => {
    const p = st.get().preview;
    if (!p) return;
    st.patch({ error: null });
    applySettingsView(await api.realEnable(p.previewId));
  };
  const onError = (e: unknown) => {
    const r = realRefusal(toApiError(e));
    st.patch({ error: r.text, blocked: st.get().blocked || r.blocked, round: st.get().round + 1 });
    if (r.next === "read") void read();
    else if (r.next) st.patch({ preview: r.next.preview });
    // the switch's footer says why, in the server's words
    if (r.blocked) void reloadInvest().catch(() => undefined);
  };
  return (
    <div className="iv-real-foot">
      {s.error && <InlineError className="iv-real-error">{s.error}</InlineError>}
      <Button
        key={s.round}
        tone="primary"
        size="lg"
        fullWidth
        disabled={!s.preview || s.blocked}
        confirm={{ label: REAL_CONFIRM_LABEL, holdMs: 1200, hint: REAL_CONFIRM_HINT }}
        busyLabel={REAL_BUSY_LABEL}
        action={enable}
        onSuccess={() => sheet.close()}
        onError={onError}
        className="iv-real-hold"
      >
        {REAL_HOLD_LABEL}
      </Button>
      <Button variant="plain" size="lg" fullWidth onClick={() => sheet.close()} className="iv-real-cancel">
        취소
      </Button>
    </div>
  );
}
