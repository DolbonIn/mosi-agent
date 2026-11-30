import { useEffect, useState } from "react";
import { getOrCreateDeviceKey } from "@pickle/vault/client";

let known: boolean | null = null;

/** signing needs WebCrypto, which a page outside a secure context (http on a LAN address) does not have even with a
 * key kept in IndexedDB */
const canSign = () => typeof globalThis.crypto?.subtle?.sign === "function";

/**
 * Whether this device has no device key to sign the real-order sheet with (DD 2042-b §5): the key the approvals use
 * (`@pickle/vault`, made at sign-in), missing where IndexedDB or WebCrypto is not there. null while it is being found
 * out; once known it stays for the app's life.
 */
export function useDeviceKeyless(): boolean | null {
  const [keyless, setKeyless] = useState(known);
  useEffect(() => {
    if (known !== null) return;
    let live = true;
    void (canSign() ? getOrCreateDeviceKey() : Promise.reject(new Error("no WebCrypto")))
      .then(
        () => false,
        () => true,
      )
      .then((v) => {
        known = v;
        if (live) setKeyless(v);
      });
    return () => {
      live = false;
    };
  }, []);
  return keyless;
}
