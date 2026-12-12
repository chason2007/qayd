import request from "supertest";
import { describe, expect, it } from "vitest";
import { AUTH_COOKIE } from "../auth/cookies";
import { prisma } from "../prisma";
import { app, registerUser } from "../test/helpers";

/**
 * Authentication, end to end against a real MySQL.
 *
 * These assert behaviour a reader of the code would otherwise have to take on
 * trust: that the password is not stored, that the cookie cannot be read by
 * script, that logging out actually invalidates the token rather than merely
 * dropping it on the client.
 */

function cookieHeader(response: request.Response): string {
  const raw = response.headers["set-cookie"];
  const cookies = Array.isArray(raw) ? raw : raw ? [raw] : [];
  return cookies.find((cookie) => cookie.startsWith(AUTH_COOKIE)) ?? "";
}

describe("POST /auth/register", () => {
  it("creates an account and signs the user in", async () => {
    const response = await request(app).post("/auth/register").send({
      email: "new.user@example.com",
      password: "correct-horse-battery",
      name: "New User",
    });

    expect(response.status).toBe(201);
    expect(response.body.user).toMatchObject({
      email: "new.user@example.com",
      name: "New User",
    });

    // The session cookie is set, and the attributes that make it safe are
    // present. An httpOnly flag that quietly stopped being emitted would not
    // break any feature, which is exactly why it is asserted.
    const cookie = cookieHeader(response);
    expect(cookie).not.toBe("");
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
  });

  it("never returns the password hash", async () => {
    const response = await request(app).post("/auth/register").send({
      email: "hash.check@example.com",
      password: "correct-horse-battery",
      name: "Hash Check",
    });

    expect(JSON.stringify(response.body)).not.toContain("passwordHash");
    expect(JSON.stringify(response.body)).not.toContain("correct-horse");
  });

  it("stores the password hashed, not in plain text", async () => {
    await request(app).post("/auth/register").send({
      email: "stored@example.com",
      password: "correct-horse-battery",
      name: "Stored",
    });

    const user = await prisma.user.findUnique({
      where: { email: "stored@example.com" },
    });

    expect(user).not.toBeNull();
    expect(user?.passwordHash).not.toContain("correct-horse-battery");
    // The argon2id PHC prefix. Also proves it is not bcrypt or a bare digest.
    expect(user?.passwordHash).toMatch(/^\$argon2id\$/);
  });

  it("lowercases the email so one address cannot become two accounts", async () => {
    const response = await request(app).post("/auth/register").send({
      email: "MiXeD.CaSe@Example.COM",
      password: "correct-horse-battery",
      name: "Mixed Case",
    });

    expect(response.status).toBe(201);
    expect(response.body.user.email).toBe("mixed.case@example.com");
  });

  it("rejects a duplicate email with 409", async () => {
    const user = await registerUser();

    const response = await request(app).post("/auth/register").send({
      email: user.email,
      password: "a-different-password",
      name: "Impostor",
    });

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("CONFLICT");
  });

  it("rejects a malformed body with 400 and says which field", async () => {
    const response = await request(app)
      .post("/auth/register")
      .send({ email: "not-an-email", password: "short", name: "" });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_FAILED");

    const fields = (response.body.error.details as { path: string }[]).map(
      (detail) => detail.path,
    );
    expect(fields).toContain("email");
    expect(fields).toContain("password");
    expect(fields).toContain("name");
  });
});

describe("POST /auth/login", () => {
  it("signs in with the right password", async () => {
    const user = await registerUser();

    const response = await request(app)
      .post("/auth/login")
      .send({ email: user.email, password: user.password });

    expect(response.status).toBe(200);
    expect(response.body.user.email).toBe(user.email);
    expect(cookieHeader(response)).toMatch(/HttpOnly/i);
  });

  it("rejects a wrong password with 401", async () => {
    const user = await registerUser();

    const response = await request(app)
      .post("/auth/login")
      .send({ email: user.email, password: "not-the-password" });

    expect(response.status).toBe(401);
    expect(cookieHeader(response)).toBe("");
  });

  it("gives the same answer for a wrong password and an unknown address", async () => {
    const user = await registerUser();

    const wrongPassword = await request(app)
      .post("/auth/login")
      .send({ email: user.email, password: "not-the-password" });

    const unknownAddress = await request(app)
      .post("/auth/login")
      .send({ email: "nobody@example.com", password: "not-the-password" });

    // Identical status and message. A different response for an address that
    // does not exist would let someone enumerate who has an account here.
    expect(unknownAddress.status).toBe(wrongPassword.status);
    expect(unknownAddress.body.error.message).toBe(
      wrongPassword.body.error.message,
    );
  });
});

describe("GET /auth/me", () => {
  it("returns the signed-in user", async () => {
    const user = await registerUser();

    const response = await user.agent.get("/auth/me");

    expect(response.status).toBe(200);
    expect(response.body.user.id).toBe(user.userId);
  });

  it("refuses an anonymous request with 401", async () => {
    const response = await request(app).get("/auth/me");

    expect(response.status).toBe(401);
  });

  it("refuses a forged token", async () => {
    const response = await request(app)
      .get("/auth/me")
      .set("Cookie", `${AUTH_COOKIE}=not.a.real.token`);

    expect(response.status).toBe(401);
  });
});

describe("POST /auth/logout", () => {
  it("revokes the session so the token stops working", async () => {
    const user = await registerUser();

    // The same agent, and therefore the same cookie, before and after.
    await expect(
      user.agent.get("/auth/me").then((r) => r.status),
    ).resolves.toBe(200);

    const logout = await user.agent.post("/auth/logout");
    expect(logout.status).toBe(204);

    const after = await user.agent.get("/auth/me");
    expect(after.status).toBe(401);
  });

  it("revokes server-side, not just in the browser", async () => {
    const user = await registerUser();

    // Capture the cookie, log out, then present the captured cookie again.
    // This is the attacker's position: they already have the token. Clearing
    // the cookie client-side would not stop them; revoking the row does.
    const login = await request(app)
      .post("/auth/login")
      .send({ email: user.email, password: user.password });

    const stolenCookie = cookieHeader(login);
    expect(stolenCookie).not.toBe("");

    await request(app).post("/auth/logout").set("Cookie", stolenCookie);

    const replay = await request(app)
      .get("/auth/me")
      .set("Cookie", stolenCookie);

    expect(replay.status).toBe(401);
  });

  it("marks the session revoked rather than deleting the row", async () => {
    const user = await registerUser();
    await user.agent.post("/auth/logout");

    const sessions = await prisma.session.findMany({
      where: { userId: user.userId },
    });

    // Kept for the audit trail: logged out is distinguishable from expired.
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.revokedAt).not.toBeNull();
  });
});
