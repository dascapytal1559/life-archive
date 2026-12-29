// Credentials stripped from what was said before the word index keeps it (db.ts): a key, token or password pasted into a
// prompt or written into a reply is put back as CREDENTIAL, so neither a search's snippet nor a read hands it to an
// agent, and the index holds none. The conversations' copies keep them as they were; only the index's words go without.
//
// What counts as one:
//
//   by its own shape   a private key's block; providers' keys and tokens (PROVIDERS), webhooks' addresses; a JSON Web
//                      Token; and, last, any unbroken run of 20 characters or more that mixes upper case, lower case and
//                      digits (none of a path, a host or a file's name; a UUID and plain hex do not mix cases)
//   by its place       a bearer token and an Authorization header's, whatever its scheme; a Cookie or Set-Cookie header's
//                      and curl's -b; a URL's password, a token in its user's place, and its key, sig, code and the
//                      like; curl's -u, sshpass's and mysql's -p
//   by its name        the value, of any length, given to a name that ends with, or holds, a word saying it is one
//                      (password, secret, token, api key, STRIPE_KEY, dbPassword, PIN, passkey, recovery code, OTP,
//                      密码, ...): `name=value`, `name: value`, `**Name:** value`, `"name": "value"`, `--name value`, an arrow
//                      or a dash between, a table's cell beside or under it, a line or a block under it; "the password
//                      is value", `password value` and "password's value" where the value is quoted or holds a digit or
//                      a symbol. A quoted value or a fenced block goes whole, and what follows `password:` to its line's
//                      end, as a password may hold spaces
//
// What is not covered: free prose. A password of plain words told with no name beside it ("try correct horse"), one named
// by a word not listed or in another language, spelled out, or split over sentences, is kept: no pattern can tell it
// from what was said. Words that merely name one ("the password is in the vault") stay too. Where a value might be a
// credential or not, it goes: a word lost to a search costs less than a credential handed to an agent.
//
// A change here raises db.ts's RULES, so the index is made again by itself.

/** What a credential is put back as. */
export const CREDENTIAL = "[credential]";

/** A password's own names, whose value may hold spaces; every name that says its value is a credential, whatever comes before it in the same word, and what may follow. */
const PASSWORD = "(?:pass(?:word|wd|phrase|code)s?|seed[_ -]?phrase|(?:recovery|backup)[_ -]?(?:keys?|codes?|phrase)|密[码碼]|口令)";
const NAME = `(?:${PASSWORD}|(?<![A-Za-z])(?:pass|pw|pat|otp|creds?)(?![a-z])|pwd|passkeys?|secrets?|(?:api|access|secret|private|encryption|signing)[_ -]?keys?|[_-]keys?|token|(?:2fa|mfa|one[- ]time)[_ -]?(?:code|password))\\d*(?:[_-][A-Za-z0-9]{1,40}){0,3}`;
/** Bold or italic marks, and what ends a name that was quoted. */
const MARKS = "[*_]{0,3}";
const END = `${MARKS}\\\\*["'\`]?${MARKS}`;
/** What gives a name its value; and, before `value`, whatever opens it. */
const gives = (sign: string) => `${END}\\s*(?:${sign})${MARKS}\\s*${MARKS}`;
const SIGN = "=>|:=|=+|:|：";
const given = (name: string) => `(?:${name}${gives(SIGN)}|--[\\w-]{0,40}?${name}[ \\t]+)`;
/** Not a value: one already put back, or one that opens with a quote or a block's mark (their own shapes). */
const OPEN = `(?!\\\\*["'\`]|[*_]|[|>][-+]?[ \\t]*\\n|\\[credential\\])`;
/** A value's characters when it is not quoted, but for the punctuation after it; and to its line's end. */
const AFTER = "[,;.)\\]}\"'`\\\\*_|。，]{0,8}";
const BARE = `\\S+?(?=${AFTER}(?:\\s|$))`;
const LINE = `(?=\\S)[^\\n]+?(?=${AFTER}[ \\t]*(?:\\n|$))`;
const QUOTE = "(?<quote>\\\\*(?:[\"']|`{1,2}(?!`)))";
const QUOTED = "(?!\\k<quote>|\\[credential\\])(?<secret>(?:\\\\.|[^\\n])+?)(?=\\k<quote>|\\n|$)";
const FENCE = "(?<fence>```|\"\"\"|''')(?:[\\w-]*\\n)?";
/** A value that tells itself: a digit or a symbol in it, or a hyphen and a capital, four characters or more. */
const TELLING = `(?=\\S*[\\d!@#$%^&+=]|\\S*[A-Z]\\S*-|\\S*-\\S*[A-Z])\\S{4,}?(?=${AFTER}(?:\\s|$))`;
/** One that tells itself with no word before it but its name: letters, and a digit or a symbol, six characters or more. */
const STRONG = `(?=\\S*[A-Za-z])(?=\\S*[\\d!@#$%^&+=])[^\\s:]{6,}?(?=${AFTER}(?:\\s|$))`;
const IS = `${END}(?:['’]s\\s+|\\s+(?:is|was|to)(?:\\s+now)?:?\\s+|\\s*(?:是|为|為)\\s*)`;
const PIN = "(?:(?<![A-Za-z0-9])(?:pin|Pin|PIN)|(?<=[a-z0-9])Pin)(?:[_ -]?[Cc][Oo][Dd][Ee])?";

const PROVIDERS = [
  "sk-ant-[A-Za-z0-9_-]{8,}", "sk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{20,}", "gh[pousr]_[A-Za-z0-9]{20,}", "github_pat_[A-Za-z0-9_]{20,}", "glpat-[A-Za-z0-9_-]{16,}",
  "xox[abeposr]-[A-Za-z0-9-]{10,}", "xapp-[A-Za-z0-9-]{10,}", "(?:AKIA|ASIA)[A-Z0-9]{16}", "AIza[0-9A-Za-z_-]{30,}", "GOCSPX-[A-Za-z0-9_-]{16,}", "ya29\\.[A-Za-z0-9_-]{16,}", "1//[A-Za-z0-9_-]{20,}",
  "[sr]k_(?:live|test)_[A-Za-z0-9]{16,}", "xai-[A-Za-z0-9]{20,}", "gsk_[A-Za-z0-9]{20,}", "tskey-[a-z]{2,10}-[A-Za-z0-9-]{10,}", "AGE-SECRET-KEY-1[A-Z0-9]{20,}", "la_mcp_[A-Za-z0-9]{16,}",
  "npm_[A-Za-z0-9]{30,}", "hf_[A-Za-z0-9]{30,}", "[0-9]{8,10}:[A-Za-z0-9_-]{35}", "[MNO][A-Za-z0-9_-]{23,27}\\.[A-Za-z0-9_-]{6}\\.[A-Za-z0-9_-]{27,60}",
  "SG\\.[A-Za-z0-9_-]{16,}\\.[A-Za-z0-9_-]{16,}", "whsec_[A-Za-z0-9+/=]{16,}", "re_[A-Za-z0-9]{6,12}_[A-Za-z0-9]{16,}", "dop_v1_[a-f0-9]{32,}",
  "https://hooks\\.slack\\.com/(?:services|workflows|triggers)/[\\w/-]{10,}", "https://(?:\\w+\\.)?discord(?:app)?\\.com/api/webhooks/\\d+/[\\w-]{10,}",
];

/** Each shape, and what of a match is the credential (the whole match, or the group named `secret`). */
const SHAPES: readonly RegExp[] = [
  /-----BEGIN [A-Z ]{0,40}PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END [A-Z ]{0,40}PRIVATE KEY(?: BLOCK)?-----|$)/g,
  new RegExp(`\\b(?:${PROVIDERS.join("|")})\\b`, "g"),
  /\beyJ[A-Za-z0-9_-]{8,4000}\.eyJ[A-Za-z0-9_-]{8,4000}\.[A-Za-z0-9_-]{8,}/g,
  new RegExp(`(?<lead>\\bauthorization${gives("=|:")}(?:\\\\*["'\`])?(?:[a-z][\\w-]{0,40}[ \\t]+)?)(?<secret>(?!\\\\*["'\`]|[*_]|\\[credential\\]|[a-z][\\w-]{0,40}[ \\t]+\\[credential)${BARE})`, "gi"),
  /\b(?<lead>bearer\s+)(?<secret>[A-Za-z0-9._~+/=-]{16,})/gi,
  /(?<lead>\b(?:set-)?cookie\\*["'`]?\s*:\s*\\*["'`]?)(?<secret>[^\s"'`][^\n"'`=]{0,200}=[^\n"'`]+)/gi,
  /(?<lead>\bcurl\b(?:[^\n\\]|\\\n?){0,400}?\s(?:-b|--cookie)[ =]*["']?)(?<secret>[^\s"'=]{1,100}=[^\n"']+?)(?=["'\n]|\s-|$)/g,
  /(?<lead>:\/\/[^\s/:@]{0,200}:)(?<secret>(?!\d{1,5}[/?#])[^\s"<>]{1,400})(?=@)/g,
  /(?<lead>:\/\/)(?<secret>[^\s/:@"<>]{16,400})(?=@)/g,
  /(?<lead>[?&](?:key|sig|signature|code|auth|sid|session|pwd)=)(?<secret>[^\s&#"'<>`)\]]{4,})/gi,
  /(?<lead>\bcurl\b(?:[^\n\\]|\\\n?){0,400}?\s(?:-u|--user)[ =]*["']?[^\s:"']{1,200}:)(?<secret>[^\s"']+)/g,
  /(?<lead>\bsshpass\s+-p\s*["']?)(?<secret>[^\s"']+)/g,
  /(?<lead>\bmysql\w{0,10}\b[^\n]{0,300}?\s-p["']?)(?<secret>[^\s"']+)/g,
  new RegExp(`(?<lead>${given(NAME)}${FENCE})(?<secret>[\\s\\S]+?)(?=\\s*\\k<fence>|$)`, "gi"),
  new RegExp(`(?<lead>${given(NAME)}[|>][-+]?[ \\t]*\\n)(?<secret>(?:[ \\t]+\\S[^\\n]*(?:\\n|$))+)`, "gi"),
  new RegExp(`(?<lead>${given(NAME)}${QUOTE})${QUOTED}`, "gi"),
  new RegExp(`(?<lead>${NAME}${IS}${QUOTE})${QUOTED}`, "gi"),
  new RegExp(`(?<lead>${NAME}\\s+(?<quote>\`{1,2}(?!\`)))${QUOTED}`, "gi"),
  new RegExp(`(?<lead>${PASSWORD}\\d*(?:[_-][A-Za-z0-9]{1,40}){0,3}(?:${gives(":|：")}|${END}\\s+(?:is|was)(?:\\s+now)?:\\s+))${OPEN}(?<secret>${LINE})`, "gi"),
  new RegExp(`(?<lead>${given(NAME)})${OPEN}(?<secret>${BARE})`, "gi"),
  new RegExp(`(?<lead>(?<=[a-z])Keys?\\d*${gives(SIGN)}${QUOTE})${QUOTED}`, "g"),
  new RegExp(`(?<lead>(?<=[a-z])Keys?\\d*${gives(SIGN)})${OPEN}(?<secret>${BARE})`, "g"),
  new RegExp(`(?<lead>\\btokens${gives(SIGN)}(?:\\\\*["'\`])?)${OPEN}(?<secret>(?=\\S*\\d)(?=\\S*[a-z])${BARE})`, "gi"),
  new RegExp(`(?<lead>${NAME}(?:${IS}|${END}\\s*(?:->|→|–|—|\\s-)\\s+))${OPEN}(?<secret>${TELLING})`, "gi"),
  new RegExp(`(?<lead>${NAME}${END}[ \\t]+)${OPEN}(?<secret>${STRONG})`, "gi"),
  new RegExp(`(?<lead>(?:^|\\n)[#>\\s*_\`-]{0,12}(?:[\\w.]{1,40} ){0,5}${NAME}[*_\`]{0,4}[ \\t]*\\n\\s{0,8}[*_\`-]{0,4}[ \\t]?)${OPEN}(?<secret>[^\\s\`]+)(?=[*_\`]{0,4}[ \\t]*(?:\\n|$))`, "gi"),
  new RegExp(`(?<lead>${PIN}(?:${gives("=+|:|->|→|–|—|\\s-")}|${IS}|\\s+)\\\\*["'\`]?)(?<secret>\\d{4,12})\\b`, "g"),
  /(?<![A-Za-z0-9_+/.~\\-])(?=[A-Za-z0-9_+-]*[A-Z])(?=[A-Za-z0-9_+-]*[a-z])(?=[A-Za-z0-9_+-]*\d)[A-Za-z0-9_+-]{20,}={0,2}(?![A-Za-z0-9_+-]|[/\\]|\.\w)/g,
];

/** A table's cell that holds a name alone. */
const CELL = new RegExp(`^[\\s*_\`]*(?:[\\w.]+[ _.-]){0,5}(?:${NAME}|pin)[\\s*_\`]*$`, "i");

/** `text` with the cells of its tables that a name heads, or stands beside, put back as CREDENTIAL. */
function stripTables(text: string): string {
  if (!text.includes("|")) return text;
  const lines = text.split("\n");
  let named: number[] = [];
  return lines.map((line, n) => {
    if (!/^\s*\|/.test(line)) {
      named = [];
      return line;
    }
    const cells = line.split("|");
    const rule = (at: string | undefined) => at !== undefined && /^\s*\|[\s:|-]+$/.test(at);
    if (rule(line)) return line;
    if (rule(lines[n + 1])) {
      named = cells.flatMap((cell, i) => (CELL.test(cell) ? [i] : []));
      return line;
    }
    return cells.map((cell, i) => (cell.trim() !== "" && (named.includes(i) || (i > 1 && CELL.test(cells[i - 1]!))) ? ` ${CREDENTIAL} ` : cell)).join("|");
  }).join("\n");
}

/** `text` with every credential in it put back as CREDENTIAL. */
export function stripCredentials(text: string): string {
  let out = stripTables(text);
  for (const shape of SHAPES) {
    out = out.replace(shape, (...match) => {
      const groups = match.at(-1) as { lead?: string; secret?: string } | undefined;
      return typeof groups === "object" && groups?.secret !== undefined ? `${groups.lead ?? ""}${CREDENTIAL}` : CREDENTIAL;
    });
  }
  return out;
}
