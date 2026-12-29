// @vitest-environment jsdom
// An editor open inside a place that holds its Escape for it (editing.ts).

import "./ui/testing/setup.ts";
import { fireEvent, render } from "@testing-library/react";
import { StrictMode, useState } from "react";
import { expect, test } from "vitest";
import { EditorsContext, useEditorOpen, useEditors } from "./editing.ts";

function Editor() {
  useEditorOpen();
  return <input aria-label="Editor" />;
}

/** A place that closes on an Escape it does not hold: it says what it did with each. */
function Place({ said }: { said: string[] }) {
  const editors = useEditors();
  const [editing, setEditing] = useState(false);
  return (
    <EditorsContext value={editors.report}>
      {/* The editor hears the key first and closes; the place hears the same key after. */}
      <div onKeyDown={(event) => event.key === "Escape" && said.push(editors.held() ? "held" : "closed")}>
        <button type="button" onClick={() => setEditing(true)}>
          Edit
        </button>
        <div onKeyDown={(event) => event.key === "Escape" && setEditing(false)}>{editing && <Editor />}</div>
      </div>
    </EditorsContext>
  );
}

test("the place holds an Escape that came down while an editor was open, though the editor is gone by the time it hears it", () => {
  const said: string[] = [];
  const page = render(
    <StrictMode>
      <Place said={said} />
    </StrictMode>,
  );
  fireEvent.keyDown(page.getByRole("button", { name: "Edit" }), { key: "Escape" });
  expect(said).toEqual(["closed"]);

  fireEvent.click(page.getByRole("button", { name: "Edit" }));
  fireEvent.keyDown(page.getByRole("textbox", { name: "Editor" }), { key: "Escape" });
  expect(page.queryByRole("textbox", { name: "Editor" })).toBeNull();
  expect(said).toEqual(["closed", "held"]);

  // The editor gone, the next Escape is the place's own.
  fireEvent.keyDown(page.getByRole("button", { name: "Edit" }), { key: "Escape" });
  expect(said).toEqual(["closed", "held", "closed"]);
});

test("an editor outside any such place tells no one", () => {
  expect(() => render(<Editor />)).not.toThrow();
});
