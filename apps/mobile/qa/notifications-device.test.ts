// 알림 설정's device card (screens/more/settings/deviceCard.ts; DD 2330 §1 and its copy fixes, DD 0344 §4): the states
// and their words, when the switches are locked, which browser is an iOS tab, and what 알림 허용하기 does. The browser
// stands behind fake deps.
//   bun test ./qa/notifications-device.test.ts
import { describe, expect, test } from "bun:test";
import type { PushState } from "../src/app/push";
import {
  afterReread,
  askDevice,
  DEVICE_ALLOW,
  DEVICE_DEFAULT_BODY,
  DEVICE_DEFAULT_TITLE,
  DEVICE_DENIED_BODY,
  DEVICE_DENIED_TITLE,
  DEVICE_ERROR_BODY,
  DEVICE_ERROR_TITLE,
  DEVICE_INVALID_TITLE,
  DEVICE_IOS_TAB_BODY,
  DEVICE_UNSUPPORTED_BODY,
  DEVICE_UNSUPPORTED_TITLE,
  deviceAtOnce,
  deviceCopy,
  isIosTab,
  readDevice,
  switchesLocked,
  type DeviceDeps,
  type DeviceState,
} from "../src/screens/more/settings/deviceCard";

describe("the words (DD 2330, DD 0344 §4)", () => {
  test("as DD gave them, the two copy fixes and the two results included", () => {
    expect(DEVICE_DEFAULT_TITLE).toBe("이 기기에서 알림을 받으려면 허용해 주세요");
    expect(DEVICE_DEFAULT_BODY).toBe("허용하기 전에는 아래 알림이 앱을 닫았을 때 오지 않아요.");
    expect(DEVICE_DENIED_TITLE).toBe("이 기기에서는 알림이 꺼져 있어요");
    expect(DEVICE_DENIED_BODY).toBe("기기 설정이나 브라우저 설정에서 모시 알림을 허용하면 앱을 닫았을 때도 받을 수 있어요.");
    expect(DEVICE_UNSUPPORTED_TITLE).toBe("이 브라우저에서는 앱을 닫았을 때 알림을 받을 수 없어요");
    expect(DEVICE_UNSUPPORTED_BODY).toBe("앱을 쓰는 동안 오는 알림은 아래에서 고를 수 있어요.");
    expect(DEVICE_IOS_TAB_BODY).toBe("홈 화면에 추가한 모시에서는 앱을 닫았을 때도 알림을 받을 수 있어요.");
    expect(DEVICE_INVALID_TITLE).toBe("이 기기로는 알림을 보낼 수 없어요");
    expect(DEVICE_ERROR_TITLE).toBe("지금은 알림을 켤 수 없어요");
    expect(DEVICE_ERROR_BODY).toBe("다음에 앱을 열 때 다시 해 볼게요.");
    expect(DEVICE_ALLOW).toBe("알림 허용하기");
  });
});

describe("deviceCopy", () => {
  test("no card while the key is asked, with the server quiet, or granted", () => {
    for (const s of ["checking", "quiet", "granted"] as const) {
      expect(deviceCopy(s, false)).toBeNull();
      expect(deviceCopy(s, true)).toBeNull();
    }
  });
  test("default: the question and 알림 허용하기", () => {
    expect(deviceCopy("default", false)).toEqual({ title: DEVICE_DEFAULT_TITLE, body: DEVICE_DEFAULT_BODY, ask: true, result: false });
  });
  test("denied: how to allow it again, no button", () => {
    expect(deviceCopy("denied", false)).toEqual({ title: DEVICE_DENIED_TITLE, body: DEVICE_DENIED_BODY, ask: false, result: false });
  });
  test("unsupported: an iOS tab is told about the home screen, any other browser is not", () => {
    expect(deviceCopy("unsupported", true)).toEqual({ title: DEVICE_UNSUPPORTED_TITLE, body: DEVICE_IOS_TAB_BODY, ask: false, result: false });
    expect(deviceCopy("unsupported", false)).toEqual({ title: DEVICE_UNSUPPORTED_TITLE, body: DEVICE_UNSUPPORTED_BODY, ask: false, result: false });
  });
  test("invalid and error: results, said as a status, no button; invalid's body is the unsupported card's sentence", () => {
    expect(deviceCopy("invalid", true)).toEqual({ title: DEVICE_INVALID_TITLE, body: DEVICE_UNSUPPORTED_BODY, ask: false, result: true });
    expect(deviceCopy("error", false)).toEqual({ title: DEVICE_ERROR_TITLE, body: DEVICE_ERROR_BODY, ask: false, result: true });
  });
});

describe("switchesLocked", () => {
  test("locked while the key is asked and while the card asks; free otherwise", () => {
    const all: DeviceState[] = ["checking", "unsupported", "quiet", "default", "denied", "granted", "invalid", "error"];
    expect(all.filter(switchesLocked)).toEqual(["checking", "default"]);
  });
});

function fake(o: { supported?: boolean; perm?: NotificationPermission; key?: boolean; answer?: NotificationPermission | "throw" | "none"; state?: PushState } = {}) {
  const calls = { key: 0, request: 0, sync: 0 };
  const deps: DeviceDeps = {
    supported: () => o.supported ?? true,
    permission: () => o.perm ?? "default",
    keyGiven: async () => (calls.key++, o.key ?? true),
    request: async () => {
      calls.request++;
      if (o.answer === "throw") throw new Error("no promise form");
      return (o.answer === "none" ? undefined : (o.answer ?? "granted")) as NotificationPermission;
    },
    sync: async () => (calls.sync++, o.state ?? "subscribed"),
  };
  return { deps, calls };
}

describe("deviceAtOnce / readDevice: supported() first, the key only when a card could ask or say denied", () => {
  test("no Web Push: unsupported at once, whatever the server", async () => {
    const f = fake({ supported: false, key: false });
    expect(deviceAtOnce(f.deps)).toBe("unsupported");
    expect(await readDevice(f.deps)).toBe("unsupported");
    expect(f.calls.key).toBe(0);
  });
  test("granted: granted at once, no key asked", async () => {
    const f = fake({ perm: "granted" });
    expect(deviceAtOnce(f.deps)).toBe("granted");
    expect(await readDevice(f.deps)).toBe("granted");
    expect(f.calls.key).toBe(0);
  });
  test("default or denied: checking at once, then the permission with the key, quiet without it", async () => {
    for (const perm of ["default", "denied"] as const) {
      expect(deviceAtOnce(fake({ perm }).deps)).toBe("checking");
      expect(await readDevice(fake({ perm }).deps)).toBe(perm);
      const q = fake({ perm, key: false });
      expect(await readDevice(q.deps)).toBe("quiet");
      expect(q.calls.key).toBe(1);
    }
  });
});

describe("afterReread", () => {
  test("a press's result stays while still granted; anything else is the new reading", () => {
    expect(afterReread("invalid", "granted")).toBe("invalid");
    expect(afterReread("error", "granted")).toBe("error");
    expect(afterReread("invalid", "denied")).toBe("denied");
    expect(afterReread("default", "granted")).toBe("granted");
    expect(afterReread("denied", "quiet")).toBe("quiet");
  });
});

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15";
const ANDROID = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

describe("isIosTab", () => {
  test("an iPhone tab, and an iPad that says MacIntel with touch points", () => {
    expect(isIosTab({ ua: IPHONE, platform: "iPhone", maxTouchPoints: 5, standalone: false })).toBe(true);
    expect(isIosTab({ ua: MAC, platform: "MacIntel", maxTouchPoints: 5, standalone: false })).toBe(true);
  });
  test("the home-screen app is not a tab", () => {
    expect(isIosTab({ ua: IPHONE, platform: "iPhone", maxTouchPoints: 5, standalone: true })).toBe(false);
    expect(isIosTab({ ua: MAC, platform: "MacIntel", maxTouchPoints: 5, standalone: true })).toBe(false);
  });
  test("a Mac without touch, Android: not iOS", () => {
    expect(isIosTab({ ua: MAC, platform: "MacIntel", maxTouchPoints: 0, standalone: false })).toBe(false);
    expect(isIosTab({ ua: ANDROID, platform: "Linux armv8l", maxTouchPoints: 5, standalone: false })).toBe(false);
  });
});

describe("askDevice: the prompt, then the subscription", () => {
  test("granted and subscribed, or the server off: granted (no card)", async () => {
    const f = fake();
    expect(await askDevice(f.deps)).toBe("granted");
    expect(f.calls).toEqual({ key: 0, request: 1, sync: 1 });
    expect(await askDevice(fake({ state: "off" }).deps)).toBe("granted");
  });
  test("granted, the server refuses this device: invalid; any other failure: error", async () => {
    expect(await askDevice(fake({ state: "invalid" }).deps)).toBe("invalid");
    for (const state of ["error", "unsupported", "no_permission"] as const) expect(await askDevice(fake({ state }).deps)).toBe("error");
  });
  test("denied or unanswered: that answer, no subscription", async () => {
    for (const answer of ["denied", "default"] as const) {
      const f = fake({ answer });
      expect(await askDevice(f.deps)).toBe(answer);
      expect(f.calls.sync).toBe(0);
    }
  });
  test("an older browser (throws, or returns nothing): the permission as it reads after", async () => {
    expect(await askDevice(fake({ answer: "throw", perm: "denied" }).deps)).toBe("denied");
    const f = fake({ answer: "none", perm: "granted" });
    expect(await askDevice(f.deps)).toBe("granted");
    expect(f.calls.sync).toBe(1);
  });
});
