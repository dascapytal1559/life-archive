import { createRoot } from "react-dom/client";
import "../skin/console.tokens.css";
import { stopLink } from "./link.ts";
import { StopPage } from "./StopPage.tsx";

// The console skin on the whole document, in the device's own look: this page has no settings to choose another.
const root = document.documentElement;
const dark = matchMedia("(prefers-color-scheme: dark)");
const look = () => void (root.dataset.theme = dark.matches ? "dark" : "light");
root.dataset.skin = "console";
look();
dark.addEventListener("change", look);

createRoot(document.getElementById("root")!).render(<StopPage link={stopLink(location.pathname)} />);
