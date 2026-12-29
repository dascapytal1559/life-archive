// A message's attachment in the chat (Timeline.tsx): a photo or GIF as a thumbnail that opens larger, a sticker or
// Messenger's like at its own size, a video or voice message as a player, any other file as a link that saves it; each loads only
// when it is scrolled near or played, and one whose file is gone says so.
//
// The photo opened larger is the seam's Dialog (sdk/page.ts): named for what it is ("Photo"), the page behind inert,
// the focus on its ✕ as it opens and back on the thumbnail as it closes; Escape, the ✕, a press on the photo or on the
// dimmed page behind close it. Escape is the dialog's alone, so the person panel behind stays open.

import { useState } from "react";
import { Dialog } from "life-archive/sdk/page.ts";
import type { AttachmentInfo } from "./archive.ts";
import { archiveApi } from "./archiveApi.ts";

const ATTACHMENT_LABELS: Record<string, string> = {
  image: "Photo", video: "Video", audio: "Voice message", gif: "GIF", sticker: "Sticker", file: "File",
};

/** Image types every browser you use can show; others (HEIC, say) are offered as files. */
const SHOWN_IMAGES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

export function Attachment({ attachment }: { attachment: AttachmentInfo }) {
  const [failed, setFailed] = useState(false);
  const [viewing, setViewing] = useState(false);
  const label = ATTACHMENT_LABELS[attachment.type] ?? "File";
  // Messenger's like reads as the emoji it stands for, so a like whose file is gone is that emoji.
  if (attachment.like && (attachment.missing || failed)) return <span className="attachment-like" title="Like">👍</span>;
  if (attachment.missing) return <span className="attachment attachment--missing">{label} · not in the export</span>;
  if (failed) return <span className="attachment attachment--missing">{label} · file not found</span>;

  const src = archiveApi.attachmentUrl(attachment.id);
  const mime = attachment.mime ?? "";
  const onError = () => setFailed(true);
  // A sticker is drawn whole and never larger than its file: a like at an emoji's size, others at their own up to a cap.
  if (attachment.type === "sticker" && SHOWN_IMAGES.has(mime)) {
    return attachment.like ? (
      <img className={`attachment-like attachment-like--${attachment.like}`} src={src} alt="👍" title="Like" decoding="async" onError={onError} />
    ) : (
      <span className="attachment-sticker">
        <img src={src} alt={label} loading="lazy" decoding="async" onError={onError} />
      </span>
    );
  }
  if (SHOWN_IMAGES.has(mime)) {
    return (
      <>
        <button type="button" className="attachment-image" title={`Open ${label.toLowerCase()}`} onClick={() => setViewing(true)}>
          <img src={src} alt={label} loading="lazy" decoding="async" onError={onError} />
        </button>
        {/* Drawn only while open: a chat holds hundreds of photos. The seam's Dialog puts the focus back on the thumbnail. */}
        {viewing && <ImageViewer src={src} alt={label} onClose={() => setViewing(false)} />}
      </>
    );
  }
  if (mime.startsWith("video/")) {
    return <video className="attachment-video" src={src} controls preload="none" playsInline onError={onError} />;
  }
  if (mime.startsWith("audio/")) {
    return <audio className="attachment-audio" src={src} controls preload="none" onError={onError} />;
  }
  return (
    // Saved, never opened in a new tab: a home-screen app has no tabs and no way back from one (docs/console.md's "The shell").
    <a className="attachment" href={src} download>
      {label}
      {attachment.size ? ` · ${formatSize(attachment.size)}` : ""}
    </a>
  );
}

/** A photo at full size over the page, with a ✕ at its corner; the ✕, a press on the photo or beside it, or Escape closes it. */
export function ImageViewer({ src, alt, onClose }: { src: string; alt: string; onClose: () => void }) {
  return (
    <Dialog open label={alt} onClose={onClose} closeOnOutsidePress part="image-viewer">
      <button type="button" className="image-viewer__close" aria-label="Close" onClick={onClose}>
        ×
      </button>
      {/* A press on the photo closes it too, as before; the ✕ is the keyboard's and a screen reader's way out. */}
      <img src={src} alt={alt} onClick={onClose} />
    </Dialog>
  );
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
