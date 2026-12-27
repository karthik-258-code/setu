import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setApiClient } from "../data/api";
import { SetuDb } from "../data/db";
import { HttpApiClient } from "../data/http-api-client";
import { LocalDemoApiClient } from "../data/local-demo-api-client";
import { tinyPack } from "../test/fixtures";
import { teardown } from "../test/render-student";
import { renderTeacher } from "../test/render-teacher";

const pack = tinyPack();
let db: SetuDb;
let n = 0;

beforeEach(() => {
  n += 1;
  db = new SetuDb(`setu-teacher-${n}`);
  setApiClient(new LocalDemoApiClient(db, async () => pack));
});

afterEach(async () => {
  await teardown(db);
});

async function signIn(password: string) {
  const user = userEvent.setup();
  const router = renderTeacher("/t/login", { db });
  await user.type(await screen.findByLabelText("Email"), "teacher@demo.setu.app");
  await user.type(screen.getByLabelText("Password"), password);
  await user.click(screen.getByRole("button", { name: "Sign in" }));
  return { user, router };
}

describe("teacher login and classrooms", () => {
  it("signs the demo teacher in and lists the classroom with its code and screens", async () => {
    const { router } = await signIn("setu-demo");
    await waitFor(() => expect(router.state.location.pathname).toBe("/t/classrooms"));
    expect(await screen.findByRole("heading", { name: "Class 8 B" })).toBeInTheDocument();
    expect(screen.getByText("DEMO8B")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^Gap Map/ })).toHaveAttribute(
      "href",
      "/t/classrooms/demo-8b/gapmap",
    );
    expect(screen.getByText("See learning progress by concept")).toBeInTheDocument();
    expect(screen.getByText("Review suggested student groups")).toBeInTheDocument();
  });

  it("shows an error for a wrong password and stays signed out", async () => {
    const { router } = await signIn("wrong");
    expect(await screen.findByRole("alert")).toHaveTextContent("not right");
    expect(router.state.location.pathname).toBe("/t/login");
    expect(await db.meta.get("teacherToken")).toBeUndefined();
  });

  it("sends a signed-out device from the classrooms list to the login", async () => {
    const router = renderTeacher("/t/classrooms", { db });
    await waitFor(() => expect(router.state.location.pathname).toBe("/t/login"));
  });

  it("signs out back to the login", async () => {
    const { user, router } = await signIn("setu-demo");
    await user.click(await screen.findByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/t/login"));
  });

  it("removes the API tokens on sign-out, so a shared phone keeps no teacher access", async () => {
    const user = userEvent.setup();
    const claims = btoa(JSON.stringify({ sub: "t1" }));
    setApiClient(
      new HttpApiClient("https://api.test", db, async (url) =>
        Response.json(url.endsWith("/login") ? { accessToken: `h.${claims}.s`, refreshToken: "r" } : []),
      ),
    );
    const router = renderTeacher("/t/login", { db });
    await user.type(await screen.findByLabelText("Email"), "t@school.test");
    await user.type(screen.getByLabelText("Password"), "pw");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    const signOut = await screen.findByRole("button", { name: "Sign out" });
    expect(await db.meta.get("api:teacher")).toBeDefined();
    await user.click(signOut);
    await waitFor(() => expect(router.state.location.pathname).toBe("/t/login"));
    expect(await db.meta.toArray()).toEqual([]);
  });

  it("asks a teacher to sign in when only a demo token is left and the app uses the API", async () => {
    await db.meta.put({ key: "teacherToken", value: "demo:demo-teacher" });
    setApiClient(new HttpApiClient("https://api.test", db, async () => Response.json([])));
    const router = renderTeacher("/t/classrooms", { db });
    await waitFor(() => expect(router.state.location.pathname).toBe("/t/login"));
  });

  it("says to wait when the API blocks more tries", async () => {
    const body = { error: { code: "TOO_MANY_ATTEMPTS", message: "wait" } };
    setApiClient(new HttpApiClient("https://api.test", db, async () => Response.json(body, { status: 429 })));
    const user = userEvent.setup();
    renderTeacher("/t/login", { db });
    await user.type(await screen.findByLabelText("Email"), "t@school.test");
    await user.type(screen.getByLabelText("Password"), "pw");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Too many wrong tries");
  });
});
