import { z } from "zod";
import { apiHandler } from "@/lib/api/handler";
import { badRequest, forbidden, notFound } from "@/lib/errors";
import { prisma } from "@/lib/db/client";
import { requireUserId } from "@/lib/auth/session";

const updateNoteSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  channelTag: z.string().trim().min(1).max(60).optional(),
  category: z.string().trim().min(1).max(60).optional(),
  content: z.string().trim().min(1).max(12000).optional(),
  isPinned: z.boolean().optional(),
  isDone: z.boolean().optional(),
});

export const PATCH = apiHandler(async (req, context) => {
  const ownerId = await requireUserId();
  const params = await context.params;
  const noteId = typeof params.noteId === "string" ? params.noteId : "";
  if (!noteId) throw badRequest("Missing noteId");

  const existing = await prisma.studioNote.findUnique({ where: { id: noteId } });
  if (!existing) throw notFound("Note not found");
  if (existing.ownerId !== ownerId) throw forbidden("You do not have access to this note");

  const body = await req.json();
  const parsed = updateNoteSchema.safeParse(body);
  if (!parsed.success) {
    throw badRequest("Invalid note update", parsed.error.issues);
  }

  const note = await prisma.studioNote.update({
    where: { id: noteId },
    data: {
      ...(parsed.data.title !== undefined ? { title: parsed.data.title } : {}),
      ...(parsed.data.channelTag !== undefined ? { channelTag: parsed.data.channelTag } : {}),
      ...(parsed.data.category !== undefined ? { category: parsed.data.category } : {}),
      ...(parsed.data.content !== undefined ? { content: parsed.data.content } : {}),
      ...(parsed.data.isPinned !== undefined ? { isPinned: parsed.data.isPinned } : {}),
      ...(parsed.data.isDone !== undefined ? { isDone: parsed.data.isDone } : {}),
    },
  });

  return { note };
});

export const DELETE = apiHandler(async (_req, context) => {
  const ownerId = await requireUserId();
  const params = await context.params;
  const noteId = typeof params.noteId === "string" ? params.noteId : "";
  if (!noteId) throw badRequest("Missing noteId");

  const existing = await prisma.studioNote.findUnique({ where: { id: noteId } });
  if (!existing) throw notFound("Note not found");
  if (existing.ownerId !== ownerId) throw forbidden("You do not have access to this note");

  await prisma.studioNote.delete({ where: { id: noteId } });
  return { deleted: true, noteId };
});
