import { createRoot } from "react-dom/client";
import { App } from "./app.tsx";
import "./vault.tokens.css";
import "./app.css";

createRoot(document.getElementById("root")!).render(<App />);
