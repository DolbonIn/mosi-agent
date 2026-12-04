import { afterEach, describe, expect, test } from "bun:test";
import { ApiError } from "../src/api/client";
import { authBlocked, login, resetSession, resetStart, resetVerify, signup } from "../src/api/auth";

/**
 * Opened over http at a LAN address the page is no secure context, so the browser gives no `crypto.subtle` and the
 * device key cannot be made (lead 1754). Every sign-in step then fails at once with DD 1758's sentence, before any
 * server call; an error that is not the server's reaches the form as a Korean line, never as its English message.
 */

const BLOCKED = {
  login: "이 주소에서는 로그인할 수 없어요. https로 시작하는 주소로 열어 주세요.",
  signup: "이 주소에서는 모시를 만들 수 없어요. https로 시작하는 주소로 열어 주세요.",
  reset: "이 주소에서는 비밀번호를 바꿀 수 없어요. https로 시작하는 주소로 열어 주세요.",
};

const realFetch = globalThis.fetch;
const realCrypto = globalThis.crypto;
afterEach(() => {
  globalThis.fetch = realFetch;
  globalThis.crypto = realCrypto;
  delete (globalThis as { isSecureContext?: boolean }).isSecureContext;
  resetSession();
});

function countFetch(answer: (url: string) => Response = () => new Response("{}", { status: 500 })): string[] {
  const urls: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    urls.push(String(input));
    return answer(String(input));
  }) as unknown as typeof fetch;
  return urls;
}
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "Content-Type": "application/json" } });

/** each step with its call, and the sentence its first button shows */
const STEPS: [string, () => Promise<unknown>, string][] = [
  ["login", () => login("haneul", "password1"), BLOCKED.login],
  ["signup", () => signup({ handle: "haneul", password: "password1", displayName: "이하늘", agentName: "모시" }), BLOCKED.signup],
  ["resetStart", () => resetStart("haneul"), BLOCKED.reset],
  ["resetVerify", () => resetVerify("haneul", "123456", "password2"), BLOCKED.reset],
];

/** the step's rejection: a step never throws on the call itself (a caller may chain .catch), it returns a rejected promise */
async function failure(run: () => Promise<unknown>): Promise<ApiError> {
  const pending = run();
  expect(pending).toBeInstanceOf(Promise);
  try {
    await pending;
  } catch (e) {
    if (e instanceof ApiError) return e;
    throw new Error(`not an ApiError: ${String(e)}`);
  }
  throw new Error("did not fail");
}

describe("no secure context: every step stops before the server (lead 1754, DD 1758)", () => {
  test("a page that is not a secure context (isSecureContext false): the step's sentence, no fetch", async () => {
    Object.defineProperty(globalThis, "isSecureContext", { value: false, configurable: true });
    const urls = countFetch();
    for (const [name, run, sentence] of STEPS) {
      const e = await failure(run);
      expect([name, e.code, e.message]).toEqual([name, "insecure_context", sentence]);
      expect(e.status).toBe(0);
    }
    expect(urls).toEqual([]);
  });

  test("no crypto.subtle (the device key cannot be made): the same sentences, no fetch", async () => {
    globalThis.crypto = { getRandomValues: <T extends ArrayBufferView | null>(a: T) => realCrypto.getRandomValues(a) } as Crypto;
    const urls = countFetch();
    for (const [name, run, sentence] of STEPS) {
      const e = await failure(run);
      expect([name, e.code, e.message]).toEqual([name, "insecure_context", sentence]);
    }
    expect(urls).toEqual([]);
  });

  test("authBlocked: null in a secure context with subtle, the step's sentence otherwise (the form asks it before going on)", () => {
    // Bun has no isSecureContext (undefined): not blocked, so tests and harnesses still sign in (screens-chat 1939)
    expect((globalThis as { isSecureContext?: boolean }).isSecureContext).toBeUndefined();
    expect([authBlocked("login"), authBlocked("signup"), authBlocked("reset")]).toEqual([null, null, null]);
    Object.defineProperty(globalThis, "isSecureContext", { value: true, configurable: true });
    expect(authBlocked("signup")).toBeNull();
    Object.defineProperty(globalThis, "isSecureContext", { value: false, configurable: true });
    expect([authBlocked("login"), authBlocked("signup"), authBlocked("reset")]).toEqual([BLOCKED.login, BLOCKED.signup, BLOCKED.reset]);
    delete (globalThis as { isSecureContext?: boolean }).isSecureContext;
    globalThis.crypto = { getRandomValues: <T extends ArrayBufferView | null>(a: T) => realCrypto.getRandomValues(a) } as Crypto;
    expect(authBlocked("signup")).toBe(BLOCKED.signup);
    // a subtle without generateKey cannot make the device key either
    globalThis.crypto = { getRandomValues: <T extends ArrayBufferView | null>(a: T) => realCrypto.getRandomValues(a), subtle: {} } as Crypto;
    expect(authBlocked("login")).toBe(BLOCKED.login);
  });
});

describe("in a secure context the steps go to the server, and its errors reach the form as they are", () => {
  test("each step calls its route once; the server's ApiError (Korean message) comes back unchanged", async () => {
    const urls = countFetch(() => json({ error: "invalid_credentials", message: "아이디 또는 비밀번호가 맞지 않아요" }, 401));
    for (const [name, run] of STEPS) {
      const e = await failure(run);
      expect([name, e.code, e.message]).toEqual([name, "invalid_credentials", "아이디 또는 비밀번호가 맞지 않아요"]);
    }
    expect(urls.map((u) => new URL(u, "http://x").pathname)).toEqual(["/api/auth/login", "/api/auth/signup", "/api/auth/reset/start", "/api/auth/reset/verify"]);
  });

  test("an error that is not the server's (a TypeError after the answer) becomes the step's Korean line", async () => {
    // a 200 without a session: applying it throws a TypeError, whose English message must not reach the form
    countFetch(() => json({ token: "tok_synthetic", session: null }));
    const lines = {
      login: "로그인하지 못했어요. 잠시 후 다시 시도해 주세요.",
      signup: "모시를 만들지 못했어요. 잠시 후 다시 시도해 주세요.",
      resetVerify: "비밀번호를 바꾸지 못했어요. 잠시 후 다시 시도해 주세요.",
    };
    for (const [name, run] of STEPS.filter(([n]) => n !== "resetStart")) {
      const e = await failure(run);
      expect([name, e.code, e.message]).toEqual([name, "client_error", lines[name as keyof typeof lines]]);
      expect(e.message).not.toMatch(/[A-Za-z]{3}/);
    }
  });
});
