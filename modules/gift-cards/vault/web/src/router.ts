import { useEffect, useState } from "react";
import { BASE } from "./api.ts";

export type Route = { page: "active" | "archive" | "activity" | "add" } | { page: "card"; id: string };

function read(): Route {
  const rest = location.pathname.startsWith(BASE) ? location.pathname.slice(BASE.length) : "";
  const card = /^cards\/(gc-\d+)/.exec(rest);
  if (card) return { page: "card", id: card[1] };
  const page = rest.replace(/\/$/, "");
  return { page: page === "archive" || page === "activity" || page === "add" ? page : "active" };
}

export function go(path: string, replace = false) {
  history[replace ? "replaceState" : "pushState"](null, "", BASE + path);
  dispatchEvent(new PopStateEvent("popstate"));
  scrollTo(0, 0);
}

export function useRoute(): Route {
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const follow = () => setRoute(read());
    addEventListener("popstate", follow);
    return () => removeEventListener("popstate", follow);
  }, []);
  return route;
}

/** A link this app follows itself; a click meant for a new tab is left to the browser. */
export function linkTo(path: string) {
  return {
    href: BASE + path,
    onClick: (event: React.MouseEvent) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
      event.preventDefault();
      go(path);
    },
  };
}
