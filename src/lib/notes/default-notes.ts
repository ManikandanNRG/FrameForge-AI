import { prisma } from "@/lib/db/client";

export const NOTE_CHANNEL_TAGS = [
  "CinemaSceneSketch",
  "TheInedibleKitchen",
  "TVKadviser",
  "General",
] as const;

export const NOTE_CATEGORIES = [
  "Viral Strategy",
  "Episode Idea",
  "Hook & Title",
  "Checklist",
] as const;

export interface DefaultStudioNoteSeed {
  presetKey: string;
  title: string;
  channelTag: string;
  category: string;
  isPinned: boolean;
  sortOrder: number;
  content: string;
}

export const DEFAULT_STUDIO_NOTES: DefaultStudioNoteSeed[] = [
  {
    presetKey: "css_idea_1",
    title: '1. "Guess the Song / Movie in 3 Seconds" (Highest Comments + Retention)',
    channelTag: "CinemaSceneSketch",
    category: "Viral Strategy",
    isPinned: true,
    sortOrder: 1,
    content: [
      "Instead of telling viewers the movie name immediately:",
      "",
      "• Open with reverse_erase or confetti_crunch (0–3s hook) OR start right as the chorus drops.",
      "• Put a simple 3-second caption on top:",
      '  - "Indha 90s classic movie scene nyabagam varudha? 👀"',
      '  - "Guess this song before the face finishes! ✏️🔥"',
      "",
      "Why it works: People pause in the feed to figure out the film, wait for the reveal to check if they were right, and drop the movie/song name in the comments — which pushes the Short to a wider Shorts feed wave.",
    ].join("\n"),
  },
  {
    presetKey: "css_idea_2",
    title: '2. Iconic "Emotion / Mass" Cinema Frames (Better Than Random Portraits)',
    channelTag: "CinemaSceneSketch",
    category: "Viral Strategy",
    isPinned: true,
    sortOrder: 2,
    content: [
      "Don't pick just any nice photo of an actor/couple — pick one unforgettable movie frame that triggers emotion the moment people hear the song:",
      "",
      "• Classic Romance / Nostalgia: Alaipayuthey (train/rain scene), Mouna Ragam, 96, Minnale, Vinnaithaandi Varuvaayaa, Vaaranam Aayiram (Surya guitar/father scene).",
      "• Mass / Goosebump Frames: Dheena / Mankatha / Billa (Ajith), Thalapathi / Baasha / Padayappa / Jailer (Rajini), Ghilli / Thuppakki / Leo (Vijay), Vikram (Kamal), Asuran (Dhanush).",
      "",
      "Why it works: Fans already carry deep nostalgia for these specific frames. Pairing the exact iconic frame with the exact 20–35 second peak chorus of the song makes people Like + Share + Rewatch.",
    ].join("\n"),
  },
  {
    presetKey: "css_idea_3",
    title: '3. 3-Panel "Mini Story" Synced to Song Lyrics',
    channelTag: "CinemaSceneSketch",
    category: "Viral Strategy",
    isPinned: true,
    sortOrder: 3,
    content: [
      "You already have the 3-panel look dialed in — the biggest upgrade is making the 3 panels tell a 3-second story instead of 3 similar poses:",
      "",
      "• Panel 1: First meet / smile (lyrics line 1)",
      "• Panel 2: Emotional look / rain / separation (lyrics line 2)",
      "• Panel 3: Iconic reunion or final climax pose (song beat drop + full Option-4 color reveal)",
      "",
      "Why it works: Giving the 3 panels a progression gives viewers a reason to watch all the way to the 3rd panel.",
    ].join("\n"),
  },
  {
    presetKey: "css_idea_4",
    title: '4. "Comment Request" Series ("Ep. 2 — Requested by Audience")',
    channelTag: "CinemaSceneSketch",
    category: "Viral Strategy",
    isPinned: true,
    sortOrder: 4,
    content: [
      "At the end of every Short (last 3 seconds text or pinned comment):",
      "",
      '• "Next endha movie / song varaiyalam? Comment pannunga!"',
      '• Then on Episode 2, start with top text for 2 seconds: "You asked for [Movie/Actor] 🔥 — Wait for the color!"',
      "",
      "Why it works: Viewers comment their favourite hero/song just to see if you pick it next, and subscribers come back to check if their request was made.",
    ].join("\n"),
  },
  {
    presetKey: "css_idea_5",
    title: '5. "Then vs. Now" / Vintage vs. Modern Actor Transformation',
    channelTag: "CinemaSceneSketch",
    category: "Viral Strategy",
    isPinned: true,
    sortOrder: 5,
    content: [
      "Split or 2–3 panel sketch of the same star across eras:",
      "",
      "• e.g. Vintage 90s Ajith / Vijay / Rajini / Surya -> Current Mass Look, paired with a clean classic-to-new song/BGM transition.",
      "",
      'Why it works: Nostalgic fans and younger fans both engage, and it naturally sparks debate in comments ("90s look is GOAT" vs "2020s look").',
    ].join("\n"),
  },
  {
    presetKey: "css_idea_6",
    title: "6. Ride Trending Dates (Birthdays, Re-Releases & Anniversary Waves)",
    channelTag: "CinemaSceneSketch",
    category: "Viral Strategy",
    isPinned: true,
    sortOrder: 6,
    content: [
      "Plan sketches 2–3 days ahead of:",
      "",
      "• Actor / Music Director birthdays (Ilaiyaraaja, A.R. Rahman, Anirudh, Rajini, Vijay, Ajith, Suriya, etc.)",
      "• Classic movie re-releases (Tamil re-releases trend heavily in Shorts search & feed).",
      "• Trending Instagram/YouTube Tamil remix audio paired with matching vintage cinema scenes.",
      "",
      "Why it works: Instead of fighting cold traffic from zero, you ride active daily search and topic momentum.",
    ].join("\n"),
  },
];

/**
 * Populates the starter CinemaSceneSketch strategy notes once when a user visits Notes
 * for the first time (when they have zero saved notes).
 */
export async function seedDefaultNotesIfEmpty(ownerId: string): Promise<number> {
  const existingCount = await prisma.studioNote.count({ where: { ownerId } });
  if (existingCount > 0) return 0;

  let created = 0;
  for (const seed of DEFAULT_STUDIO_NOTES) {
    await prisma.studioNote.create({
      data: {
        ownerId,
        presetKey: seed.presetKey,
        title: seed.title,
        channelTag: seed.channelTag,
        category: seed.category,
        content: seed.content,
        isPinned: seed.isPinned,
        sortOrder: seed.sortOrder,
      },
    });
    created += 1;
  }
  return created;
}

/**
 * Restores any missing default strategy notes without overwriting custom notes
 * or modified presets the user has kept.
 */
export async function restoreMissingDefaultNotes(ownerId: string): Promise<number> {
  const existingPresets = await prisma.studioNote.findMany({
    where: { ownerId, presetKey: { not: null } },
    select: { presetKey: true },
  });
  const presentKeys = new Set(existingPresets.map((n) => n.presetKey).filter(Boolean));

  let restored = 0;
  for (const seed of DEFAULT_STUDIO_NOTES) {
    if (presentKeys.has(seed.presetKey)) continue;
    await prisma.studioNote.create({
      data: {
        ownerId,
        presetKey: seed.presetKey,
        title: seed.title,
        channelTag: seed.channelTag,
        category: seed.category,
        content: seed.content,
        isPinned: seed.isPinned,
        sortOrder: seed.sortOrder,
      },
    });
    restored += 1;
  }
  return restored;
}
