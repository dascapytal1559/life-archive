// Imported after setup.ts, a component's test file draws everything under React's StrictMode, as the page itself is
// drawn (viewer/app.tsx) when it is served through Vite: every effect run, torn down and run again on mounting. A
// control that takes that for its thing leaving the page (a focus handed on, a focus asked for spent) fails here, as
// it would on the page. A test that counts an effect's calls (a fetch, a send) renders with `reactStrictMode: false`.

import { configure } from "@testing-library/react";

configure({ reactStrictMode: true });
