import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { AuthScreen } from "../../src/screens/Auth/AuthScreen";
import { passwordStrength, validateAuth } from "../../src/screens/Auth/validate";
import { renderApp } from "./helpers";

const routes = [
  { path: "/auth", element: <AuthScreen /> },
  { path: "*", element: <p>elsewhere</p> },
];

describe("auth screen validation", () => {
  it("sign in with empty fields shows messages next to both fields and focuses the first", async () => {
    const user = userEvent.setup();
    await renderApp(routes, "/auth?mode=signin");
    await user.click(await screen.findByRole("button", { name: "Sign in" }));
    const email = screen.getByLabelText("Email");
    expect(email).toHaveAttribute("aria-invalid", "true");
    expect(email).toHaveAccessibleDescription("Enter your email.");
    expect(screen.getByLabelText("Password")).toHaveAccessibleDescription("Enter your password.");
    expect(email).toHaveFocus();
  });

  it("a malformed email gets the typo message", async () => {
    const user = userEvent.setup();
    await renderApp(routes, "/auth?mode=signin");
    await user.type(await screen.findByLabelText("Email"), "an.nguyen@school");
    await user.type(screen.getByLabelText("Password"), "whatever");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(screen.getByLabelText("Email")).toHaveAccessibleDescription("That email doesn't look right. Check for typos.");
    expect(screen.getByLabelText("Password")).not.toHaveAttribute("aria-invalid");
  });

  it("sign-up needs a name and a password of at least 8 characters", async () => {
    const user = userEvent.setup();
    await renderApp(routes, "/auth?mode=signup");
    expect(await screen.findByRole("heading", { name: "Create your account" })).toBeInTheDocument();
    await user.type(screen.getByLabelText("Email"), "an@school.edu.vn");
    await user.type(screen.getByLabelText("Password"), "short7!");
    expect(screen.getByText("Too short")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Create account" }));
    expect(screen.getByLabelText("Name")).toHaveAccessibleDescription("Enter your name.");
    expect(screen.getByLabelText("Password")).toHaveAccessibleDescription("Use at least 8 characters.");
    expect(screen.getByLabelText("Name")).toHaveFocus();
  });

  it("typing in a field clears its message; the tabs switch modes", async () => {
    const user = userEvent.setup();
    await renderApp(routes, "/auth?mode=signin");
    await user.click(await screen.findByRole("button", { name: "Sign in" }));
    await user.type(screen.getByLabelText("Email"), "a");
    expect(screen.getByLabelText("Email")).not.toHaveAttribute("aria-invalid");
    await user.click(screen.getByRole("tab", { name: "Create account" }));
    expect(screen.getByRole("heading", { name: "Create your account" })).toBeInTheDocument();
    expect(screen.getByLabelText("Name")).toBeInTheDocument();
  });

  it("password reveal toggles the input type", async () => {
    const user = userEvent.setup();
    await renderApp(routes, "/auth");
    const pw = await screen.findByLabelText("Password");
    expect(pw).toHaveAttribute("type", "password");
    await user.click(screen.getByRole("button", { name: "Show password" }));
    expect(pw).toHaveAttribute("type", "text");
    expect(screen.getByRole("button", { name: "Hide password" })).toHaveAttribute("aria-pressed", "true");
  });

  it("without Firebase, submitting a valid form explains that accounts are unavailable", async () => {
    const user = userEvent.setup();
    await renderApp(routes, "/auth?mode=signin");
    await user.type(await screen.findByLabelText("Email"), "an@school.edu.vn");
    await user.type(screen.getByLabelText("Password"), "correct horse");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Accounts aren't available right now/);
  });

  it("validateAuth and passwordStrength follow the mockup rules", () => {
    expect(validateAuth("forgot", { name: "", email: "x@y.z", password: "" })).toEqual({});
    expect(validateAuth("signup", { name: "A".repeat(61), email: "x@y.z", password: "12345678" })).toEqual({ name: "auth.validation.nameTooLong" });
    expect(passwordStrength("")).toBe(0);
    expect(passwordStrength("Ab1!xyz")).toBe(0);
    expect(passwordStrength("abcdefgh")).toBe(1);
    expect(passwordStrength("Abcdefgh")).toBe(2);
    expect(passwordStrength("Abcdefg1")).toBe(3);
  });
});
