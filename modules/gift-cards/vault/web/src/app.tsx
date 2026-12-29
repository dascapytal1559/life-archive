import { useCallback, useEffect, useState } from "react";
import { api, type Me } from "./api.ts";
import { ActivityPage } from "./ActivityPage.tsx";
import { CardPage } from "./CardPage.tsx";
import { CardForm } from "./CardForm.tsx";
import { ListPage } from "./ListPage.tsx";
import { go, linkTo, useRoute } from "./router.ts";

/** Framed by another page, which draws its own tabs. */
const EMBEDDED = window.top !== window || new URLSearchParams(location.search).get("embedded") === "1";

const TABS = [
  { page: "active", path: "active", label: "Active" },
  { page: "archive", path: "archive", label: "Used & expired" },
  { page: "activity", path: "activity", label: "Activity" },
] as const;

/** Reads once, and again when asked or when the page is looked at again, so two people do not work from old figures. */
export function useLoaded<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const reload = useCallback(() => {
    load().then(
      (value) => {
        setData(value);
        setError("");
      },
      (problem: Error) => setError(problem.message),
    );
  }, [load]);
  useEffect(() => {
    reload();
    const seen = () => document.visibilityState === "visible" && reload();
    document.addEventListener("visibilitychange", seen);
    return () => document.removeEventListener("visibilitychange", seen);
  }, [reload]);
  return { data, error, reload };
}

export function App() {
  const route = useRoute();
  const { data: me, error } = useLoaded<Me>(api.me);
  return (
    <div className={EMBEDDED ? "app app--embedded" : "app"}>
      {!EMBEDDED && (
        <header className="bar">
          <strong>Gift Cards</strong>
          <nav aria-label="Views">
            {TABS.map((tab) => (
              <a key={tab.page} {...linkTo(tab.path)} aria-current={route.page === tab.page ? "page" : undefined}>
                {tab.label}
              </a>
            ))}
          </nav>
          {me && <span className="bar__me">{me.name}</span>}
        </header>
      )}
      <main>
        {error && <p className="error" role="alert">{error}</p>}
        {me && (route.page === "card" ? <CardPage key={route.id} id={route.id} />
          : route.page === "add" ? <CardForm onSaved={(card) => go(`cards/${card.id}`, true)} />
          : route.page === "activity" ? <ActivityPage />
          : <ListPage key={route.page} done={route.page === "archive"} />)}
      </main>
    </div>
  );
}
