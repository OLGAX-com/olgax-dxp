import { test, expect } from "@playwright/test";

test.describe("Security boundaries", () => {
  test("unauthenticated /api/related-pages blocks private collections and drafts", async ({
    request,
  }) => {
    const usersRes = await request.get("/api/related-pages?collection=users");
    expect(usersRes.status()).toBe(403);

    const webhooksRes = await request.get("/api/related-pages?collection=webhooks");
    expect(webhooksRes.status()).toBe(403);

    const invalidRes = await request.get("/api/related-pages?collection=nonexistent");
    expect(invalidRes.status()).toBe(403);

    const badCharsRes = await request.get("/api/related-pages?collection=../users");
    expect(badCharsRes.status()).toBe(400);

    // Public pages query is allowed and only returns published pages
    const pagesRes = await request.get("/api/related-pages?collection=pages&limit=5");
    expect(pagesRes.status()).toBe(200);
    const docs = await pagesRes.json();
    expect(Array.isArray(docs)).toBe(true);
    for (const doc of docs) {
      expect(doc._status).not.toBe("draft");
    }

    // Fractional limit below 1 clamps to 1 rather than flooring to 0
    const fractionalRes = await request.get("/api/related-pages?collection=pages&limit=0.5");
    expect(fractionalRes.status()).toBe(200);
    const fractionalDocs = await fractionalRes.json();
    expect(Array.isArray(fractionalDocs)).toBe(true);
    expect(fractionalDocs.length).toBeLessThanOrEqual(1);
  });

  test("masks webhook secrets in authenticated API reads", async ({ request }) => {
    const login = await request
      .post("/api/users/login", {
        data: { email: "e2e@example.com", password: "E2eTestPass123!" },
      })
      .then((r) => r.json());
    const headers = { Authorization: `JWT ${login.token}`, "Content-Type": "application/json" };

    const created = await request.post("/api/webhooks", {
      headers,
      data: {
        name: "Masked secret proof",
        url: "https://example.com/olgax-hook",
        secret: "real-api-secret",
        events: ["page.published"],
        enabled: true,
      },
    });
    const createdBody = await created.text();
    expect(created.status(), createdBody).toBe(201);
    const createdJson = JSON.parse(createdBody);
    const webhookId = createdJson.doc?.id ?? createdJson.id;
    expect(webhookId).toBeTruthy();

    const read = await request.get(`/api/webhooks/${webhookId}`, { headers });
    const readBody = await read.text();
    expect(read.status(), readBody).toBe(200);
    const visible = JSON.parse(readBody);
    expect(visible.secret).toBe("********");
    expect(visible.secret).not.toBe("real-api-secret");

    const updated = await request.patch(`/api/webhooks/${webhookId}`, {
      headers,
      data: { name: "Masked secret proof updated", secret: "********" },
    });
    expect(updated.status()).toBe(200);

    const reread = await request.get(`/api/webhooks/${webhookId}`, { headers });
    expect(reread.status()).toBe(200);
    expect((await reread.json()).secret).toBe("********");

    await request.delete(`/api/webhooks/${webhookId}`, { headers });
  });

  test("rejects SSRF webhook URLs targeting private, mapped-IPv6, or metadata endpoints", async ({
    request,
  }) => {
    const login = await request
      .post("/api/users/login", {
        data: { email: "e2e@example.com", password: "E2eTestPass123!" },
      })
      .then((r) => r.json());
    const headers = { Authorization: `JWT ${login.token}`, "Content-Type": "application/json" };

    for (const url of [
      "http://169.254.169.254/latest/meta-data/",
      "http://[::ffff:127.0.0.1]/hook",
      "http://[::ffff:169.254.169.254]/latest/meta-data/",
    ]) {
      const ssrfWebhook = await request.post("/api/webhooks", {
        headers,
        data: {
          name: "Blocked SSRF hook",
          url,
          secret: "test-secret",
          events: ["page.published"],
          enabled: true,
        },
      });
      expect(ssrfWebhook.status()).toBe(400);
    }
  });
});
