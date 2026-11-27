import { act, fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DictionaryScreen } from "../../src/screens/Dictionary/DictionaryScreen";
import { pending } from "../../src/local/queue";
import { renderApp } from "./helpers";

const routes = [
  { path: "/dictionary", element: <DictionaryScreen /> },
  { path: "/dictionary/:termId", element: <DictionaryScreen /> },
  { path: "/practice", element: <p>practice</p> },
];
const rowsShown = () => within(screen.getByRole("listbox", { name: "Terms" })).queryAllByRole("option").length;

describe("Dictionary", () => {
  it("filters by topic, status and saved", async () => {
    const { store } = await renderApp(routes, "/dictionary");
    await screen.findByRole("listbox", { name: "Terms" });
    expect(rowsShown()).toBe(80);

    fireEvent.change(screen.getByLabelText("Topic"), { target: { value: "cargo" } });
    expect(rowsShown()).toBe(8);
    fireEvent.change(screen.getByLabelText("Topic"), { target: { value: "" } });

    await act(() => store.record({ kind: "answer", termId: "tare", sessionId: "s1", result: { game: "typing", outcome: "first-try", comboStep: 0 } }));
    fireEvent.change(screen.getByLabelText("Mastery"), { target: { value: "learning" } });
    expect(rowsShown()).toBe(1);
    fireEvent.change(screen.getByLabelText("Mastery"), { target: { value: "" } });

    await act(() => store.record({ kind: "bookmark", termId: "berth", on: true, sessionId: "dictionary" }));
    fireEvent.click(screen.getByRole("button", { name: "Saved", pressed: false }));
    expect(rowsShown()).toBe(1);
  });

  it("bookmark toggles via a bookmark event", async () => {
    const { store } = await renderApp(routes, "/dictionary/demurrage");
    const save = await screen.findByRole("button", { name: "Save Demurrage" });
    expect(save).toHaveAttribute("aria-pressed", "false");
    await act(async () => fireEvent.click(save));
    await vi.waitFor(() => expect(store.getSnapshot().state.bookmarks).toContain("demurrage"));
    const evs = await pending("guest");
    expect(evs.at(-1)).toMatchObject({ kind: "bookmark", termId: "demurrage", on: true });
    expect(await screen.findByRole("button", { name: "Save Demurrage", pressed: true })).toBeInTheDocument();
  });

  it("shows the confusable pair and the Vietnamese meaning in detail", async () => {
    await renderApp(routes, "/dictionary/demurrage");
    expect(await screen.findByRole("heading", { name: "Demurrage" })).toBeInTheDocument();
    expect(screen.getByText("Don't confuse with")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Detention/ })).toHaveAttribute("href", "/dictionary/detention");
    expect(screen.getByText("Phí lưu container tại bãi cảng quá hạn (DEM).", { selector: "dd" })).toBeInTheDocument();
  });

  it("searching Vietnamese without accents finds 9 terms", async () => {
    await renderApp(routes, "/dictionary");
    await screen.findByRole("listbox", { name: "Terms" });
    fireEvent.change(screen.getByLabelText("Search terms"), { target: { value: "thue" } });
    expect(rowsShown()).toBe(9);
  });
});

describe("Dictionary in production mode", () => {
  it("hides draft examples", async () => {
    vi.resetModules();
    vi.doMock("../../src/preview", () => ({ PREVIEW_ENABLED: false, previewFlag: () => false, showDrafts: () => false }));
    const { DictionaryScreen: ProdDictionary } = await import("../../src/screens/Dictionary/DictionaryScreen");
    const { renderApp: render2 } = await import("./helpers");
    await render2([{ path: "/dictionary/:termId", element: <ProdDictionary /> }], "/dictionary/demurrage");
    expect(await screen.findByText("Examples for this term are being written and checked.")).toBeInTheDocument();
    expect(screen.queryByText(/sat at the terminal for nine days/)).toBeNull();
    vi.doUnmock("../../src/preview");
  });
});
