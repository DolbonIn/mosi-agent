/**
 * snap-x-search (DD 1051 5, 원문 E2): the X accounts whose posts the server may keep and a deck may show. Institutions'
 * official accounts only — E2's ① registered news outlets, ③ governments, central banks and regulators, ④ listed
 * companies' official and IR accounts, ⑤ exchanges, banks and asset managers. No person's account (a reporter, an
 * analyst, an executive: ② and ⑥ wait for the person's OK and would show only as their outlet).
 *
 * - `handle`: as X writes it; a result's handle must be the same but for case (a look-alike is not it)
 * - `name`: what the deck shows (`X · Reuters`): the institution, never a person
 * - `evidence`: the institution's own official page that links this handle (x.com itself is never opened); an
 *   institution whose official pages link no X account is not in the table
 */
export interface XAccount {
  handle: string;
  name: string;
  group: 1 | 3 | 4 | 5;
  evidence: string;
}

/**
 * the table (agent-runtime 1103 4, team-lead 1112 2-3): each handle as its institution's own page links it, read on
 * 12-02 with at most two GETs per institution (26 in all; the default User-Agent, one at a time). Left out: Reuters
 * (401), FT, Bloomberg, WSJ, CNBC, AP and TSMC (403: that host stopped), the FSS and Nasdaq (no answer), Microsoft, SK
 * hynix and KRX (no X link on the pages read), BLS (403 before). A person's account the pages link (an official's) is not
 * in it.
 */
export const X_ACCOUNTS: readonly XAccount[] = [
  { handle: "YonhapNews", name: "연합뉴스", group: 1, evidence: "https://en.yna.co.kr/" },
  { handle: "USTreasury", name: "미 재무부", group: 3, evidence: "https://home.treasury.gov/" },
  { handle: "federalreserve", name: "연준", group: 3, evidence: "https://www.federalreserve.gov/" },
  { handle: "BIS_org", name: "BIS", group: 3, evidence: "https://www.bis.org/" },
  { handle: "bok_hub", name: "한국은행", group: 3, evidence: "https://www.bok.or.kr/eng/main/main.do" },
  { handle: "nvidia", name: "NVIDIA", group: 4, evidence: "https://www.nvidia.com/en-us/" },
  { handle: "samsung", name: "삼성전자", group: 4, evidence: "https://news.samsung.com/global/" },
  { handle: "samsungnewsroom", name: "삼성전자", group: 4, evidence: "https://news.samsung.com/global/" },
  { handle: "nyse", name: "NYSE", group: 5, evidence: "https://www.nyse.com/index" },
  { handle: "goldmansachs", name: "Goldman Sachs", group: 5, evidence: "https://www.goldmansachs.com/" },
  { handle: "morganstanley", name: "Morgan Stanley", group: 5, evidence: "https://www.morganstanley.com/" },
];
