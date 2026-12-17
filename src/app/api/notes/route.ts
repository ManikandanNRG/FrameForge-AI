import { z } from "zod";
import { apiHandler } from "@/lib/api/handler";
import { badRequest } from "@/lib/errors";
import { prisma } from "@/lib/db/client";
import { requireUserId } from "@/lib/auth/session";
import {
  restoreMissingDefaultNotes,
  seedDefaultNotesIfEmpty,
} from "@/lib/notes/default-notes";

const createNoteSchema = z.object({
  title: z.string().trim().min(1, "Title is required").max(200),
  channelTag: z.string().trim().min(1).max(60).optional(),
  category: z.string().trim().min(1).max(60).optional(),
  content: z.string().trim().min(1, "Note content is required").max(12000),
  isPinned: z.boolean().optional(),
});

export const GET = apiHandler(async (req) => {
  const ownerId = await requireUserId();
  await seedDefaultNotesIfEmpty(ownerId);

  const channel = req.nextUrl.searchParams.get("channel")?.trim() || "";
  const query = req.nextUrl.searchParams.get("q")?.trim() || "";

  const notes = await prisma.studioNote.findMany({
    where: {
      ownerId,
      ...(channel && channel !== "ALL" ? { channelTag: channel } : {}),
      ...(query
        ? {
            OR: [
              { title: { contains: query } },
              { content: { contains: query } },
              { category: { contains: query } },
            ],
          }
        : {}),
    },
    orderBy: [
      { isPinned: "desc" },
      { isDone: "asc" },
      { sortOrder: "asc" },
      { updatedAt: "desc" },
    ],
  });

  return { notes };
});

export const POST = apiHandler(async (req) => {
  const ownerId = await requireUserId();
  const body = await req.json();

  if (body && body.action === "restore_defaults") {
    const restoredCount = await restoreMissingDefaultNotes(ownerId);
    const notes = await prisma.studioNote.findMany({
      where: { ownerId },
      orderBy: [
        { isPinned: "desc" },
        { isDone: "asc" },
        { sortOrder: "asc" },
        { updatedAt: "desc" },
      ],
    });
    return { restoredCount, notes };
  }

  const parsed = createNoteSchema.safeParse(body);
  if (!parsed.success) {
    throw badRequest("Invalid note payload", parsed.error.issues);
  }

  const note = await prisma.studioNote.create({
    data: {
      ownerId,
      title: parsed.data.title,
      channelTag: parsed.data.channelTag || "CinemaSceneSketch",
      category: parsed.data.category || "Content Idea",
      content: parsed.data.content,
      isPinned: parsed.data.isPinned ?? false,
      sortOrder: 100,
    },
  });

  return { note };
});
