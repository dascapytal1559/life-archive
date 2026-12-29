// Friend map's chat behind a Messages row, drawn only when the captain asks for it from the row's drawer ("Show the
// chat": viewer.tsx's `content` for the messages table): the chat a message is in, around that message, who said what,
// older and newer pages read as the captain scrolls to either end (the module's content route, ../wire.ts's CHATS_API,
// each page kept in the trail of content reads). Attachments are named by kind, never loaded. Drawn in the core's frame
// (sdk/viewer.ts's ContentDialog and useContentPages), its messages in its own look (chat.css: msg), as the core drew it
// until the module took it. MessageBody, what one message says, is the day's chat lines' too (ChatLines.tsx).

import { Fragment, useState } from "react";
import type { TimelineMessage } from "../contract.ts";
import { ContentDialog, dateText, lengthText, timeText, useContentPages } from "life-archive/sdk/viewer.ts";
import { dayKey } from "life-archive/sdk/wire.ts";
import type { ChatPage } from "../wire.ts";
import { fetchChat } from "./chats.ts";
import "./chat.css";

/** The chat a message is in, opened at message `id` (the messages table's content: viewer.tsx). */
export function Chat({ id, onClose }: { id: number; onClose: () => void }) {
  const [head, setHead] = useState<ChatPage["conversation"] | null>(null);
  const [messages, setMessages] = useState<TimelineMessage[]>([]);
  const [before, setBefore] = useState<string | null>(null);
  const [after, setAfter] = useState<string | null>(null);
  const [focus, setFocus] = useState<number | null>(null);
  const { busy, error, more } = useContentPages(async (signal) => {
    const page = await fetchChat(id, {}, signal);
    setHead(page.conversation);
    setMessages(page.messages);
    setBefore(page.before);
    setAfter(page.after);
    setFocus(page.focus);
  });
  const earlier = () =>
    before && more("earlier", async (signal) => {
      const page = await fetchChat(id, { before }, signal);
      setMessages((shown) => [...page.messages, ...shown]);
      setBefore(page.before);
    });
  const later = () =>
    after && more("later", async (signal) => {
      const page = await fetchChat(id, { after }, signal);
      setMessages((shown) => [...shown, ...page.messages]);
      setAfter(page.after);
    });

  const group = head?.type === "group";
  const title = head ? head.title ?? (group ? "Group chat" : "One-to-one chat") : "Chat";
  return (
    <ContentDialog
      title={title}
      subtitle={head ? `${head.app} · ${group ? "group chat" : "one-to-one chat"}` : ""}
      busy={busy}
      error={error}
      earlier={before ? { label: "Earlier messages", load: earlier } : null}
      later={after ? { label: "Later messages", load: later } : null}
      firstKey={messages[0]?.id ?? null}
      onClose={onClose}
    >
      {messages.map((message, i) => {
        const previous = messages[i - 1];
        const following = messages[i + 1];
        const newDay = !previous || dayKey(previous.sentAt) !== dayKey(message.sentAt);
        const notice = message.type === "system" || (message.sender === null && !message.fromSelf);
        const sameSender = (other: TimelineMessage | undefined) => other && other.fromSelf === message.fromSelf && other.sender === message.sender;
        // Who it is from, in a group, when someone else starts saying something; the time when a run of theirs ends.
        const named = group && !message.fromSelf && !notice && (newDay || !sameSender(previous));
        const timed = !following || !sameSender(following) || following.sentAt - message.sentAt > 10 * 60_000 || dayKey(following.sentAt) !== dayKey(message.sentAt);
        return (
          <Fragment key={message.id}>
            {newDay && <p className="conversation__day">{dateText(message.sentAt)}</p>}
            <div
              className={`msg ${notice ? "msg--notice" : message.fromSelf ? "msg--self" : "msg--them"}${message.id === focus ? " msg--focus" : ""}`}
              data-focus={message.id === focus || undefined}
            >
              {named && <span className="msg__sender">{message.sender ?? "Someone"}</span>}
              <div className="msg__bubble">
                <MessageBody message={message} />
              </div>
              {(timed || message.id === focus) && <span className="msg__time">{timeText(message.sentAt)}</span>}
            </div>
          </Fragment>
        );
      })}
    </ContentDialog>
  );
}

/** What a message says: its words, a call's length and note, its attachments by kind (never loaded), its reactions. */
export function MessageBody({ message }: { message: TimelineMessage }) {
  if (message.unsent) return <span className="msg__unsent">Unsent</span>;
  const call = message.type === "call"
    ? message.callSeconds === 0 ? "Call, not answered" : `Call${message.callSeconds ? `, ${lengthText(message.callSeconds)}` : ""}`
    : null;
  return (
    <>
      {call && <span className="msg__call">{call}</span>}
      {message.text && (call ? message.text !== call && <span className="msg__dim"> · {message.text}</span> : message.text)}
      {message.callNote && <span className="msg__dim"> · {message.callNote}</span>}
      {message.attachments.length > 0 && (
        <span className="msg__chips">
          {message.attachments.map((a) => (
            <span key={a.id} className="msg__chip">{a.like ? "like" : a.type}{a.missing ? " (not kept)" : ""}</span>
          ))}
        </span>
      )}
      {!call && !message.text && message.attachments.length === 0 && <span className="msg__dim">{message.type}</span>}
      {message.reactions.length > 0 && (
        <span className="msg__reactions">
          {message.reactions.map((r, i) => (
            <span key={i} title={r.actor}>{r.emoji}</span>
          ))}
        </span>
      )}
    </>
  );
}
