import { describe, it, expect, beforeAll, vi } from "vitest";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { memberSession, useScratchConfig } from "@/lib/testing/routes";

// The sign-in page opened while signed in (#1048) showed the form alone, as
// if nobody were.
const jar = { session: "" };
vi.mock("next/headers", () => ({
  cookies: async () => {
    const { SESSION_COOKIE_NAME } = await import("@/lib/auth");
    return { get: (name: string) => (name === SESSION_COOKIE_NAME && jar.session ? { value: jar.session } : undefined) };
  },
  headers: async () => new Headers(),
}));

beforeAll(async () => {
  await useScratchConfig();
});

// The first element down the tree of the component `type`.
function find(node: ReactNode, type: unknown): ReactElement<Record<string, unknown>> | null {
  if (Array.isArray(node)) {
    for (const n of node) {
      const hit = find(n, type);
      if (hit) return hit;
    }
    return null;
  }
  if (!isValidElement<Record<string, unknown>>(node)) return null;
  if (node.type === type) return node;
  return find(node.props.children as ReactNode, type);
}

describe("the sign-in page (#1048)", () => {
  it("says who is signed in, above a form for signing in as someone else", async () => {
    jar.session = await memberSession("sam");
    const { updateAccount } = await import("@/lib/config");
    await updateAccount("sam", { name: "Sam Patel" });
    const { default: LoginScreen } = await import("./LoginScreen");
    const { default: SignedInNote } = await import("./SignedInNote");
    const { default: LoginForm } = await import("./LoginForm");
    const page = await LoginScreen({ fallback: "/" });
    expect(find(page, SignedInNote)?.props).toEqual({ name: "Sam Patel", id: "sam" });
    expect(find(page, LoginForm)?.props.signedIn).toBe(true);
  });

  it("shows the form alone to someone signed out", async () => {
    jar.session = "";
    const { default: LoginScreen } = await import("./LoginScreen");
    const { default: SignedInNote } = await import("./SignedInNote");
    const { default: LoginForm } = await import("./LoginForm");
    const page = await LoginScreen({ fallback: "/" });
    expect(find(page, SignedInNote)).toBeNull();
    expect(find(page, LoginForm)?.props.signedIn).toBe(false);
  });

  // #1250: with no board open to everyone, home sent a visitor straight back.
  it("leads back to the dashboard only where there's one to see", async () => {
    const { default: LoginScreen } = await import("./LoginScreen");
    const { default: BackHome } = await import("@/components/BackHome");
    const { readConfigInternal, replaceBoards } = await import("@/lib/config");
    const shown = async (session: string) => {
      jar.session = session;
      return find(await LoginScreen({ fallback: "/" }), BackHome) !== null;
    };
    expect(await shown("")).toBe(true);
    const { boards } = await readConfigInternal();
    await replaceBoards(boards.map((b) => ({ ...b, visibility: "private" as const })));
    expect(await shown("")).toBe(false);
    expect(await shown(await memberSession("alex"))).toBe(true);
  });
});
