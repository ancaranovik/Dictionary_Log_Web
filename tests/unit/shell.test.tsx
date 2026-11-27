import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Shell } from "../../src/ui/Shell";
import { renderApp } from "./helpers";

const routes = [{ element: <Shell />, children: [{ path: "*", element: <p>page</p> }] }];

describe("Shell", () => {
  it("renders four nav links with accessible names Home, Dictionary, Practice, Progress", async () => {
    await renderApp(routes, "/");
    const nav = (await screen.findAllByRole("navigation", { name: "Main" }))[0]!;
    const names = within(nav).getAllByRole("link").map((a) => a.getAttribute("aria-label"));
    expect(names).toEqual(["Home", "Dictionary", "Practice", "Progress"]);
  });

  it('marks the current route with aria-current="page"', async () => {
    await renderApp(routes, "/dictionary");
    const nav = (await screen.findAllByRole("navigation", { name: "Main" }))[0]!;
    expect(within(nav).getByRole("link", { current: "page" })).toHaveAttribute("aria-label", "Dictionary");
  });

  it("shows streak, XP and daily goal from the learning store", async () => {
    await renderApp(routes, "/");
    expect(await screen.findByText(/day streak/)).toBeInTheDocument();
    expect(screen.getByText("Daily goal")).toBeInTheDocument();
    expect(screen.getByText("0 / 60 XP")).toBeInTheDocument();
  });
});
