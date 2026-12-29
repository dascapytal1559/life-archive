// The life archive's page: the console (console/Console.tsx), the front end, started by main.tsx. The server serves it
// at the console's addresses alone (server/archive/server.ts's consoleAnswers): its root, which opens the console's
// home, Events, and each of its pages.

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Console } from "./console/Console.tsx";
import "./viewer.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Console />
  </StrictMode>,
);
