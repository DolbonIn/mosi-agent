import { browserPush, pushAskable, syncPush, type PushState } from "../../../app/push";

/**
 * 알림 설정's device card, its words and its one question (DD 2330 §1, DD 0344 §4). Two rules, the same as 투자's
 * paper: whether this device can take Web Push at all is browserPush.supported() (Notification, a service worker and
 * PushManager); whether to offer anything is pushAskable's key check, so while the server sends nothing (key 503
 * push_off, 404, unreachable) no card is drawn, denied included, and the switches work. A device that cannot take it
 * keeps the unsupported card whatever the server says: it promises nothing. While the key is asked no card is drawn and
 * the switches stay locked, so a card never comes and goes. Granted on the card, the device subscribes at once
 * (syncPush): `invalid` and `error` leave a card until the screen is left. The words are here, apart from the screen,
 * so a test reads every state.
 */
export type DeviceState =
  | "checking"
  | "unsupported"
  /** the device takes it, the server gives no key: no card, the switches work */
  | "quiet"
  | NotificationPermission
  /** granted on the card, the server refused this device's subscription */
  | "invalid"
  /** granted on the card, the subscription failed otherwise (the app's next start tries again) */
  | "error";

export const DEVICE_DEFAULT_TITLE = "이 기기에서 알림을 받으려면 허용해 주세요";
export const DEVICE_DEFAULT_BODY = "허용하기 전에는 아래 알림이 앱을 닫았을 때 오지 않아요.";
export const DEVICE_DENIED_TITLE = "이 기기에서는 알림이 꺼져 있어요";
// a home-screen app is allowed in the device's settings, a tab in the browser's (DD 2330: 문구 손볼 곳)
export const DEVICE_DENIED_BODY = "기기 설정이나 브라우저 설정에서 모시 알림을 허용하면 앱을 닫았을 때도 받을 수 있어요.";
export const DEVICE_UNSUPPORTED_TITLE = "이 브라우저에서는 앱을 닫았을 때 알림을 받을 수 없어요";
export const DEVICE_UNSUPPORTED_BODY = "앱을 쓰는 동안 오는 알림은 아래에서 고를 수 있어요.";
// an iOS browser tab: the next step is the home screen (DD 2330); no other browser is told to install anything
export const DEVICE_IOS_TAB_BODY = "홈 화면에 추가한 모시에서는 앱을 닫았을 때도 알림을 받을 수 있어요.";
export const DEVICE_INVALID_TITLE = "이 기기로는 알림을 보낼 수 없어요";
export const DEVICE_ERROR_TITLE = "지금은 알림을 켤 수 없어요";
export const DEVICE_ERROR_BODY = "다음에 앱을 열 때 다시 해 볼게요.";
export const DEVICE_ALLOW = "알림 허용하기";

export interface DeviceCopy {
  title: string;
  body: string;
  /** 알림 허용하기 under it */
  ask: boolean;
  /** a press's result, said as a status */
  result: boolean;
}

/** the card for a state; null: no card */
export function deviceCopy(state: DeviceState, iosTab: boolean): DeviceCopy | null {
  switch (state) {
    case "default":
      return { title: DEVICE_DEFAULT_TITLE, body: DEVICE_DEFAULT_BODY, ask: true, result: false };
    case "denied":
      return { title: DEVICE_DENIED_TITLE, body: DEVICE_DENIED_BODY, ask: false, result: false };
    case "unsupported":
      return { title: DEVICE_UNSUPPORTED_TITLE, body: iosTab ? DEVICE_IOS_TAB_BODY : DEVICE_UNSUPPORTED_BODY, ask: false, result: false };
    // the invalid card's body is the unsupported card's sentence (DD 0344 §4 (a))
    case "invalid":
      return { title: DEVICE_INVALID_TITLE, body: DEVICE_UNSUPPORTED_BODY, ask: false, result: true };
    case "error":
      return { title: DEVICE_ERROR_TITLE, body: DEVICE_ERROR_BODY, ask: false, result: true };
    default:
      return null;
  }
}

/** the switches stay locked while the key is asked and while the card asks; any answer, or no card to ask, frees them */
export const switchesLocked = (state: DeviceState): boolean => state === "checking" || state === "default";

/** what the card reads, so tests can stand in for the browser */
export interface DeviceDeps {
  supported(): boolean;
  permission(): NotificationPermission;
  /** whether the server gives its key (pushAskable's check, the permission aside) */
  keyGiven(): Promise<boolean>;
  request(): Promise<NotificationPermission>;
  sync(): Promise<PushState>;
}

export const browserDevice: DeviceDeps = {
  supported: () => browserPush.supported(),
  permission: () => Notification.permission,
  // pushAskable with the permission read as unanswered: its own supported + key rule, for a denied device too
  keyGiven: () => pushAskable({ supported: browserPush.supported, permission: () => "default", getKey: browserPush.getKey }),
  request: () => Notification.requestPermission(),
  sync: () => syncPush(),
};

/** what can be known before any request: no Web Push, or granted; else the key is asked (`checking`) */
export const deviceAtOnce = (deps: Pick<DeviceDeps, "supported" | "permission"> = browserDevice): DeviceState =>
  !deps.supported() ? "unsupported" : deps.permission() === "granted" ? "granted" : "checking";

/** the card's state on opening the screen (and on coming back to the front): the key only when a card could ask or say denied */
export async function readDevice(deps: DeviceDeps = browserDevice): Promise<DeviceState> {
  if (!deps.supported()) return "unsupported";
  const perm = deps.permission();
  if (perm === "granted") return "granted";
  return (await deps.keyGiven()) ? perm : "quiet";
}

/** back to the front: a press's result stays while still granted; otherwise the state read anew */
export const afterReread = (prev: DeviceState, next: DeviceState): DeviceState =>
  (prev === "invalid" || prev === "error") && next === "granted" ? prev : next;

/**
 * 알림 허용하기: the system's prompt first, in the press itself (nothing awaited before it); granted, the subscription,
 * and the card's next state once both are known (so the card does not leave and come back with the result)
 */
export async function askDevice(deps: DeviceDeps = browserDevice): Promise<DeviceState> {
  let perm: NotificationPermission;
  try {
    // an older browser answers through a callback and returns nothing: read the permission then
    perm = (await deps.request()) ?? deps.permission();
  } catch {
    perm = deps.permission();
  }
  if (perm !== "granted") return perm;
  const st = await deps.sync();
  return st === "invalid" ? "invalid" : st === "subscribed" || st === "off" ? "granted" : "error";
}

export interface DeviceEnv {
  ua: string;
  platform: string;
  maxTouchPoints: number;
  /** opened from the home screen (display-mode standalone, or iOS's navigator.standalone) */
  standalone: boolean;
}

/** an iOS or iPadOS browser tab (iPadOS says MacIntel and has touch points), not the home-screen app */
export const isIosTab = (e: DeviceEnv): boolean =>
  !e.standalone && (/iPhone|iPad|iPod/.test(e.ua) || (e.platform === "MacIntel" && e.maxTouchPoints > 1));

export function deviceEnv(): DeviceEnv {
  if (typeof navigator === "undefined") return { ua: "", platform: "", maxTouchPoints: 0, standalone: false };
  const ios = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  let display = false;
  try {
    display = window.matchMedia("(display-mode: standalone)").matches;
  } catch {
    // no matchMedia: a tab
  }
  return { ua: navigator.userAgent, platform: navigator.platform, maxTouchPoints: navigator.maxTouchPoints ?? 0, standalone: ios || display };
}
