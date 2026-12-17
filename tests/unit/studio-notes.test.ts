import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db/client";
import {
  DEFAULT_STUDIO_NOTES,
  restoreMissingDefaultNotes,
  seedDefaultNotesIfEmpty,
} from "@/lib/notes/default-notes";

let mockUserId = "";
let otherUserId = "";

vi.mock("@/lib/auth/session", () => ({
  requireUserId: async () => mockUserId,
}));

describe("Studio Notes — Schema, Seeders & API Routes", () => {
  beforeAll(async () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const u1 = await prisma.user.create({
      data: {
        email: `notes-test-1-${suffix}@example.com`,
        displayName: "Notes Test User 1",
      },
    });
    const u2 = await prisma.user.create({
      data: {
        email: `notes-test-2-${suffix}@example.com`,
        displayName: "Notes Test User 2",
      },
    });
    mockUserId = u1.id;
    otherUserId = u2.id;
  });

  afterAll(async () => {
    if (mockUserId) {
      await prisma.user.deleteMany({ where: { id: { in: [mockUserId, otherUserId] } } });
    }
  });

  it("includes all 6 CinemaSceneSketch viral strategy notes cleanly formatted", () => {
    expect(DEFAULT_STUDIO_NOTES).toHaveLength(6);
    expect(DEFAULT_STUDIO_NOTES.map((n) => n.presetKey)).toEqual([
      "css_idea_1",
      "css_idea_2",
      "css_idea_3",
      "css_idea_4",
      "css_idea_5",
      "css_idea_6",
    ]);
    expect(DEFAULT_STUDIO_NOTES[0].title).toContain("Guess the Song / Movie in 3 Seconds");
    expect(DEFAULT_STUDIO_NOTES[1].title).toContain('Iconic "Emotion / Mass" Cinema Frames');
    expect(DEFAULT_STUDIO_NOTES[2].title).toContain('3-Panel "Mini Story"');
    expect(DEFAULT_STUDIO_NOTES[3].title).toContain("Comment Request");
    expect(DEFAULT_STUDIO_NOTES[4].title).toContain("Then vs. Now");
    expect(DEFAULT_STUDIO_NOTES[5].title).toContain("Ride Trending Dates");
    expect(DEFAULT_STUDIO_NOTES[5].content).not.toContain("pai)red");
    expect(DEFAULT_STUDIO_NOTES[5].content).toContain("paired with matching vintage cinema scenes");
  });

  it("seeds all 6 starter notes once when empty, supports CRUD + ownership guard, and restores missing presets", async () => {
    const { GET, POST } = await import("@/app/api/notes/route");
    const { PATCH, DELETE } = await import("@/app/api/notes/[noteId]/route");

    // 1. Initial GET seeds 6 starter notes
    const getRes1 = await GET(new NextRequest("http://localhost:3000/api/notes"), {
      params: Promise.resolve({}),
    });
    expect(getRes1.status).toBe(200);
    const body1 = await getRes1.json();
    expect(body1.data.notes).toHaveLength(6);

    // 2. Subsequent call to seedDefaultNotesIfEmpty does not duplicate
    const extraSeed = await seedDefaultNotesIfEmpty(mockUserId);
    expect(extraSeed).toBe(0);

    // 3. Create custom episode note
    const postRes = await POST(
      new NextRequest("http://localhost:3000/api/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "Ep. 2 — Venmathi Venmathiye (Minnale)",
          channelTag: "CinemaSceneSketch",
          category: "Episode Idea",
          content: "Use reverse_erase 0-3s hook and start chorus immediately at 0:00.",
          isPinned: true,
        }),
      }),
      { params: Promise.resolve({}) }
    );
    expect(postRes.status).toBe(200);
    const created = await postRes.json();
    expect(created.data.note.title).toContain("Venmathi Venmathiye");
    const customId = created.data.note.id as string;

    // 4. Reject invalid empty payload
    const badPostRes = await POST(
      new NextRequest("http://localhost:3000/api/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "", content: "" }),
      }),
      { params: Promise.resolve({}) }
    );
    expect(badPostRes.status).toBe(422);

    // 5. Update custom note status & content
    const patchRes = await PATCH(
      new NextRequest(`http://localhost:3000/api/notes/${customId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isDone: true }),
      }),
      { params: Promise.resolve({ noteId: customId }) }
    );
    expect(patchRes.status).toBe(200);
    const patched = await patchRes.json();
    expect(patched.data.note.isDone).toBe(true);

    // 6. Enforce cross-user ownership guard (403 Forbidden)
    const savedUserId = mockUserId;
    mockUserId = otherUserId;
    const forbiddenRes = await DELETE(
      new NextRequest(`http://localhost:3000/api/notes/${customId}`, { method: "DELETE" }),
      { params: Promise.resolve({ noteId: customId }) }
    );
    expect(forbiddenRes.status).toBe(403);
    mockUserId = savedUserId;

    // 7. Delete one preset note and restore only missing preset
    const firstPresetId = body1.data.notes[0].id as string;
    const delPresetRes = await DELETE(
      new NextRequest(`http://localhost:3000/api/notes/${firstPresetId}`, { method: "DELETE" }),
      { params: Promise.resolve({ noteId: firstPresetId }) }
    );
    expect(delPresetRes.status).toBe(200);

    const restored = await restoreMissingDefaultNotes(mockUserId);
    expect(restored).toBe(1);

    const finalCount = await prisma.studioNote.count({ where: { ownerId: mockUserId } });
    expect(finalCount).toBe(7); // 6 starter notes + 1 custom note
  });
});
