import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import { pushAskable, syncPush, type PushState } from "../../../app/push";
import { EXIT, SWAP_ENTER_DELAY, t } from "../../../motion/springs";
import { useTierValue } from "../../../motion/tier";
import { Button } from "../../../ui/Button";
import { copy } from "../../../ui/Text";

/**
 * The lock-screen question on 투자 (DD 2330 §2 as DD 0344 §1–§3 put it, lead 2331b). One paper under ③'s last group
 * while three things hold: the person has a rule, push can be asked (pushAskable: this device takes Web Push, the
 * permission was never answered, the server gives its key), and 나중에 was never said on this device. So it comes the
 * moment the first rule is saved, and to someone whose rules came from the chat when they open 투자; it is not asked
 * anew on each save, it goes with the last rule and comes back with the next. The question is a state, not an event:
 * leaving without an answer brings it back next time; only 나중에 is kept (localStorage).
 * The system's prompt comes only from 알림 허용하기, first thing in the press. Its answer: subscribed, denied or off →
 * gone; the prompt closed unanswered → the paper stays; invalid / error → one line in its place until 투자 is left.
 * The other place that asks is 알림 설정's device card (settings/deviceCard.ts).
 */
export const PUSH_ASK_TITLE = "앱을 닫아 두어도 알릴까요?";
export const PUSH_ASK_BODY = "규칙에 닿으면 잠금 화면에 알려요. 종목과 무슨 일인지만 보이고 금액은 보이지 않아요.";
export const PUSH_ASK_ALLOW = "알림 허용하기";
export const PUSH_ASK_LATER = "나중에";
export const PUSH_ASK_INVALID = "이 기기로는 알림을 보낼 수 없어요.";
// after a grant 알림 설정 has no card left; the app's own syncPush on its next start is what tries again (DD 0344 §3)
export const PUSH_ASK_ERROR = "지금은 켤 수 없어요. 다음에 앱을 열 때 다시 해 볼게요.";
export const PUSH_LATER_KEY = "pickle.investPushLater";

/** ask: the question; invalid / error: one line in its place; hidden: no paper */
export type PushPaper = "hidden" | "ask" | "invalid" | "error";

export interface PaperInputs {
  rules: number;
  /** pushAskable()'s answer for this visit; null while it is asked */
  askable: boolean | null;
  later: boolean;
  /** what 알림 허용하기 left on this visit; null: nothing yet, or the prompt closed unanswered */
  result: PushPaper | null;
}

/** the paper for this visit: a press's result first, else the three conditions (DD 0344 §1) */
export const paperOf = (i: PaperInputs): PushPaper =>
  i.result ?? (i.rules > 0 && i.askable === true && !i.later ? "ask" : "hidden");

/**
 * after 알림 허용하기 (DD 0344 §3's table): not answered → null (the question again); denied → hidden; granted → by
 * syncPush: subscribed and off go quietly, invalid says so, anything else is an error the next start retries
 */
export const paperAfterAllow = (perm: NotificationPermission, state: PushState | null): PushPaper | null =>
  perm === "default"
    ? null
    : perm !== "granted" || state === "subscribed" || state === "off"
      ? "hidden"
      : state === "invalid"
        ? "invalid"
        : "error";

/** what the paper touches, so tests can stand in for the browser */
export interface PushAskDeps {
  askable(): Promise<boolean>;
  request(): Promise<NotificationPermission>;
  current(): NotificationPermission;
  sync(): Promise<PushState>;
  laterSaid(): boolean;
  sayLater(): void;
}

export const browserAsk: PushAskDeps = {
  askable: () => pushAskable(),
  request: () => Notification.requestPermission(),
  current: () => Notification.permission,
  sync: () => syncPush(),
  laterSaid: () => {
    try {
      return localStorage.getItem(PUSH_LATER_KEY) === "1";
    } catch {
      return false;
    }
  },
  sayLater: () => {
    try {
      localStorage.setItem(PUSH_LATER_KEY, "1");
    } catch {
      // private mode: not asked again while this screen lives
    }
  },
};

/** 알림 허용하기: the system's prompt first, nothing awaited before it (a user gesture: iOS's home-screen app needs it), then the subscription */
export async function allowPush(deps: PushAskDeps = browserAsk): Promise<PushPaper | null> {
  let perm: NotificationPermission;
  try {
    // an older browser answers through a callback and returns nothing: read the permission then
    perm = (await deps.request()) ?? deps.current();
  } catch {
    perm = deps.current();
  }
  return paperAfterAllow(perm, perm === "granted" ? await deps.sync() : null);
}

/** the paper's state for one visit of 투자, kept by the screen so what sits below can move with the paper (DD 0821-b §4) */
export interface PushAsk {
  paper: PushPaper;
  busy: boolean;
  allow(): void;
  later(): void;
}

/** the paper's state: the key once a visit while there is a rule, 나중에, an answer given elsewhere, a press's result */
export function usePushAsk(rules: number, visible: boolean, deps: PushAskDeps = browserAsk): PushAsk {
  const [askable, setAskable] = useState<boolean | null>(null);
  const [later, setLater] = useState(() => deps.laterSaid());
  const [result, setResult] = useState<PushPaper | null>(null);
  const [busy, setBusy] = useState(false);
  const has = rules > 0;
  const asked = useRef(false);
  // the key is asked once a visit, when there is a rule to ask about; its answer is kept even if the rules are gone by
  // the time it comes (the overview read again while it was asked), so a rule made later does not ask again
  useEffect(() => {
    if (!has || asked.current) return;
    asked.current = true;
    void deps.askable().then(setAskable);
  }, [has, deps]);
  // answered elsewhere while 투자 stayed under another screen (알림 설정's card) or the app was away (the device's or
  // the browser's settings): the question goes when 투자 is seen again
  useEffect(() => {
    const on = () => {
      if (askable && deps.current() !== "default") setAskable(false);
    };
    if (visible) on();
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, [askable, visible, deps]);
  return {
    paper: paperOf({ rules, askable, later, result }),
    busy,
    allow: () => {
      setBusy(true);
      void allowPush(deps)
        .then(setResult)
        .finally(() => setBusy(false));
    },
    later: () => {
      deps.sayLater();
      setLater(true);
    },
  };
}

/**
 * the paper under ③'s last group (DD 0344 §3): title, body, 알림 허용하기 (the screen's one accent) · 나중에 under it.
 * Leaving, it is taken out of the flow at once (popLayout) while it fades, so what follows moves up as it goes, as the
 * device card on 알림 설정 (§3 Morph). Coming once the screen is open, it fades in only after what follows has moved
 * out of its way (DD 1635): one already there when the screen opens is simply there, and so is any under reduced motion
 */
export function PushAskPaper({ ask }: { ask: PushAsk }) {
  const reduce = useTierValue("reduceMotion");
  const { paper, busy } = ask;
  const line = paper === "invalid" ? PUSH_ASK_INVALID : paper === "error" ? PUSH_ASK_ERROR : null;
  return (
    <AnimatePresence initial={false} mode="popLayout">
      {paper !== "hidden" && (
        <motion.section
          key="iv-push"
          className="iv-push paper"
          aria-labelledby={line ? "iv-push-line" : "iv-push-h"}
          data-paper={paper}
          initial={reduce ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={t("fade", { delay: SWAP_ENTER_DELAY })}
          exit={reduce ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, scale: 0.96, transition: EXIT }}
        >
          {line ? (
            <p className="iv-push-body t-copy" id="iv-push-line" role="status">
              {copy(line)}
            </p>
          ) : (
            <>
              <h2 className="iv-push-title" id="iv-push-h">
                {PUSH_ASK_TITLE}
              </h2>
              <p className="iv-push-body t-copy">{copy(PUSH_ASK_BODY)}</p>
              <div className="iv-push-actions">
                <Button tone="primary" size="lg" fullWidth state={busy ? "loading" : "idle"} onClick={ask.allow} className="iv-push-allow">
                  {PUSH_ASK_ALLOW}
                </Button>
                <Button variant="plain" tone="neutral" size="md" fullWidth disabled={busy} onClick={ask.later} className="iv-push-later">
                  {PUSH_ASK_LATER}
                </Button>
              </div>
            </>
          )}
        </motion.section>
      )}
    </AnimatePresence>
  );
}
