import type { DeviceRegistration, SessionBootstrap, SignupRequest } from "@pickle/protocol";
import { getOrCreateDeviceKey } from "@pickle/vault/client";
import { ApiError, setToken } from "./client";
import * as ep from "./endpoints";
import { connectEvents } from "./events";
import { applySession, applyUi } from "./store";

/**
 * Auth: token in localStorage "pickle.token" (in-memory in private mode), device registration with the
 * non-extractable ECDSA P-256 key from @pickle/vault/client (used later to sign approvals).
 */
export { clearToken, getToken, setToken } from "./client";
export { logout, resetSession } from "./store";

/** the sentence each first button shows where this page cannot sign in (DD 1758): why the step cannot be done here, then
 *  the one thing to do, which the person can check in the address bar */
const BLOCKED = {
  login: "이 주소에서는 로그인할 수 없어요. https로 시작하는 주소로 열어 주세요.",
  signup: "이 주소에서는 모시를 만들 수 없어요. https로 시작하는 주소로 열어 주세요.",
  reset: "이 주소에서는 비밀번호를 바꿀 수 없어요. https로 시작하는 주소로 열어 주세요.",
} as const;
export type AuthStep = keyof typeof BLOCKED;

/** what an error that is not the server's (a TypeError on the way) says instead of its English message (DD 1758) */
const FAILED = {
  login: "로그인하지 못했어요. 잠시 후 다시 시도해 주세요.",
  signup: "모시를 만들지 못했어요. 잠시 후 다시 시도해 주세요.",
  reset: "비밀번호를 바꾸지 못했어요. 잠시 후 다시 시도해 주세요.",
} as const;

/**
 * null where this page can sign in; elsewhere `step`'s sentence. The device key needs WebCrypto's `crypto.subtle`,
 * which a browser gives only in a secure context (https, localhost): opened over http at a LAN address, the page has
 * none (lead 1754). Asked before any server call, so the form fails at once like a field check.
 */
export function authBlocked(step: AuthStep): string | null {
  // `=== false`: Bun (tests, harnesses) has no isSecureContext at all, and is not blocked (screens-chat 1939)
  return globalThis.isSecureContext === false || typeof globalThis.crypto?.subtle?.generateKey !== "function" ? BLOCKED[step] : null;
}

function guard(step: AuthStep) {
  const blocked = authBlocked(step);
  if (blocked) throw new ApiError(0, "insecure_context", blocked);
}

/** `run`'s ApiError as it is; anything else as `step`'s Korean line, so no English message reaches the form */
async function korean<T>(step: AuthStep, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    throw e instanceof ApiError ? e : new ApiError(0, "client_error", FAILED[step]);
  }
}

/** "iPhone Safari", "Android Chrome", "Mac Chrome", "iPhone 카카오톡" … */
export function deviceLabel(ua: string = typeof navigator !== "undefined" ? navigator.userAgent : ""): string {
  const touchMac = typeof navigator !== "undefined" && /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
  const device = /iPhone/.test(ua)
    ? "iPhone"
    : /iPad/.test(ua) || touchMac
      ? "iPad"
      : /Android/.test(ua)
        ? "Android"
        : /Macintosh|Mac OS X/.test(ua)
          ? "Mac"
          : /Windows/.test(ua)
            ? "Windows"
            : /CrOS/.test(ua)
              ? "Chromebook"
              : /Linux/.test(ua)
                ? "Linux"
                : "웹";
  const app = /KAKAOTALK/i.test(ua)
    ? "카카오톡"
    : /NAVER\(inapp/i.test(ua)
      ? "네이버"
      : /Instagram/i.test(ua)
        ? "인스타그램"
        : /SamsungBrowser/.test(ua)
          ? "Samsung Internet"
          : /Edg\//.test(ua)
            ? "Edge"
            : /Whale\//.test(ua)
              ? "Whale"
              : /Firefox|FxiOS/.test(ua)
                ? "Firefox"
                : /CriOS|Chrome\//.test(ua)
                  ? "Chrome"
                  : /Safari\//.test(ua)
                    ? "Safari"
                    : "브라우저";
  return `${device} ${app}`;
}

/** This device's registration (id + public signing JWK). The private key never leaves IndexedDB. */
export async function deviceRegistration(): Promise<DeviceRegistration> {
  const key = await getOrCreateDeviceKey();
  return { id: key.id, label: deviceLabel(), signingKey: key.publicJwk };
}

function afterAuth(token: string, session: SessionBootstrap): SessionBootstrap {
  setToken(token);
  applySession(session);
  ep.uiDefinitions()
    .then(applyUi)
    .catch(() => {});
  connectEvents();
  return session;
}

/** Create the account + agent. Throws ApiError (Korean message) on failure; the form keeps its input. */
export async function signup(req: Omit<SignupRequest, "device">): Promise<SessionBootstrap> {
  guard("signup");
  return korean("signup", async () => {
    const device = await deviceRegistration();
    const res = await ep.signup({ ...req, device });
    return afterAuth(res.token, res.session);
  });
}

export async function login(handle: string, password: string): Promise<SessionBootstrap> {
  guard("login");
  return korean("login", async () => {
    const device = await deviceRegistration();
    const res = await ep.login({ handle, password, device });
    return afterAuth(res.token, res.session);
  });
}

/** password reset, step 1: the server sends a code to the account's verified phone (409 no_verified_phone otherwise).
 *  Blocked where step 2 could not sign in, before the call is placed (DD 1758). */
export async function resetStart(handle: string) {
  guard("reset");
  return ep.resetStart(handle);
}

/** password reset, step 2: the code and the new password; signs in like login */
export async function resetVerify(handle: string, code: string, password: string): Promise<SessionBootstrap> {
  guard("reset");
  return korean("reset", async () => {
    const device = await deviceRegistration();
    const res = await ep.resetVerify({ handle, code, password, device });
    return afterAuth(res.token, res.session);
  });
}
