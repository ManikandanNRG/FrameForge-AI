import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { searchSceneReferenceImages } from "@/lib/story/scene-reference-search";

const BodySchema = z.object({
  sceneNumber: z.number().int().positive(),
  actionText: z.string().min(1).max(2000),
  heroObject: z.string().optional().nullable(),
  dishName: z.string().optional().nullable(),
  count: z.number().int().min(1).max(6).optional().default(3),
});

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  try {
    const body = await req.json();
    const parsed = BodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: { message: "Invalid request body", issues: parsed.error.issues } },
        { status: 400 },
      );
    }

    const { actionText, heroObject, dishName, count } = parsed.data;
    const result = await searchSceneReferenceImages({ actionText, heroObject, dishName, count });

    return NextResponse.json({ data: result });
  } catch (err: any) {
    const isTimeout = err?.name === "TimeoutError" || err?.message?.includes("timeout");
    return NextResponse.json(
      {
        error: {
          message: isTimeout
            ? "Image search timed out. Please try again."
            : "Failed to fetch scene reference images.",
        },
      },
      { status: 500 },
    );
  }
}
