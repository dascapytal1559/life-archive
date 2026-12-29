import { api, type Logos } from "./api.ts";
import { plain } from "./format.ts";

/** A merchant's logo as the vault keeps it, or its initial when none was found. Until the vault has said which, an
 * empty square holds the place, so neither the letter nor the page's lines move when the logo arrives. */
export function Logo({ merchant, logos, size }: { merchant: string; logos: Logos | null; size: "small" | "medium" | "large" }) {
  const digest = logos?.[plain(merchant)];
  if (digest) return <img className={`logo logo--${size}`} src={api.logoUrl(digest)} alt="" />;
  return (
    <span className={`logo logo--${size} logo--initial`} aria-hidden="true">
      {logos === null ? "" : (/[\p{L}\p{N}]/u.exec(merchant)?.[0] ?? "").toUpperCase()}
    </span>
  );
}
