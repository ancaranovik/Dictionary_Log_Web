import { render, screen, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { describe, expect, it } from "vitest";
import { Shell } from "../../src/ui/Shell";

function renderAt(path: string) {
  const router = createMemoryRouter(
    [{ element: <Shell />, children: [{ path: "*", element: <p>page</p> }] }],
    { initialEntries: [path] },
  );
  return render(<RouterProvider router={router} />);
}

describe("Shell", () => {
  it("renders four nav links with accessible names Home, Dictionary, Practice, Progress", () => {
    renderAt("/");
    const nav = screen.getAllByRole("navigation", { name: "Main" })[0]!;
    const names = within(nav).getAllByRole("link").map((a) => a.getAttribute("aria-label") ?? a.textContent);
    expect(names).toEqual(["Home", "Dictionary", "Practice", "Progress"]);
  });

  it('marks the current route with aria-current="page"', () => {
    renderAt("/dictionary");
    const nav = screen.getAllByRole("navigation", { name: "Main" })[0]!;
    const current = within(nav).getByRole("link", { current: "page" });
    expect(current).toHaveAttribute("aria-label", "Dictionary");
  });
});
