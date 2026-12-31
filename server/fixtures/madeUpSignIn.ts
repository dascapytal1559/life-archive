// A made-up website's sign-in pages, served on this machine alone, for the tests that run the sign-in loop in a real
// browser (server/siteHost/remote/signInBrowser.test.ts). Each shape is copied, in structure, from what a real site was
// recorded to show (December 2026): the same boxes, marks, switched-off states and send controls, with made-up words.
// When a real sign-in next surprises the bridge, its recorded shape becomes one more shape here.
//
// A page is its address's query:
//
//   shape     two-screens    a username alone, then the password (X's): the first screen has a see-through, inert
//                            password box laid over the username's; its Continue is no button until something is typed;
//                            sending switches every box off while the site checks; the password screen shows the
//                            username again, greyed out and switched off, beside the password box
//             together       a username and a password in one form, and an email box of another form beside it
//             password-only  a password box alone, in a form
//             dialog         a page with boxes of its own, and over it a dialog asking for the password again, its box
//                            in no form: Enter sends nothing, the dialog's Continue button does (Meta's)
//             pin            a dialog with no name, headed "Enter your PIN to restore your chats", whose one box is
//                            see-through over the six circles it shows, and sends itself at its sixth digit (Messenger's)
//             pin-row        the same dialog with six one-digit boxes
//             framed         the sign-in form inside a frame
//             sign-up        a form that asks for a new password
//             stop           what `stop` names, with no sign-in before it
//             html           the page `html` gives, which keeps its boxes whatever is sent, and says which of its
//                            buttons a mouse pressed
//   draw      the milliseconds before the form is drawn (30)
//   check     the milliseconds the site takes over each thing sent (60)
//   wrong     1: the password (or PIN) is refused once, and asked for again with the site's words
//   reject    1: the username is refused: the same screen again, saying so, with the username in its words
//   progress  1: sending leaves every box on and says "Signing in…" in an alert while the site checks (two-screens,
//             password-only); the next screen takes it away
//   again     1: a second username screen before the password; email: one that takes an email address alone
//   code      after-username or after-password: a code is asked for then
//   stop      what the site asks of its owner once the password is taken, each clearing to the site's home (`cleared`):
//             code        a code: 482913 alone is right, any other is refused with the site's words
//             framed-code the same, its box in a frame from another site
//             approve     a tap in the site's own app (`approve`)
//             puzzle      a piece dragged to its gap by the mouse alone; left short of it, it goes back
//             check       "Was this you?", answered by a button
//   block     1: the form holds a required tick box, so the browser sends nothing
//   selfsend  0: the PIN's box does not send itself; Enter does
//   covered   1: the PIN's see-through box lies under the circles, where no click reaches it
//   steal     1: the password screen moves the focus to another box as its password box is typed into; keydown: as
//             its password box gets any key but Enter (a widget that takes the keys typed)
//   then      an address the page moves on to after `draw`, drawing nothing itself
//   home      boxes: the page the site moves on to has an email box of its own
//   decoy     offscreen (with together): a username box laid out far off the left of the page, opaque and with nothing
//             to hide it from a reader, a trap for robots; the form's own email box then carries no autocomplete
//
// What the site was sent (which thing, and its value) is kept for the test to read: `received`. Made-up values only.

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

/** One thing the made-up site was sent. */
export interface Received {
  readonly what: "username" | "password" | "code" | "pin" | "pressed" | "cleared";
  readonly value: string;
}

export interface MadeUpSite {
  /** Its origin: http://127.0.0.1:<port>. */
  readonly origin: string;
  /** The address of a sign-in page of `query` ("shape=two-screens&wrong=1"). */
  readonly page: (query: string) => string;
  /** The sign-in approved in the site's own app: a page that waits for it moves on. */
  readonly approve: () => void;
  /** What it was sent since the last call, in order. */
  readonly received: () => Received[];
  readonly close: () => Promise<void>;
}

/** The sign-in page's own script: it draws the shape its query names. */
const SCRIPT = String.raw`
const q = Object.fromEntries(new URLSearchParams(location.search));
const root = document.getElementById('root');
const send = (what, value) => fetch('/received', { method: 'POST', body: JSON.stringify({ what, value }) });
const after = (ms, then) => setTimeout(then, Number(ms));
const check = () => Number(q.check ?? 60);
const say = (words) => { let a = document.getElementById('toast'); if (!a) { a = document.createElement('div'); a.id = 'toast'; a.setAttribute('role', 'alert'); document.body.append(a); } a.textContent = words; };
const done = () => { location.href = '/home' + (q.home ? '?show=' + q.home : ''); };
const working = (form) => (q.progress ? say('Signing in…') : busy(form));
const busy = (form) => { for (const box of form.querySelectorAll('input')) box.disabled = true; const go = form.querySelector('#go'); if (go) go.outerHTML = '<button id="go" type="submit" aria-label="Loading" disabled>...</button>'; };
// The send control is no button until something is typed, as X's is.
const control = (form) => { const any = [...form.querySelectorAll('input:not([inert]):not([disabled])')].some((box) => box.value); const old = form.querySelector('#go'); const el = document.createElement(any ? 'button' : 'p'); el.id = 'go'; if (any) el.type = 'submit'; el.textContent = 'Continue'; old ? old.replaceWith(el) : form.append(el); };
const tick = () => (q.block ? '<label><input type="checkbox" required> I agree</label>' : '');

function usernameScreen(label, refused, type) {
  history.replaceState(null, '', '/i/jf/onboarding/web' + location.search);
  if (q.progress) document.getElementById('toast')?.remove();
  root.innerHTML = '<div role="dialog" aria-label="Log in to Made-up"><form id="f"><p>See what is happening</p><button type="button">Continue with phone</button>'
    + '<label class="field"><span>' + label + '</span><input type="' + (type ?? 'text') + '" name="username_or_email" id="u" autocomplete="username webauthn" aria-label="' + label + '">'
    + '<input type="password" name="password" inert class="over"></label></form></div>';
  const form = document.getElementById('f');
  if (refused) say(refused);
  control(form); form.oninput = () => control(form);
  form.onsubmit = (event) => {
    event.preventDefault();
    const value = document.getElementById('u').value;
    send('username', value); working(form);
    after(check(), () => {
      if (q.reject) { for (const box of form.querySelectorAll('input')) box.disabled = false; control(form); say('Sorry, we could not find the account ' + value + '.'); return; }
      if (q.again && !window.askedAgain) { window.askedAgain = true; q.again === 'email' ? usernameScreen('Email', null, 'email') : usernameScreen('Phone or username'); return; }
      if (q.code === 'after-username') return codeScreen();
      passwordScreen(value);
    });
  };
}

function passwordScreen(username, refused) {
  if (q.progress) document.getElementById('toast')?.remove();
  root.innerHTML = '<div role="dialog" aria-label="Log in to Made-up"><form id="f"><p>Log in</p>'
    + (username === null ? '' : '<label class="field grey"><span>Username</span><input type="text" name="username" id="un" autocomplete="username" disabled aria-label="Username"></label>')
    + '<label class="field"><span>Password</span><input type="password" name="password" id="pw" autocomplete="current-password" required aria-label="Password"><button type="button" aria-label="Show password">o</button></label>'
    + '<button type="button">Forgot password?</button>' + tick() + (q.steal ? '<label class="field"><span>Notes</span><input type="text" id="notes" aria-label="Notes"></label>' : '') + '</form></div>';
  const form = document.getElementById('f');
  if (username !== null) document.getElementById('un').value = username;
  if (q.steal === '1') document.getElementById('pw').addEventListener('input', () => document.getElementById('notes').focus());
  if (q.steal === 'keydown') document.getElementById('pw').addEventListener('keydown', (event) => { if (event.key !== 'Enter') document.getElementById('notes').focus(); });
  if (refused) say(refused);
  control(form); form.oninput = () => control(form);
  form.onsubmit = (event) => {
    event.preventDefault();
    send('password', document.getElementById('pw').value); working(form);
    after(check(), () => {
      if (q.wrong && !window.refusedOnce) { window.refusedOnce = true; passwordScreen(username, 'Wrong password.'); return; }
      if (q.code === 'after-password') return codeScreen();
      if (q.stop) return stopScreen();
      done();
    });
  };
}

// The answer read before the page goes on, as a site reads its own: Chrome never says a request ended whose page left with its answer unread.
const cleared = () => { send('cleared', q.stop).then((answer) => answer.text()).then(() => { window.top.location.href = '/home'; }); };

function stopScreen() {
  const dialog = (html) => { root.innerHTML = '<div role="dialog" aria-label="Made-up">' + html + '</div>'; };
  if (q.stop === 'framed-code') {
    const other = location.origin.replace('127.0.0.1', 'localhost');
    dialog('<p>Enter the code we sent to your phone</p><iframe src="' + other + '/i/flow/login?shape=stop&stop=code" width="376" height="190" title="Verification"></iframe>');
  } else if (q.stop === 'code') {
    dialog('<form id="f"><p>We sent a code to your phone</p><label class="field"><span>Verification code</span><input type="text" autocomplete="one-time-code" inputmode="numeric" maxlength="6" aria-label="Verification code"></label><button type="submit">Verify</button></form>');
    const box = document.querySelector('#f input');
    document.getElementById('f').onsubmit = (event) => {
      event.preventDefault();
      send('code', box.value);
      if (box.value === '482913') return after(check(), cleared);
      box.value = ''; say('That code is not right.');
    };
  } else if (q.stop === 'approve') {
    dialog('<h2>Approve this sign-in</h2><p>Open the Made-up app on your phone and tap Approve.</p>');
    const wait = () => fetch('/approved').then((r) => r.json()).then((yes) => (yes ? cleared() : after(200, wait)));
    wait();
  } else if (q.stop === 'check') {
    dialog('<h2>Was this you?</h2><p>Someone signed in from a new device.</p><button type="button">No</button> <button type="button" id="yes">Yes, it was me</button>');
    document.getElementById('yes').onclick = cleared;
  } else {
    dialog('<h2>Drag the slider to complete the puzzle</h2><div class="track"><div class="gap"></div><div class="piece"></div></div>');
    const piece = root.querySelector('.piece');
    let from = null;
    piece.onmousedown = (event) => { event.preventDefault(); from = event.clientX; };
    document.onmousemove = (event) => { if (from !== null) piece.style.left = Math.max(0, Math.min(300, event.clientX - from)) + 'px'; };
    document.onmouseup = () => { if (from === null) return; from = null; if (Math.abs(parseFloat(piece.style.left) - 240) < 12) cleared(); else piece.style.left = '0px'; };
  }
}

function codeScreen() {
  root.innerHTML = '<div role="dialog" aria-label="Log in to Made-up"><form id="f"><p>We sent you a code</p><label class="field"><span>Verification code</span>'
    + '<input type="text" name="challenge_response" autocomplete="one-time-code" inputmode="numeric" maxlength="6" aria-label="Verification code"></label></form></div>';
  document.getElementById('f').onsubmit = (event) => { event.preventDefault(); send('code', document.querySelector('#f input').value); };
}

function together() {
  const decoy = q.decoy === 'offscreen';
  root.innerHTML = '<form id="f">' + (decoy ? '<input type="text" name="trap" class="offscreen" aria-label="Username">' : '')
    + '<label class="field"><span>Email</span><input type="text" name="email"' + (decoy ? '' : ' autocomplete="username"') + ' aria-label="Email"></label>'
    + '<label class="field"><span>Password</span><input type="password" name="password" autocomplete="current-password" aria-label="Password"></label>' + tick() + '<button id="go" type="submit">Log in</button></form>'
    + '<form id="other"><label class="field"><span>Backup email</span><input type="email" name="backup_email" aria-label="Add a backup email"></label></form>';
  const form = document.getElementById('f');
  form.onsubmit = (event) => {
    event.preventDefault();
    send('username', form.querySelector('[name=email]').value); send('password', form.querySelector('[name=password]').value); busy(form);
    after(check(), () => {
      if (q.wrong && !window.refusedOnce) { window.refusedOnce = true; together(); say('The email or password is incorrect.'); return; }
      done();
    });
  };
}

function passwordAgainDialog(refused) {
  if (!document.getElementById('behind')) root.innerHTML = '<div id="behind"><input type="search" aria-label="Search"><form><input type="email" name="contact_email" aria-label="Add an email address"></form></div><div id="layer"></div>';
  const layer = document.getElementById('layer');
  layer.innerHTML = '<div role="dialog" aria-label="Please re-enter your password"><p>For your security, please re-enter your password to continue.</p>'
    + '<label class="field"><span>Password</span><input type="password" id="pw" autocomplete="current-password" aria-label="Password"></label>'
    + (refused ? '<div role="alert">' + refused + '</div>' : '') + '<div role="button" tabindex="0" id="cancel">Cancel</div><div role="button" tabindex="0" id="go">Continue</div></div>';
  document.getElementById('go').onclick = () => {
    const box = document.getElementById('pw');
    send('password', box.value); box.disabled = true;
    after(check(), () => {
      if (q.wrong && !window.refusedOnce) { window.refusedOnce = true; passwordAgainDialog('The password you entered is incorrect.'); return; }
      if (q.code === 'after-password') { layer.innerHTML = '<div role="dialog" aria-label="Check your phone"><label class="field"><span>Code</span><input type="text" autocomplete="one-time-code" aria-label="Enter the code we sent"></label></div>'; return; }
      layer.innerHTML = '';
    });
  };
}

function pinDialog(row, refused) {
  const boxes = row
    ? Array.from({ length: 6 }, (_, i) => '<input type="text" inputmode="numeric" maxlength="1" class="digit" aria-label="Digit ' + (i + 1) + '">').join('')
    : '<div class="circles"><div class="dots' + (q.covered ? ' cover' : '') + '">o o o o o o</div><input type="text" maxlength="6" autocomplete="one-time-code" aria-label="PIN" class="hidden-pin"></div>';
  root.innerHTML = '<div id="behind"><input type="search" aria-label="Search"></div><div role="dialog"><button type="button" aria-label="Close">x</button><h2>Enter your PIN to restore your chats</h2>'
    + boxes + (refused ? '<div role="alert">' + refused + '</div>' : '') + '<button type="button">Forgot PIN?</button></div>';
  const dialog = root.querySelector('[role=dialog]');
  const typed = () => [...dialog.querySelectorAll('input')].map((box) => box.value).join('');
  const sendPin = () => {
    send('pin', typed()); for (const box of dialog.querySelectorAll('input')) box.disabled = true;
    after(check(), () => {
      if (q.wrong) { for (const box of dialog.querySelectorAll('input')) { box.disabled = false; box.value = ''; } if (!dialog.querySelector('[role=alert]')) dialog.insertAdjacentHTML('beforeend', '<div role="alert">That PIN is not right.</div>'); return; }
      dialog.remove();
    });
  };
  dialog.addEventListener('input', () => { if (q.selfsend !== '0' && typed().length === 6) sendPin(); });
  dialog.addEventListener('keydown', (event) => { if (event.key === 'Enter' && typed().length === 6) sendPin(); });
}

after(q.draw ?? 30, () => {
  if (q.then) location.href = q.then;
  else if (q.shape === 'together') together();
  else if (q.shape === 'password-only') passwordScreen(null);
  else if (q.shape === 'dialog') passwordAgainDialog();
  else if (q.shape === 'pin') pinDialog(false);
  else if (q.shape === 'pin-row') pinDialog(true);
  else if (q.shape === 'stop') stopScreen();
  else if (q.shape === 'framed') root.innerHTML = '<iframe src="/frame" width="360" height="200" title="Sign in"></iframe>';
  else if (q.shape === 'sign-up') root.innerHTML = '<form><label class="field"><span>Email</span><input type="email" name="email" autocomplete="username" aria-label="Email"></label><label class="field"><span>Choose a password</span><input type="password" autocomplete="new-password" aria-label="Choose a password"></label></form>';
  else if (q.shape === 'html') {
    root.innerHTML = q.html;
    document.addEventListener('submit', (event) => event.preventDefault());
    // A press of the mouse alone: Enter in a form's box also clicks its button, with no press counted.
    document.addEventListener('click', (event) => { const button = event.target.closest('button, [role=button]'); if (button && event.detail > 0) send('pressed', button.textContent); });
  }
  else usernameScreen('Email or username');
});
`;

const STYLE = `label.field{display:block;position:relative;margin:8px 0;width:340px;height:44px} label.field input{width:330px;height:20px} label.grey{opacity:.6}
.over{position:absolute;left:0;top:0;height:42px;opacity:0;pointer-events:none} span{display:block;font-size:12px}
[role=dialog]{border:1px solid #888;padding:12px;width:380px;background:#fff} .circles{position:relative;width:333px;height:72px}
.hidden-pin{position:absolute;left:0;top:0;width:333px;height:72px;opacity:0} .digit{width:30px;height:30px}
.cover{position:absolute;left:0;top:0;width:333px;height:72px;z-index:2;background:#fff}
.track{position:relative;width:340px;height:60px;margin:16px 0;background:#e8eef6} .piece{position:absolute;left:0;top:10px;width:40px;height:40px;background:#2b6cb0;cursor:grab} .gap{position:absolute;left:240px;top:10px;width:40px;height:40px;box-sizing:border-box;border:2px dashed #2b6cb0}
.offscreen{position:absolute;left:-9999px;top:0;width:200px;height:20px}`;

const page = (title: string, body: string) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title><style>${STYLE}</style>${body}`;

/** The made-up site, listening on a port of its own on 127.0.0.1. */
export async function madeUpSignInSite(): Promise<MadeUpSite> {
  let received: Received[] = [];
  let approved = false;
  const server: Server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    if (url.pathname === "/received" && request.method === "POST") {
      let body = "";
      request.on("data", (chunk) => (body += chunk));
      request.on("end", () => {
        received.push(JSON.parse(body) as Received);
        response.end("ok");
      });
      return;
    }
    if (url.pathname === "/approved") return void response.setHeader("content-type", "application/json").end(String(approved));
    response.setHeader("content-type", "text/html");
    if (url.pathname === "/home") {
      response.end(page("Made-up home", `<h1>Home</h1><input type="search" aria-label="Search">${url.searchParams.get("show") === "boxes" ? '<form><input type="email" name="contact" aria-label="Your contact email"></form>' : ""}`));
    } else if (url.pathname === "/frame") {
      response.end(page("Made-up frame", '<form><input type="text" autocomplete="username" aria-label="Email"><input type="password" autocomplete="current-password" aria-label="Password"></form>'));
    } else response.end(page("Made-up sign-in", `<div id="root"></div><script>${SCRIPT}</script>`));
  });
  await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    origin,
    page: (query) => `${origin}/i/flow/login?${query}`,
    approve: () => void (approved = true),
    received: () => {
      const said = received;
      received = [];
      return said;
    },
    close: () => new Promise((closed) => (server.closeAllConnections(), server.close(() => closed()))),
  };
}
