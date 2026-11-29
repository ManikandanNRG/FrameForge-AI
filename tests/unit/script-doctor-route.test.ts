import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mockAuth = vi.hoisted(() => ({ userId: "" }));

vi.mock("@/lib/auth/session", () => ({
  requireUserId: async () => mockAuth.userId,
}));

import { prisma } from "@/lib/db/client";
import { POST as postScriptDoctor } from "@/app/api/projects/[projectId]/story/script-doctor/route";

describe("Script Doctor Route Contract", () => {
  let ownerId = "";
  let projectId = "";

  beforeAll(async () => {
    const owner = await prisma.user.upsert({
      where: { email: "script-doctor-route-test@local" },
      update: {},
      create: { email: "script-doctor-route-test@local", displayName: "Script Doctor Test Owner" },
    });
    ownerId = owner.id;
    mockAuth.userId = ownerId;

    const proj = await prisma.project.create({
      data: {
        ownerId,
        title: "Episode 9: Vintage Mechanical Typewriter Chocolate Dessert (ASMR)",
        sourceIdea: "Transform vintage mechanical typewriter into chocolate dessert",
        workflowModule: "inedible-kitchen",
        visualStyle: "CULINARY_MACRO_ASMR",
        dialogueMode: "PURE_ASMR_FOLEY",
        targetRuntime: 40,
      },
    });
    projectId = proj.id;
  });

  afterAll(async () => {
    if (projectId) {
      await prisma.project.deleteMany({ where: { id: projectId } });
    }
    if (ownerId) {
      await prisma.user.deleteMany({ where: { id: ownerId } });
    }
  });

  it("audits legacy/episode-service scenes shaped as { num, heading, action, foley } without throwing 400", async () => {
    const req = new NextRequest(`http://localhost:3000/api/projects/${projectId}/story/script-doctor`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "audit",
        scenes: [
          {
            num: 1,
            heading: "INT. BUTCHER BLOCK WORKBENCH - OBJECT REVEAL (0:00 - 0:13)",
            action: "[0:00] Slam vintage mechanical typewriter cleanly onto solid workbench in razor-sharp macro.",
            foley: "Loud crisp placement thud (*THUD*)",
          },
          {
            num: 2,
            heading: "INT. PREP STATION - COMPONENT HARVESTING (0:13 - 0:20)",
            action: "[0:13] Pry circular glass keys apart and mill dark cocoa typography shavings.",
            foley: "Sharp keybed snap and crisp shatter",
          },
        ],
      }),
    });

    const res = await postScriptDoctor(req, { params: Promise.resolve({ projectId }) });
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.data).toBeDefined();
    expect(json.data.sceneCount).toBe(2);
    expect(json.data.report.overallScore).toBeGreaterThanOrEqual(0);
    expect(json.data.report.sceneAudits).toHaveLength(2);
  });
});
