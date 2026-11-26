import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BootScreen, BOOT_SHOW_DELAY_MS } from "../../src/ui/BootScreen";

describe("BootScreen", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("is removed without ever becoming visible when ready before 300ms", () => {
    expect(BOOT_SHOW_DELAY_MS).toBe(300);
    const { rerender } = render(<BootScreen ready={false} />);
    const el = screen.getByRole("status");
    expect(el).not.toHaveClass("is-visible");
    act(() => vi.advanceTimersByTime(120));
    rerender(<BootScreen ready />);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("stays while not ready", () => {
    render(<BootScreen ready={false} />);
    act(() => vi.advanceTimersByTime(5000));
    expect(screen.getByRole("status")).toHaveClass("is-visible");
  });

  it("fades out and unmounts after becoming visible", () => {
    const { rerender } = render(<BootScreen ready={false} />);
    act(() => vi.advanceTimersByTime(400));
    rerender(<BootScreen ready />);
    expect(screen.getByRole("status")).toHaveClass("is-leaving");
    act(() => vi.advanceTimersByTime(600));
    expect(screen.queryByRole("status")).toBeNull();
  });
});
