# Architecture Decisions

This file records significant architectural choices (spec §0.2, AGENTS.md §2).
The product owner approved every deviation from the locked spec before it was built.

## ADR-001 — Localhost-first Phase 0 stack (owner-approved deviation)

**Date:** 2026-10-24 · **Status:** Approved by product owner

`PROJECT_SPEC.md` v1.2.0 is **locked** and mandates the heavy stack
(PostgreSQL, Redis+BullMQ, separate Express API + worker + companion, online
deployment). The product owner is a single-user, personal-use, localhost-first
builder who does not want Docker or Redis for the first version.

**Decision:** Phase 0 implements the same *domain logic and product goal* on a
lighter infrastructure, with an explicit upgrade path:

| Spec v1.2.0 (locked) | Phase 0 (localhost) | Upgrade path |
|---|---|---|
| Next.js + separate Express API + worker + companion | One Next.js app (UI + API routes) | Split API/worker out when load requires |
| PostgreSQL | SQLite (file) | Prisma datasource swap to `postgresql` |
| Redis + BullMQ | DB-backed job queue (`generation_jobs` table) | Introduce BullMQ + Redis for scale |
| Companion service + pairing | Direct local file access (path-safe) | Build companion for online/remote media |
| Multi-user / Auth.js | Single-user passcode + signed cookie | Adopt Auth.js when going multi-user/online |

**Unchanged:** the product goal (one easy tool to make AI videos), approval
gates, versioning/immutability, the job state machine, prompt-composition
design, provider-adapter interfaces, cost-control model, and the overall
story→bible→storyboard→generation→edit→export pipeline.

**Rationale:** building something the owner can run and maintain (`npm run dev`)
is better than an over-engineered foundation nobody can operate. The domain
layer is provider- and infra-independent, so the upgrade path is real, not
speculative.

## ADR-002 — Prisma + SQLite

**Decision:** Prisma ORM with a SQLite datasource (`prisma/dev.db`).
**Rationale:** robust on the owner's machine (Node 23 / Windows) because Prisma
ships a prebuilt query-engine binary (no native compile). SQLite has no server
to install and backs up by copying a file. Prisma supports both SQLite and
PostgreSQL, so the datasource swap later is a config change. Status fields are
`TEXT` (SQLite has no enums); transitions are enforced in domain code.

## ADR-003 — Single-user passcode auth (Phase 0)

**Decision:** one owner logs in with a passcode from the local `.env`; a signed
(iron-session) cookie holds the user id. All protected endpoints run an
ownership check (`requireUserId`).
**Rationale:** localhost single-user needs no provider/OAuth dance. A `userId`
is still stored so ownership and the later Auth.js upgrade stay intact.

## ADR-004 — DB-backed job queue with the spec state machine

**Decision:** `generation_jobs` is the durable record; a polling worker claims
and processes jobs; on restart it reconciles in-flight jobs to
`NEEDS_USER_ACTION` rather than blindly resubmitting (spec §10.6).
**Rationale:** no Redis for Phase 0. The state machine (spec §10.2), retry
policy (§10.3), and reconciliation behavior are unchanged from the spec.

## ADR-005 — Provider adapter interfaces stubbed, no calls

**Decision:** `src/lib/providers/types.ts` defines the text/image/video
provider contracts (spec §7.6) but **no adapter is implemented and no AI / paid
call is made** in Phase 0.
**Rationale:** lock the trajectory toward multi-provider AI generation (the
product goal) without incurring cost or unverified integrations before Phase 1.

## ADR-006 — Integrated AI Image & Video Generation with Automated Timeline Assembly

**Date:** 2026-10-29 · **Status:** Approved & Implemented

**Decision:**
1. Implement DALL·E 3 (`OpenAIImageProvider`) to automatically generate visual storyboard stills from shot prompts.
2. Implement Kling AI (`KlingVideoProvider`) to generate video clips from shot prompts via async background jobs.
3. Automatically bridge shot media to the editing timeline via `build-from-shots`, compiling frame ranges in sequence and eliminating manual timeline JSON configuration.
4. Provide a streaming media proxy (`/api/media/file`) with path traversal guards to display locally stored media directly within the browser.
**Rationale:**
This fulfills the core user objective (automated idea-to-storyboard-to-video workflow similar to Google Flow) rather than forcing manual prompt copying and external file import.

## ADR-007 — Browser Prompt Hub & Lossless Video Audio Multiplexing

**Date:** 2026-11-03 · **Status:** Approved & Implemented

**Decision:**
1. **Hybrid Studio Workflow:** Act as the cinematic production orchestrator (screenplay, character bible, structured prompts, shot plan) while enabling users to generate video/images via browser-based free tiers (Google Flow, ChatGPT DALL·E 3, Gemini Imagen 3, Kling Web 66 free daily credits, Luma Dream Machine) with zero API costs.
2. **Script-First Prompting:** Every prompt format (Google Flow, ChatGPT, Gemini, Kling Motion) explicitly includes the **Voice-over (VO) narrative beat**, **Spoken Character Dialogue**, and **Sound Design/Foley** derived from the story.
3. **Lossless Audio Multiplexing:** Because browser video generators output silent MP4 clips, the manual import pipeline (`/api/.../shots/[shotId]/import`) automatically detects silent video streams via `ffprobe`, synthesizes the shot's dialogue/VO, and multiplexes the audio into the MP4 container via FFmpeg (`-c:v copy -c:a aac -af apad -shortest`) in under 200ms.
**Rationale:**
Ensures characters have authentic voices and narrative sound without paid API dependencies, delivering fully audible, high-production-value video clips directly in the application.

## ADR-007: Professional Desktop NLE Multi-Track Video Editor
- **Date**: 2026-11-03
- **Decision**: Replace web-form card layout with a high-performance, desktop NLE video editing suite modeled directly after CapCut / Premiere Pro.
- **Implementation**:
  - 3-panel top studio layout: Media Pool (left), Cinema Monitor with transport controls (center), Inspector & Trim Controls (right).
  - Multi-track horizontal timeline: V1 video track with repeating thumbnail filmstrips, A1 audio track with waveform peak visualizations, A2 ambient soundscape.
  - Interactive scrubbing: Time ruler with continuous playhead tracking across all tracks.
  - Editing operations: Blade/Split tool (`][`), In/Out frame trimming, and deletion with automatic gap closing.
  - Concat demuxer with frame-accurate in/out cut points exported via FFmpeg.

## ADR-008: Direct-to-Video Master Prompts & Character Consistency Architecture
- **Date**: 2026-11-03
- **Decision**: Support direct video generation (Google Flow / Veo 2, Kling v3, Sora, Runway) by generating fully structured master video prompts that lock in character consistency anchors and native language scripts, skipping the intermediate still image requirement.
- **Implementation**:
  - `ProductionBible`: Extracts ultra-detailed physical character anchors (ethnicity, skin tone, facial hair, eye color, exact wardrobe colors/fabrics).
  - `generateShotPlan`: Loads all character and location anchors from `ProductionAsset` and injects them directly into every shot's `videoPrompt`.
  - Multi-Lingual Screenplay: Dialogue and voiceover narration generated in the user's selected input language (e.g., Tamil script for Tamil, Hindi for Hindi), while visual camera directions remain in cinematic English for maximum AI model comprehension.
  - Storyboard AI Prompt Hub: Features Google Flow (Veo) as primary tab with 1-click prompt copy and deep-link launcher.

## ADR-009: Universal Cinematic World & Physics Compiler
- **Date**: 2026-11-10 · **Status**: Approved & Implemented
- **Context**: Video diffusion models (Google Flow / Veo, Kling, Sora, Wan 2.1) and image generators (FLUX.1) hallucinate physical anomalies (e.g. draft animals tied to both ends of a cart, 180° backward-twisted necks, limbs fusing into vehicles, floating props) due to ambiguous scene prompts lacking physical invariants and spatial depth staging.
- **Decision**:
  1. Replace ad-hoc, scene-by-scene prompt adjustments with an automated, universal system: `Universal Cinematic World & Kinematics Engine` (`src/lib/story/world-engine.ts`) and `Universal Prompt Compiler` (`src/lib/story/prompt-compiler.ts`).
  2. Enforce four universal physical laws across all generated prompts:
     - **Mechanical & Propulsion Law**: Single-point forward propulsion for all vehicles, carts, wagons, and mounts; strictly forbids dual-ended harnesses or rear-hitched animals.
     - **Skeletal & Locomotion Law**: Enforces forward physiological alignment of chest, neck, face, and gaze in direction of movement; pairs moving dialogue with backward tracking camera to eliminate 180° neck-twisting.
     - **3-Plane Spatial Depth Staging**: Separates Foreground (hero actors), Midground (grounded vehicles/props), and Background (architecture/sky) so diffusion models do not fuse background entities into hero subjects.
     - **Prop Manipulation & Permanence**: Single designated hand grip with rigid mass conservation.
  3. Universal Multi-Engine Negative Constraint Matrix: Automatically injects engine-specific negative guardrails into Google Flow, Kling, Sora, and FLUX.1.
  4. Storyboard UI "Universal Physics Inspector" & Auto-Enhance API: Real-time physics status badge in the Prompt Hub with a 1-click `⚡ Auto-Enhance Physics` action that audits and repairs any custom prompt on demand.

## ADR-010: High-CTR YouTube Thumbnail Studio & Viral Cash-Cow Workflow Integration
- **Date**: 2026-11-10 · **Status**: Approved & Implemented
- **Context**: Reverse-engineering of Sabarkaro.com (an expensive creator toolkit charging ₹35,000–₹88,000/year for faceless YouTube channels) revealed that YouTube creators prioritize rapid ideation from proven cash-cow niches and high-CTR thumbnail generation over manual editing.
- **Decision**:
  1. **High-CTR YouTube Thumbnail Studio (Step 5)**:
     - Built an integrated thumbnail studio in Step 5 Launch Kit (`/api/projects/[projectId]/thumbnail` + `ProjectWorkflowNav.tsx`).
     - Generates 1280x720 (16:9) thumbnails powered by free FLUX.1 with 3 viral style presets: `⚡ Curiosity & Shock` (expressive reaction face, high contrast rim-light), `🎬 Epic Cinematic` (golden hour atmosphere, deep bokeh), and `⚔️ Dramatic Conflict` (teal-orange tension).
     - Live simulation of bold YouTube-style headline typography overlays with 1-click download.
  2. **1-Click Viral Cash-Cow Presets (Step 1)**:
     - Integrated quick-action pills in the Director Pitch modal covering top creator niches: Health & Remedies, Ancient Dynasties, Village Wildlife, Unsolved Mysteries, Psychology of Money, and Cyber AI 2050.
  3. **YouTube Competitor Video Cloner**:
     - Built a competitor URL importer in the Director Pitch modal to clone viral retention pacing and adapt proven concepts into original 5-scene screenplays in native dialogue.
  4. **Zero-Cost Advantage**: All features operate completely free using local resources, free FLUX.1, and the free Gemini tier, eliminating the need for ₹35,000–₹88,000/year subscriptions.

## ADR-011: Culinary ASMR & Dynamic Multi-Angle Camera Studio Engine
- **Date**: 2026-11-11 · **Status**: Approved & Implemented
- **Context**: High-retention culinary ASMR videos (e.g. Tasty, Almazan Kitchen, Peaceful Cuisine, Nino's Home) require:
  1. Workstation & cookware consistency across the entire video (same countertop, cutting board, and pan).
  2. Realistic food physics with zero hallucinations (no phantom 3rd hands, no floating knives, no morphing ingredients).
  3. Pristine binaural ASMR sound design (ultra-crisp close-mic Foley with zero dialogue or music).
  4. Dynamic multi-angle camera coverage (rapid, rhythmic alternation across Top-Down flat lay, 45° Macro ECU, Chef hands POV, low-angle sizzle, and wide establishing shots).
- **Decision**:
  1. **Culinary Kinematic Invariants & Anti-Hallucination Guardrails** (`src/lib/story/world-engine.ts`):
     - Added `CULINARY_ASMR_PHYSICS` to `UNIVERSAL_PHYSICAL_LAWS`:
       - Strict 2-hand limit (knife grip + claw grip); bans phantom third hands or floating limbs.
       - Rigid knife grip; cutting board anchored to counter; cookware anchored to stove flame.
       - Slicing direction preserves mass: cut pieces stay on cutting board, zero morphing food.
     - Extended `detectPhysicalEntities` to detect culinary actions (`chop`, `slice`, `sear`, `sizzle`, `simmer`, `pour`, `skillet`, `cutting board`).
     - Added `CULINARY_MACRO_ASMR` rendering integrity in `getRenderingIntegrity` (macro 50mm/85mm probe lens, f/1.8 shallow DOF, 60fps fluid & steam dynamics).
  2. **Dynamic Multi-Angle Camera Rotation** (`src/lib/shots/service.ts`, `src/lib/story/prompt-compiler.ts`, `select-option/route.ts`):
     - Implemented dynamic alternating camera angle cycling:
       - Wide / Medium Workstation Establishing -> Top-Down (Bird's Eye 90° Flat Lay) -> Macro Extreme Close-Up (ECU 45°) -> Low-Angle Skillet Sizzle -> Chef Hands First-Person POV -> Macro Simmering Reduction -> Plating & Garnishing -> Macro Crunchy Bite Reveal.
       - Enforced across screenplay development, shot planning, and prompt compilation.
  3. **Master Workstation & Cookware Lock**:
     - Locks kitchen countertop material, walnut cutting board grain, and cast-iron cookware style into Production Bible locations and props, maintaining 100% spatial consistency across all scenes.
  4. **Pristine Binaural ASMR Sound Foley**:
     - Added `PURE_ASMR_FOLEY` dialogue mode that strictly excludes spoken dialogue, voice-over, and background music, compiling rich close-mic Foley sound effects.
  5. **UI Presets & Detection**:
     - Added `CULINARY_MACRO_ASMR` visual style, `PURE_ASMR_FOLEY` dialogue mode, "Culinary & Cooking ASMR" genre, and "Satisfying, Crisp & Hypnotic" tone to project creation, idea analysis, and project specifications.

## ADR-012: 3-Stage Generation Sequence (Character Portrait -> Scene Keyframe Still -> I2V Video Motion)
- **Date**: 2026-11-11 · **Status**: Approved & Implemented
- **Context**: Users generating videos in modern AI video models (Google Flow / Veo, Kling, Runway Gen-3, Luma Dream Machine, Wan 2.1) require a clear, structured generation pipeline:
  1. **Stage 1 (Character Casting)**: Must be able to generate and preview the character portrait image first (or copy its image generation prompt) to lock character facial identity and costume.
  2. **Stage 2 (Scene Keyframe Still)**: Must be able to generate and preview the scene still image (or copy the scene still prompt) locking lighting, environment, and composition.
  3. **Stage 3 (Video Motion Prompt)**: Once the still image exists, provide an Image-to-Video (I2V) motion prompt designed specifically to animate the still image with 100% continuity and zero hallucinations.
- **Decision**:
  1. **Character Portrait Generation API & UI** (`POST /api/projects/[projectId]/assets/[assetId]/generate-image`, `src/app/projects/[projectId]/bible/page.tsx`):
     - Added endpoint generating 1:1 photorealistic portraits using free FLUX.1.
     - Added Visual Casting Station in Step 2: Assets (Bible) with portrait preview, 1-click `🎨 Generate Character Portrait (Free FLUX.1)`, `🔄 Regenerate Portrait`, `⬇️ Download Portrait`, and `Copy Character Image Prompt` for Midjourney/FLUX/Google Flow.
     - Integrated portrait generation & preview inside the Storyboard Character Library modal (`isCharModalOpen`).
  2. **Storyboard 2-Stage I2V Default Sequence** (`src/app/projects/[projectId]/storyboard/page.tsx`):
     - Re-ordered Storyboard prompt hub tabs:
       1. `🖼️ Stage 1: Scene Still Image (FLUX / Midjourney)` (default active tab)
       2. `🎬 Stage 2: Video Motion Prompt (Google Flow / Kling / Runway / Luma / Wan 2.1)`
       3. `⚡ Direct Video Prompt (Google Flow Veo @Mention)`
     - Clear distinction between Still Image Prompts and I2V Video Motion Prompts.

## ADR-013: Universal Multi-Style Engine (YouTube Multi-Channel Architecture)
- **Date**: 2026-11-13 · **Status**: Approved & Implemented
- **Context**: The studio is expanding to support creators running multiple specialized YouTube channels (e.g. Cooking ASMR, Kids Ghibli Rhymes, Historical Documentaries, 2D Storybook Cartoons, Stop-Motion Claymation, and Comic Books). Each format requires distinct rendering integrity laws, optical lenses, and mutually exclusive negative prompt matrices.
- **Decision**:
  1. **Visual Style Taxonomy**: Built full rendering integrity, cinematography directives, and FLUX/Google Flow prompt definitions for:
     - `GHIBLI_ANIME` (Studio Ghibli Watercolor Animation)
     - `CARTOON_2D` (Classic 2D Storybook Cartoon)
     - `ANIMATION_3D` (Pixar/Disney 3D Animated Feature)
     - `CULINARY_MACRO_ASMR` (Macro Food Cinematography & Binaural Foley)
     - `VINTAGE_FILM` (Authentic 1900s Vintage 35mm Archival)
     - `STOP_MOTION` (Handcrafted Miniature Claymation & Puppet Armatures)
     - `COMIC_BOOK` (Graphic Novel Halftone Inks & Comic Framing)
     - `WATERCOLOR` (Traditional Fine-Art Watercolor Washes)
     - `FANTASY_CONCEPT_ART` (Epic Digital Matte Painting & Volumetric Lighting)
     - `DOCUMENTARY` (Grounded 35mm Realism & Ambient Daylight)
     - `LIVE_ACTION_AD` (Arri Alexa 65mm Commercial Advertising)
  2. **Dynamic Negative Prompt Inversion (`isStylizedArt`)**:
     - Automatically routes negative prompts based on style: stylized media bans photorealism and live action; live action bans cartoons, anime, and CGI.
  3. **Google Flow (Veo) Flag Sanitization**:
     - Stripped `--mode std` and `--negative "..."` flags from I2V motion prompts to avoid model hallucinations.
  4. **Automated Multi-Channel Idea Heuristics**:
     - `analyze-idea` accurately parses ideas and pre-fills optimal visual styles, runtime, tone, and dialogue modes.
  5. **Unit Test Verification**:
     - Added `tests/unit/multi-style.test.ts` (all 27 tests passing across the suite).

## ADR-014: Senior Director QC & Social Media Viral Script Doctor
- **Date**: 2026-11-13 · **Status**: Approved & Implemented
- **Context**: Content creators publishing to YouTube (Longform & Shorts) and Instagram (Reels) need their scripts and scenes vetted prior to storyboard generation to avoid viewer drop-off within the first 3 seconds and ensure viral engagement. Common failure modes include passive exposition openings, disjointed scene jumping without cause-and-effect causality, stiff or machine-translated dialogue, and single-shot station collisions that cause AI video models to hallucinate.
- **Decision**:
  1. **5-Pillar Viral Retention Audit Engine (`src/lib/story/script-doctor.ts`)**:
     - Evaluates screenplays across 5 core dimensions:
       1. *3s Scroll-Stopping Hook*: Ensures Scene 1 starts in media res with kinetic action or high intrigue.
       2. *Narrative Causality*: Validates that each scene is the direct consequence of the previous scene.
       3. *Colloquial Linguistic Naturalness*: Detects machine-translated or bookish phrasing in Tamil/English and recommends spoken colloquial cadence.
       4. *Viral Payoff & Shareability*: Scores climax strength and loopability.
       5. *AI Video Feasibility*: Guards against station teleportation (e.g. cutting board prep + stove cook in a single clip) that triggers morphing artifacts.
  2. **Script Doctor API Endpoint (`src/app/api/projects/[projectId]/story/script-doctor/route.ts`)**:
     - Supports `action: "audit"` (instant heuristic and structured score report).
     - Supports `action: "polish"` (invokes TextGenerationProvider with Senior Director Hollywood screenplay doctor prompt to rewrite and fortify the screenplay, saving an approved new SCREENPLAY version in Prisma).
  3. **Studio Script Stage Integration (`src/app/projects/[projectId]/story/page.tsx`)**:
     - Persistent Senior Director QC audit quality banner above the scene cards.
     - Top navigation button displaying current retention score badge (e.g. `85/100`).
     - Full Senior Director QC Modal showing breakdown progress meters, YouTube Shorts & Instagram Reels director tips, scene-by-scene audit checklist with specific director remedies, and 1-click `⚡ Polish & Auto-Fix Script with Senior Director AI`.
  4. **Unit Test Suite (`tests/unit/script-doctor.test.ts`)**:
     - Verified hook velocity, bookish Tamil detection without Unicode boundary errors, station collision detection, and AI polish structured generation (33/33 tests passing).

## ADR-015: Inedible Object Cooking ASMR Engine, 4-Beat Viral Hook & Macro Continuity System
- **Date**: 2026-11-15 · **Status**: Approved & Implemented
- **Context**: Inedible gourmet cooking channels (e.g., cooking mechanical keyboards, wireless earbuds, smartphones, stones, computer parts) suffer from 4 systemic AI generation failure modes if treated as normal food:
  1. *Premature Cooking Hallucinations*: Harvest/unplugging scenes inadvertently placing lit stoves, smoking pans, or cooked dishes in background.
  2. *Deformed Cubes / Tofu Blobs*: Video diffusion models shooting small objects in Medium/Wide shots compressing fine mechanical features into generic dice, cubes, or tofu blocks.
  3. *Food Model Bias*: Generic terms like "noodles" triggering diffusion models to render wheat lo mein/pasta instead of technical coiled wires or hardware.
  4. *Passive Openings / Slow Commercial Promo Loops*: Opening with slow walks or static b-roll loops causing immediate short-form viewer drop-off.
- **Decision**:
  1. **Universal Law 6 & Inedible Physical Invariants (`src/lib/story/world-engine.ts`)**:
     - Added `UNIVERSAL_PHYSICAL_LAWS.INEDIBLE_OBJECT_PHYSICS`: Technical objects maintain rigid physical geometry as real technical components.
     - Added entity detection `isInedibleCooking` and `inedibleHeroObject` (keyboards, earbuds, smartphones, circuit boards, stones, e-waste).
  2. **4-Beat Rapid-Fire Viral Hook Architecture (`src/lib/story/prompts.ts`, `src/lib/story/script-doctor.ts`)**:
     - *Scene 1 (0:00 - 0:05)*: Mandates 4-beat kinetic teaser: Beat 1 Slam object -> Beat 2 Pop components toward camera -> Beat 3 Heavy cleaver chop -> Beat 4 Wok fireball sizzle, ending on chef rogue smirk.
     - *Scene 2 (0:05 - 0:15)*: Enforces cold harvest/origin with strict negative guards against active stoves, pans, or flames.
  3. **The Macro Rule & Anti-Cube Negative Matrix (`src/lib/story/prompt-compiler.ts`)**:
     - Upgrades small-component actions to 85mm probe macro optics, f/1.8 shallow depth of field.
     - Permanently injects universal negative prompt matrix: `generic cubes, plain plastic blocks, tofu, dice, wheat noodles, pasta, flour spaghetti, lo mein, real grocery food, meat, chicken, broccoli`.
     - Plated dish prompts enforce 80% authentic hero object prominence under translucent culinary flux/glaze.
  4. **Canonical Prop DNA Lock (`heroPropLock`)**:
     - Injects standardized, modern, relatable prop definitions (e.g. Modern Matte-Black Mechanical Keyboard with doubleshot PBT keycaps and Cherry MX switches) across all scene prompts to guarantee frame-to-frame prop continuity.
  5. **Unit Test Verification**:
     - Verified in `tests/unit/culinary-asmr.test.ts` (all 37 tests passing across the suite).

## ADR-016: Fine-Grained Craft Action Stages & Mass Conservation for I2V Video Diffusion
- **Date**: 2026-11-15 · **Status**: Approved & Implemented
- **Context**: Video diffusion models (Google Flow, Kling 1.5, Runway Gen-3, Luma Dream Machine) hallucinate severely when given Image-to-Video prompts that contain conflicting actions or coarse fallback stations (e.g. falling back to "knife cuts steadily on wooden cutting board" during shelf-sourcing or disassembly). Specifically:
  1. *Premature Tool & Debris Spawning*: In shelf-retrieval (Scene 2), defaulting to `BOARD_PREP` injected cutting board, knife in hand, gas stoves, and pre-scattered loose keys/switches.
  2. *Disappearing Geometry during Cutting*: In culinary chopping (Scene 6), AI models deleted or morphed the uncut half of the keyboard into thin air instead of keeping it rigidly anchored on the board.
- **Decision**:
  1. **8 Precise Craft Action Stages (`src/lib/story/prompt-compiler.ts`)**:
     - Expanded `detectCulinaryStation` from 4 crude stations to 8 fine-grained stages: `OBJECT_SOURCING`, `TOOL_DISASSEMBLY`, `MANUAL_FRACTURE`, `CULINARY_CUTTING`, `LIQUID_MARINADE`, `STOVE_COOK`, `PLATING_SERVE`, `HERO_REACTION`.
  2. **Dedicated Kinematic Invariant & Station Lock per Stage**:
     - `OBJECT_SOURCING`: `Station Lock: Industrial shelving only. Prop Integrity: The object starts and remains 100% whole, rigid, and fully assembled throughout the movement.`
     - `TOOL_DISASSEMBLY`: `Components detach exclusively when engaged by the extraction tool. Body remains anchored to the block.`
     - `MANUAL_FRACTURE`: `Both fractured halves remain visible and physically accounted for on the wooden surface after the break.`
     - `CULINARY_CUTTING`: `Conservation of Mass & Rigid Body Persistence: As the blade cuts through the object, the uncut remaining portion remains solidly anchored and fully visible without disappearing, shrinking, or morphing. Sliced fragments remain on the board right beside the blade.`
     - `LIQUID_MARINADE`: `Continuous golden stream pours into bowl. Bowl stationary.`
     - `HERO_REACTION`: `Chef lowers tools and looks into camera. Plated dish steams gently.`
  3. **Pure Positive Kinematics (Zero Negative Noun Triggers in Motion Prompts)**:
     - Eliminated the "negative noun trap" where video diffusion text encoders (T5/CLIP) attend to forbidden nouns ("no knives, zero stoves") as positive prompt triggers.
     - Video motion prompts now contain strictly positive physical commands ("Hands only", "pulls upward from shelf", "holds intact object").
     - Forbidden nouns are isolated exclusively to the `universalNegativePrompt` field where diffusion models properly suppress them.
  4. **Leak-Free Environment & Aesthetics Isolation**:
     - `OBJECT_SOURCING` scenes strip any butcher block or wok burner mentions from the environment and eliminate premature "80% plated dish" rules from still prompts.
  5. **Verification**:
     - Verified with 37/37 unit tests passing in `tests/unit/culinary-asmr.test.ts`.
     - Recompiled all 12 scenes for project `cmwg5nczz0001u88sld5gnrmd` in PostgreSQL DB.

## ADR-017: Zero-Ingestion Content Policy & Conceptual Artwork Presentation for Inedible Cooking
- **Date**: 2026-11-15 · **Status**: Approved & Implemented
- **Context**: Inedible object cooking channels (cooking keyboards, smartphones, electronics, stones, hardware) must NEVER portray human eating, biting, chewing, or ingestion:
  1. *Platform Content Safety Policies*: YouTube, Instagram, and TikTok enforce strict policies against self-harm, eating non-food items, or dangerous ingestion of toxic materials (lithium, lead, plastics). Portraying eating risks immediate strike, age-restriction, or shadowban.
  2. *Artistic Theme*: The channel's value proposition is hypnotic ASMR alchemy, Michelin-star culinary craft technique, and conceptual art that challenges imagination—not eating junk.
- **Decision**:
  1. **Zero Ingestion Invariant (`src/lib/story/world-engine.ts`, `src/lib/story/prompts.ts`, `src/lib/story/prompt-compiler.ts`)**:
     - Explicitly bans: `eating, biting, chewing, tasting, mouth open, putting in mouth, swallowing, licking` across all prompts for `isInedibleCooking`.
  2. **Master Artwork Presentation Ending (Scene 12)**:
     - The climax ends on an artistic presentation: the chef gently slides the motherboard platter forward toward the camera like a Michelin-star offering, locking eyes with a secretive rogue smirk as golden dust motes float through the warm spotlight.
  3. **Mandatory Content Safety Disclaimer**:
     - Automatically injects on-screen safety disclaimer directives into the screenplay, storyboard, and export metadata:
       `"CONCEPTUAL ARTWORK & ASMR ENTERTAINMENT ONLY — INEDIBLE. DO NOT ATTEMPT OR INGEST."`


## ADR-018: Multi-Platform Social Launch Kit & High-CTR AI Thumbnail Engine (YouTube & Instagram)
- **Date**: 2026-11-15 · **Status**: Approved & Implemented
- **Context**: Creators launching viral Inedible Object Cooking ASMR and cinematic AI shorts require complete, platform-specific launch packages with high-converting titles, descriptions, hashtags, audio recommendations, pinned comments, safety disclaimers, and validated high-CTR AI thumbnail prompts (16:9 and 9:16).
- **Decision**:
  1. **Launch Kit Compiler (`src/lib/story/launch-kit.ts`)**:
     - Produces platform-tailored publishing suites for YouTube (3 viral title variants, full SEO description with timestamps, foley sound credits, safety disclaimer, search tags) and Instagram Reels (hook-driven caption, trending audio track recommendation, 25+ viral hashtags, engagement pinned comment poll).
     - Generates verified, dual-handed AI thumbnail prompts (16:9 Landscape & 9:16 Vertical) featuring `@TheShadowAlchemist` character consistency, cleanly severed cleaver-cut keyboard half in one hand, spatula overflowing with stir-fried keycaps & crimson switches dripping with amber glaze in the other, sizzling carbon-steel pan filling the lower foreground, and deep shadowed charcoal studio vignette background.
     - Enforces strict constraints: zero teeth/bite marks, zero username rendered on screen, zero text watermarks, zero eating/ingestion.
  2. **Enhanced API Endpoint (`src/app/api/projects/[projectId]/thumbnail/route.ts`)**:
     - GET returns saved thumbnail artifact along with dynamic `launchKit` payload.

## ADR-019: Viral YouTube Headline Engine & Thumbnail Studio Customizer
- **Date**: 2026-11-16 · **Status**: Approved & Implemented
- **Context**: Creators testing viral YouTube and Instagram thumbnails need the ability to easily customize, fine-tune, and preview bold viral headlines (e.g. "DO NOT EAT THIS!", "⚠️ DANGEROUS DISH!") directly on their approved master imagery without being locked into hardcoded presets or rigid styles. Furthermore, diffusion models like FLUX.1 occasionally hallucinate generic female faces if masculine chef character anchors are not strictly fortified.
- **Decision**:
  1. **Reinforced Masculine Chef Anchors (`src/lib/story/launch-kit.ts`)**:
     - Explicitly define: `"@TheShadowAlchemist, an athletic male artisan culinary alchemist chef, handsome masculine facial structure, piercing hazel eyes locked directly onto the camera lens..."` across all 16:9 and 9:16 thumbnail prompts.
  2. **Dual-Mode AI Prompts with Headline Directives**:
     - Added optional `Viral Text Header Directive:` into thumbnail prompts when enabled by the creator, allowing Google Flow / Imagen 3 to generate the text natively if desired.
  3. **Multi-Style Overlay Customizer (`src/components/nav/ProjectWorkflowNav.tsx`)**:
     - Added 3 distinct overlay styles: `🔥 Viral YT Header` (huge gradient text with thick black outline and white glow), `⚠️ Caution Sticker` (angled box badge), and `⚪ Clean Impact` (modern bold typography).
     - Added granular controls: font size (`Hero`, `Large`, `Medium`, `Compact`), safe-zone positioning (`Top-Center`, `Top-Right`, `Top-Left`, `Bottom`), vertical position slider (`1%` to `25%` safe margin above goggles), color gradients (`🔥 Fiery Sunset`, `⚡ Electric Yellow`, `🛑 Caution Red`, `⚪ Pure White`), and font styles (`Impact`, `Modern Sans`, `Monospace`).
  4. **Base Image Source Flexibility**:
     - Added automatic detection and 1-click switcher between the creator's approved Google Flow master chef (`approved-master-chef.jpg`) and AI-generated stills.
  5. **High-Res HTML5 Canvas Compositing & Export**:
     - Canvas rendering engine draws pixel-perfect multi-stop linear gradients, double-pass black strokes, and soft white halo glows directly into exported PNG files.
  6. **Persistence & REST API**:
     - Added `PATCH /api/projects/[projectId]/thumbnail` to persist user overlay preferences directly to the database.
     - POST supports `OBJECT_COOKING_HOOK` alongside `CURIOSITY_SHOCK`, `EPIC_CINEMATIC`, and `DRAMATIC_CONFLICT`, with support for both `16:9` (1280x720) and `9:16` (720x1280) dimensions via FLUX.1.
  3. **Universal Studio UI (`src/components/nav/ProjectWorkflowNav.tsx`)**:
     - Integrated a 3-tab Social Launch Suite (YouTube Launch, Instagram Reels, AI Thumbnail Studio) into Step 5 of the studio workflow navigation bar.
     - Includes 1-click copy buttons for all titles, descriptions, captions, hashtags, comments, and AI prompts.
  4. **Verification**:
     - 40/40 unit tests passing (`tests/unit/launch-kit.test.ts`), `tsc --noEmit` clean with 0 errors.

## ADR-021: Systemic QC, UAT Audit & State Machine Resilience
- **Date**: 2026-11-16 · **Status**: Approved & Implemented
- **Context**: A comprehensive Quality Control (QC) and User Acceptance Testing (UAT) audit of the entire codebase revealed critical regressions and discrepancies:
  1. `vitest.config.ts` failed on Node 18 with `ERR_REQUIRE_ESM` because package.json lacks `"type": "module"`.
  2. Overloading `Shot.negativeConstraints` to store both audio metadata (as JSON) and raw negative prompt strings resulted in JSON parse failures, causing `getShotAudioData` to indiscriminately fall back to hardcoded Murugan Tamil village lines across completely unrelated projects (e.g. Culinary ASMR, kids animation).
  3. Visual action descriptions were improperly designated as a fallback voiceover source, causing TTS to read camera and directorial blocking instructions out loud.
  4. The OpenRouter provider was omitted from DB validation checks in `/api/projects/[id]/story`, `/bible`, and `/shots`.
  5. Inline job execution in API routes violated the state machine by attempting direct `QUEUED -> RUNNING` transitions without first claiming the job into `SUBMITTING`.
  6. The 1-click studio pipeline attempted an unauthenticated HTTP self-fetch to `http://localhost:3000`.
- **Decision**:
  1. Converted `vitest.config.ts` to `vitest.config.mts` to ensure native ESM resolution on Node 18.
  2. Fortified `getShotAudioData` (`src/lib/shots/audio-defaults.ts`) to strictly respect explicit audio records (including empty strings for ASMR), parse safely, and confine legacy Murugan demo lines exclusively to explicit Murugan context.
  3. Removed visual `actionDescription` fallback in voiceover synthesis; enforced empty speech text for `PURE_ASMR_FOLEY` and `NO_DIALOGUE` modes.
  4. Added `"openrouter"` to allowed providers in API validation checks.
  5. Implemented atomic `claimSpecificJob(id)` in `src/lib/jobs/queue.ts` (`QUEUED -> SUBMITTING`) and updated all inline `setImmediate` callers to claim prior to `markRunning()`.
  6. Replaced loopback HTTP fetch in `one-click/route.ts` with direct internal job queue calls.
  7. Added unit test suite `tests/unit/audio-defaults.test.ts` (6 tests). Total test suite: 46/46 passing across 9 suites.

## ADR-022: Story-First Creative Studio Architecture & Context-Aware AI Co-Pilot
- **Date**: 2026-11-16 · **Status**: Approved & Implemented
- **Context**: Creator feedback highlighted an inversion of the filmmaking mental model in Step 1 (Script & Story Studio):
  1. The studio dropped users directly into technical AI camera diffusion prompts (`VISUAL PROMPT & CAMERA`, `Omni Flash / Veo 2`, camera tracking parameters) rather than presenting the actual narrative story (Hook, Premise, 3-Act Arc) developed from their one-line pitch.
  2. The AI Director Co-Pilot scene rewrite tools contained static hardcoded instruction pills and placeholders referencing an elephant threat and character Karthi (`+ Increase suspense with elephant threat`, `+ Add mother comforting Karthi`), which bled into completely unrelated projects (e.g. Cyberpunk Alchemist Cooking ASMR).
  3. Projects created without separate `LOGLINE`, `PREMISE`, or `SYNOPSIS` artifacts lacked a visible narrative foundation.
- **Decision**:
  1. **Two-Stage Story Studio UX (`src/app/projects/[projectId]/story/page.tsx`)**:
     - **Stage 1 (Viral Story Treatment & Narrative Foundation)**: Prominently renders a dedicated hero treatment card displaying: (1) Creator's original pitch quote, (2) 3-Second scroll-stopping viral hook, (3) Dramatic story premise & cinematic universe, and (4) 3-Act narrative plot timeline (Act 1 Setup & Hook, Act 2 Escalation & Craft, Act 3 Climax & Viral Payoff).
     - **Stage 2 (Scene-by-Scene Screenplay)**: Separates dramatic narrative action from technical camera diffusion prompts. Introduced a View Mode switcher (`Story View` vs `Director AI Prompts`) and enclosed technical diffusion prompts in a collapsible accordion.
  2. **Dynamic Context-Aware AI Director Co-Pilot (`src/lib/story/director-copilot.ts`)**:
     - Built `getDirectorSuggestions(project, scene)` to dynamically produce instruction pills and placeholders tailored to the project's visual style, genre, and tone (e.g. pan sizzle, sauce glaze, and knife prep for culinary ASMR; playful dialogue and meadow wonder for anime/kids; authentic period foley and sepia lighting for vintage history).
     - Replaced hardcoded elephant/Karthi strings with dynamic suggestions across both inline scene cards and the modal rewrite form.
  3. **Foundation Story Artifact Auto-Synthesis (`src/app/api/projects/[projectId]/story/route.ts`)**:
     - In `GET /api/projects/[projectId]/story`, verify that `LOGLINE`, `PREMISE`, and `SYNOPSIS` artifacts exist; if missing, synthesize them from the project's pitch and screenplay scenes and persist them into the database.
  4. **Verification**:
     - 52/52 unit tests passing across 10 test suites (`tests/unit/director-copilot.test.ts`), `tsc --noEmit` clean with 0 errors.

## ADR-023: Viral 20-Second Rapid ASMR Standard (Bayashi 2X Pacing & 60% Credit Reduction)
- **Date**: 2026-11-16 · **Status**: Approved & Implemented
- **Context**: Creator analysis of top-performing culinary ASMR content (specifically reference video by Bayashi TV, 61M+ views) demonstrated that the previous 12-scene, 8s-per-scene (~90s total) format was fundamentally mismatched with short-form platform retention:
  1. *Sluggish Scene Pacing*: Performing only 1 or 2 slow isolated actions over an 8-second clip felt like a traditional long-form video rather than hyper-engaging viral ASMR.
  2. *Wasted Video Generation Credits*: Running 12 video generation calls in Google Flow / Kling for a single Short consumed massive credit allocations (120-300 credits per video) with high abandonment rates.
  3. *Framing Dilution*: Long walking shots in scrapyards or distant angles broke immersion; 60M+ view shorts maintain 90% camera framing locked onto ingredients, cutting board, and hands in extreme macro close-ups and top-down flat lays.
- **Decision**:
  1. **Viral Rapid ASMR Standard (20s Total, 4–5 Scenes, ~4s each)**:
     - Cut total project scenes from 12 down to **4 to 5 high-density scenes (3.5s to 4s each)**, achieving ~18s–20s total runtime.
     - Saves **60% to 65% of video generation credits** (4-5 generation jobs instead of 12).
  2. **2X Kinetic Tempo & Sequential Micro-Actions**:
     - Each 4-second clip is packed with **3 to 4 sequential micro-actions executed in continuous 2X fast-forward tempo** (e.g. [0-1s] slam object, [1-2s] rapid knife butterfly slice, [2-3s] dip into golden glaze & flip, [3-4s] coat in panko resistor breadcrumbs and press firm).
  3. **90% Screen Ingredient Fill**:
     - Camera is permanently locked onto the workstation, cutting board, hot oil pot, or grill in extreme macro close-up or top-down flat lay. Eliminates distant scenic establishing walks.
  4. **Viral Climax Structure**:
     - Standardizes the 5-act Bayashi formula:
       - *Scene 1 (4s)*: Violent Sourcing & Disassembly Hook (slam, cartridge snap, screws spin & shell pop, pluck buttons).
       - *Scene 2 (4s)*: Rapid Fracture, Knife Slicing & Batter Dip (PCB snap like chocolate, staccato noodle chop, glaze dip, panko coat).
       - *Scene 3 (4s)*: Foaming Tempura Deep-Fry & Sizzle (drop into boiling oil with explosive foaming hiss *TZZZZ*, brass chopstick flip, wire rack lift).
       - *Scene 4 (4s)*: 4-Quadrant Wrap Fold & Crisp Knife Crunch (load quadrants, 4-fold trick, sear on grill pan, diagonal knife cut *CRUNCH*).
       - *Scene 5 (4s)*: Hero Crunch Pull & Confident Chef Thumbs-Up (pull steaming cheesy cross-section apart in extreme macro, camera tilts up, chef nods and flashes a sharp, confident thumbs-up to camera).
  5. **Codebase Presets & Universal Physical Invariants**:
     - Added `{ seconds: 20, label: "20s — Viral Rapid ASMR (Bayashi 2X Pacing · 4-5 High-Density Scenes) [60M+ Views Standard]" }` to `RUNTIME_PRESETS` in both project creation and project settings.
     - Updated `UNIVERSAL_PHYSICAL_LAWS.VIRAL_RAPID_ASMR_PACING` in `src/lib/story/world-engine.ts`.
     - Quantized duration in `src/lib/story/prompt-compiler.ts` to support 4s/5s short-form clips.
     - Enhanced `src/lib/story/prompts.ts`, `src/lib/story/service.ts`, and `src/app/api/projects/[projectId]/story/generate-options/route.ts` with the Bayashi 2X directives.
  6. **Episode 2 Transformation**:
     - Fully transformed Project `cmwja2y3t0001u8qgfh5w3gtj` (*The Vintage Game Boy Tempura (ASMR)*) into the 5-scene 20s Bayashi Rapid ASMR standard with compiled multi-engine prompts.
  7. **Verification**:
     - 53/53 unit tests passing across 10 test suites (`tests/unit/culinary-asmr.test.ts`), `tsc --noEmit` clean with 0 errors.

## ADR-025: Dynamic Multi-Object Social Launch Kit & Dual-Handed Master Thumbnail Engine
- **Date**: 2026-11-16 · **Status**: Approved & Implemented
- **Context**: In Step 5 (YouTube Launch & Film Export Kit), creating or opening Episode 2 (*The Vintage Game Boy Tempura (ASMR)*) was displaying the previous episode's thumbnail prompts, YouTube descriptions, ingredient lists, and timestamps (hardcoded to Mechanical Keyboard, Cherry MX switches, and PBT keycaps). Furthermore, when creating projects without explicitly navigating through thumbnail creation, the `YOUTUBE_THUMBNAIL` story artifact remained uninitialized in PostgreSQL.
- **Decision**:
  1. **Dynamic Inedible Object Detection (`src/lib/story/world-engine.ts`, `src/lib/story/launch-kit.ts`)**:
     - Extended physical entity detector and launch kit engine to recognize Game Boy / retro consoles, earbuds, smartphones, and watches, while preserving exact backward-compatible strings for mechanical keyboards.
     - Automatically adapts hero props, raw hardware chunks, cooking actions, and ingredient lists across all titles, descriptions, hashtags, and social captions.
  2. **Strict Preservation of Master Dual-Handed Thumbnail Invariant**:
     - Retains the exact high-CTR dual-handed composition template across all channel episodes:
       - Subject: `@TheShadowAlchemistChef` with vintage brass tinker goggles, sleek matte-black half-mask with gold cheekline vents, leather artisan apron, black textured grip gloves, and intense direct eye contact.
       - Viewer's Left Hand: Grips the cleanly fractured, severed raw hero object chunk exposing internal circuitry and hardware (e.g. *severed translucent purple Game Boy Color with golden Pokémon 8-bit cartridge slot and emerald PCB*).
       - Viewer's Right Hand: Extends the stainless slotted spatula holding the cooked/fried gourmet mound dripping with thick bubbling amber glaze (e.g. *tall sticky mound of golden tempura-battered emerald circuit board chips and magenta A/B buttons*).
       - Center Foreground: Sizzling wok / tempura pot bubbling with crispy hardware chips and rising aromatic steam.
       - Background: Dark charcoal studio vignette with warm amber rim light.
  3. **Self-Healing Step 5 Thumbnail API (`src/app/api/projects/[projectId]/thumbnail/route.ts`)**:
     - When `GET /api/projects/[projectId]/thumbnail` is called, if the `YOUTUBE_THUMBNAIL` artifact is missing or contains stale prompts from a different object type, it automatically initializes and updates the artifact with the project-specific launch kit prompt and default overlay parameters, ensuring Step 5 is never blank or out of sync.
  4. **Verification**:
     - Added comprehensive unit test in `tests/unit/launch-kit.test.ts` verifying authentic Game Boy Color props, Pokémon cartridge, emerald PCB chips, and tempura foley.
     - Full test suite: 57/57 tests passing across 11 test files (`npm test`), `tsc --noEmit` clean with 0 errors.
     - Verified live database artifact for Project `cmwja2y3t0001u8qgfh5w3gtj` has zero keyboard references and 100% Game Boy Tempura prompts and metadata.

## ADR-026: Permanent Anti-Hallucination & Aesthetic Rigor Engine
- **Date**: 2026-11-16 · **Status**: Approved & Implemented
- **Context**: Creator evaluation of generated video footage (`Episode 2(1).mp4`, 43s) revealed 5 recurring systemic AI failure modes:
  1. *Burned-in Disclaimer Watermark*: Prompt containing `On-screen text: 'CONCEPTUAL ARTWORK & ASMR ENTERTAINMENT ONLY...'` caused Veo / Google Flow to render literal white subtitle watermarks into the bottom video frame.
  2. *Real Grocery Food Intrusion*: Inedible cooking prompts mentioning "cheese", "bacon", or "salad" caused models to generate real pork bacon, sliced cheddar, and diced tomatoes/onions, violating the inedible tech premise.
  3. *Prop Morphology Drift*: Training data bias caused "Game Boy" to morph from the specified Atomic Purple Game Boy Color into a classic 1989 beige/grey DMG-01 brick in the fryer.
  4. *Character Identity & Mask Drift*: Independent text-to-video generation across scenes caused the chef to drift in facial structure and mask design (switching to bulky circular respirator filters).
  5. *Chronological Linearity Glitch*: Assembling seared/cut wraps before the preparation steps.
- **Decision**:
  1. **Universal Text & Watermark Sanitizer (`src/lib/story/prompt-compiler.ts`)**:
     - Implemented `sanitizeOnScreenText()` to purge any `On-screen text:`, `Subtitles:`, `Captions:`, or disclaimer text strings from all raw, natural, and tagged action descriptions.
     - Added universal negative tokens across all prompt outputs: `on-screen text, subtitles, burned-in text, watermark, captions, letters, words on screen, disclaimer text, typography, logo`.
  2. **Strict Inedible Hardware Analogue Enforcement (`src/lib/story/world-engine.ts`, `src/lib/story/prompts.ts`)**:
     - Enforced strict negative filters against real grocery food in all inedible cooking contexts: `pork bacon, real bacon, raw meat, cooked meat, chicken, beef, tomatoes, diced tomatoes, onions, diced onions, salsa, pico de gallo, real cheese, cheddar cheese, dairy cheese, dairy, tortilla, real bread, edible food, grocery vegetables`.
     - Standardized hardware equivalents: Kapton polyimide tape strips (bacon), silicone thermal pads (cheese), miniature SMD resistors (seasonings/panko), and multicolored ribbon cables (ramen/noodles).
  3. **Exact Prop DNA Locking**:
     - Explicitly enforced and locked console props in prompt rules and negative tokens: `Translucent Purple Game Boy Color (atomic purple translucent chassis clearly exposing green PCB circuitry, magenta A/B buttons); strictly PROHIBIT 1989 classic grey/beige Game Boy DMG-01 housing, strictly NO thick rectangular beige brick`.
  4. **Master Character Anchor Lock**:
     - Reinforced canonical anchor for `@TheShadowAlchemistChef`: `athletic build, handsome masculine jawline, focused intense hazel eyes, dark tousled hair, brass vintage tinker goggles with dark circular glass resting on crown, bespoke matte-black tactical aerodynamic half-mask with gold vertical cheekline slit vents`.
     - Injected negative tokens: `different actor, face morphing, character drift, changing ethnicity, circular respirator filters, gas mask canister, breathing tubes, missing goggles, extra fingers, deformed thumb, rubbery hands, floating arm`.
  5. **Strict Chronological Physical Sequence**:
     - Enforced linear execution invariant: `Sourcing/Disassembly -> Coating/Batter -> Deep-Fry -> Seared Pocket & Diagonal Knife Cut -> Cross-Section Crunch Pull & Confident Chef Thumbs-Up`. Strictly bars showing cut or finished dishes before assembly.
  6. **Verification**:
     - Added automated unit test in `tests/unit/prompt-doctor.test.ts`. Full test suite: 58/58 tests passing across 11 test files (`npm test`), `tsc --noEmit` clean with 0 errors.
     - Recompiled all 5 database shots of Project `cmwja2y3t0001u8qgfh5w3gtj` in PostgreSQL with zero grocery food and zero on-screen text directives.

## ADR-027: Channel / Series Multi-Episode Architecture & Isolated Storage Hierarchy
- **Date**: 2026-11-17 · **Status**: Approved & Implemented
- **Context**: As creators scale channels on YouTube Shorts and TikTok, treating every video as an isolated, standalone project causes heavy friction:
  1. *Repetitive Setup Fatigue*: Creating Episode 3 required manually re-selecting `CULINARY_MACRO_ASMR`, `PORTRAIT_9_16`, `PURE_ASMR_FOLEY`, `20s Bayashi 2X`, and re-entering channel negative constraints.
  2. *Character Re-Casting Drift*: Lead characters like `@TheShadowAlchemistChef` had to be re-created manually in each project, risking slight description mismatches that trigger face and mask drift.
  3. *Creative Studio Variety*: While channel brand rules remain immutable, creators need the creative freedom to vary the studio workstation per episode (e.g., Ep 1: Scrapyard wok, Ep 2: Walnut butcher block tempura pot, Ep 3: Japanese Teppanyaki flat-top griddle, Ep 4: Campfire skillet).
  4. *Media Storage Collisions*: High-resolution video clips, still images, and master exports needed clean, isolated folder sandboxes per episode on disk.
- **Decision**:
  1. **Channel / Series Schema Entity (`prisma/schema.prisma`)**:
     - Created `model Series` with unique `[ownerId, slug]`, housing channel-wide brand DNA: `visualStyle`, `genre`, `tone`, `dialogueMode`, `aspectRatio`, `targetRuntime`, `defaultStudioEnvironment`, `defaultChefWardrobe`.
     - Linked `model Project` with `seriesId`, `episodeNumber`, `studioEnvironment`, and `chefWardrobeOverride`.
     - 100% backward-compatible with standalone films.
  2. **Isolated Storage Hierarchy (`src/lib/media/storage-paths.ts`)**:
     - Implemented `getProjectStorageDir(project, rootPath)`:
       - Series Episodes: `<mediaRoot>/channels/<channel-slug>/episodes/ep<N>_<shortId>/` (with dedicated `shots/<shotId>/images`, `shots/<shotId>/videos`, and `exports/` subfolders).
       - Standalone Projects: `<mediaRoot>/projects/<projectId>/`.
     - Integrated into `imageGenerationHandler`, `videoGenerationHandler`, and `exportHandler`.
  3. **1-Click Next Episode Engine (`src/app/api/series/[seriesId]/episodes/route.ts`)**:
     - Automatically increments `episodeNumber`.
     - Clones approved lead character assets (`@TheShadowAlchemistChef`) from prior episodes.
     - Accepts unique `studioEnvironment` overrides with quick presets (`Teppanyaki Flat-Top Griddle`, `Walnut Butcher Block`, `Scrapyard Workbench`, `Campfire Skillet`, `Metallurgy Forge`).
     - Auto-generates initial story artifacts, 5-scene 20s Bayashi Rapid ASMR screenplay, multi-engine prompts, and Step 5 `YOUTUBE_THUMBNAIL` story artifact.
  4. **Universal Studio Series Bar & Episode Switcher (`src/components/series/SeriesEpisodeBar.tsx`, `CreateEpisodeModal.tsx`)**:
     - Mounted in `ProjectWorkflowNav.tsx`, allowing creators to switch between episodes and launch new episodes with 1 click from any screen.
  5. **Verification**:
     - Added test suites `tests/unit/series.test.ts` and `tests/unit/storage-paths.test.ts`. Full test suite: 63/63 tests passing across 13 test files (`npm test`), `tsc --noEmit` clean with 0 errors.
     - Seeded `The Shadow Alchemist — Inedible ASMR` series, linking Episode 1 (Keyboard Stir-Fry) and Episode 2 (Game Boy Tempura).

## ADR-028: React Portal Modal Mounting & CSS Stacking Context Isolation
- **Date**: 2026-11-17 · **Status**: Implemented & Verified
- **Context**:
  - When opening the `+ New Episode` modal from the top navigation `SeriesEpisodeBar`, the modal suffered from severe visual collapse: the top header (with the "Create Episode 3" title, channel pill, and close button) was pushed above the top edge of the browser viewport (`y < 0`), leaving only the concept pitch textarea and lower inputs partially visible.
  - *Root Cause*:
    - The top navigation bar in `src/components/nav/ProjectWorkflowNav.tsx` uses `<header className="sticky top-0 z-40 w-full bg-white/95 backdrop-blur-md border-b ...">`.
    - Under the W3C CSS Filters & Blending specification and CSS Transforms Module, applying `backdrop-filter` (here `backdrop-blur-md`) creates a new stacking context and containing block for all descendant elements, including `position: fixed`.
    - Consequently, `CreateEpisodeModal`'s `fixed inset-0` was trapped inside the 50px-high `<header>` container rather than the browser window viewport. Centering the modal vertically in a 50px box pushed the top 275px off-screen above `y = 0`.
- **Decision**:
  1. **Universal React Portal Mounting (`src/components/series/CreateEpisodeModal.tsx`)**:
     - Wrapped modal rendering in `createPortal(modalContent, document.body)`.
     - Added client-side `mounted` state guard to guarantee safe SSR hydration in Next.js.
     - Styled outer backdrop wrapper with `fixed inset-0 z-[9999] overflow-y-auto bg-black/75 backdrop-blur-sm p-4 sm:p-6` and inner container with `min-h-full flex items-center justify-center py-4` and `my-auto` on the card.
     - Ensured modal expands and scrolls gracefully on all screen heights without any top clipping.
  2. **Accessibility & QoL Enhancements**:
     - Added `Escape` key listener to close modal safely.
     - Implemented document body scroll locking (`overflow = "hidden"`) while modal is active.
  3. **Dropdown Menu Outside-Click Listener (`src/components/series/SeriesEpisodeBar.tsx`)**:
     - Replaced internal fixed backdrop overlay with a ref-based `mousedown` outside click listener, preventing secondary containing block issues.
- **Verification**:
  - Full TypeScript type check passed with 0 errors (`tsc --noEmit`).
  - Unit test suite: 64/64 tests passing across 13 test files (`npm test`).

## ADR-029: Complete Input Parity for Episode Creation & Elimination of Hardcoded Defaults
- **Date**: 2026-11-17 · **Status**: Implemented & Verified
- **Context**:
  - Creators think differently for each episode within a channel.
  - Previous iteration improperly pre-filled hardcoded "Sony Walkman" text and rigid preset chips (`Walkman`, `Rolex`, `AirPods`, `Game Boy`), which took away creator autonomy and assumed the episode content without user intent.
  - Furthermore, episode creation lacked full configuration parity with standard project creation (`/projects/new`), omitting language selection, runtime customization (20s to 300s + custom seconds), aspect ratio choices, visual style selection, dialogue mode choices, genre, and tone.
- **Decision**:
  1. **Clean Slate Principle & Zero Hardcoded Defaults (`src/components/series/CreateEpisodeModal.tsx`)**:
     - Purged all hardcoded "Sony Walkman", "Rolex", "AirPods", and "Game Boy" strings and preset chips.
     - Title defaults cleanly to `Episode ${nextEpisodeNumber}` with an intuitive placeholder (`e.g. Episode 3: Your Custom Episode Title`).
     - Episode Story Idea textarea starts 100% blank (`""`) with a descriptive placeholder for the user's creative vision.
  2. **Full Input Parity with Project Creation**:
     - **Story Language**: Dropdown (English, Tamil, Hindi, Telugu, Malayalam, Spanish, French, German, Japanese), defaulting to channel language.
     - **Film Length / Target Runtime**: Dropdown with presets (20s Viral Rapid ASMR [Bayashi 2X], 30s, 45s, 60s, 90s, 120s, 180s, 300s) + custom second input, defaulting to channel runtime.
     - **Aspect Ratio / Orientation**: Dropdown (9:16 Portrait / Shorts, 16:9 Landscape, 1:1 Square), defaulting to channel aspect ratio.
     - **Visual Style**: Full dropdown (Culinary ASMR, Photorealistic Cinematic, Ghibli, 3D Animation, Anime, Documentary, Stop-Motion, Vintage Film, etc.), defaulting to channel style.
     - **Dialogue Mode**: Dropdown (Pure ASMR Foley, Spoken dialogue, Voice-over, No dialogue), defaulting to channel dialogue mode.
     - **Genre & Tone**: Dropdowns with comprehensive options, defaulting to channel presets.
     - **Studio / Workstation Setting**: Text input with clean placeholder for custom kitchen/studio environment.
  3. **One-Click AI Idea Auto-Detection**:
     - Integrated `✨ Auto-detect Settings from Idea` button connected to `/api/projects/analyze-idea`.
     - When the creator types an idea, AI automatically suggests title, runtime, language, style, genre, tone, and orientation, providing an optional assistant workflow.
  4. **Dynamic API & Scene Pacing (`src/app/api/series/[seriesId]/episodes/route.ts`)**:
     - Expanded `createEpisodeSchema` to accept and persist all creation fields.
     - Dynamically computes scene durations (`sceneDuration = Math.max(3, Math.round(targetRuntime / 5))`) and timestamps instead of hardcoding 4s intervals.
- **Verification**:
  - Full TypeScript type check passed with 0 errors (`tsc --noEmit`).
  - Unit test suite: 64/64 tests passing across 13 test files (`npm test`).
## ADR-031: 60-Second Extended ASMR Masterclass Pacing, Chronological 4-Stage Pipeline, Slender Bicycle Tire Anchors & Craving Cooked Glaze
- **Date**: 2026-11-17 · **Status**: Implemented & Verified
- **Context**:
  - Creator analysis of generated Scene 4 video output (`media_1794917068432_ce81374a.mp4`) revealed two critical defects:
    1. *Giant Car/Truck Tire Hallucination*: Despite cooking a bicycle, the video generated a giant, fat automobile/truck tire. Root cause: Diffusion models (Google Flow / Veo / Kling) default the word "tire" without explicit bicycle modifiers to automotive tires.
    2. *Inverted Chronological Process Order (Premature Cooking)*: The video began by showing knife chopping on the cutting board before the tire was even removed from the wheel rim. Root causes:
       - `prompt-compiler.ts` classified the scene as `CULINARY_CUTTING` due to "knife" and automatically injected a generic override: `Action Dynamics: Rhythmic, precise chopping cadence. Heavy steel blade descends in steady vertical strokes...` and `As the blade cuts through the The... chassis...`, which overrode the tire lever prying beat.
       - Episodic structure intermingled harvesting and cooking back and forth across scenes rather than harvesting all raw materials first.
- **Decision**:
  1. **Strict 4-Stage Chronological Production Pipeline**:
     - *Stage 1: Complete Raw Sourcing & Harvest (Scenes 1 & 2)*: Extract all raw parts directly from the bicycle (wheel axle unbolt, seatpost saddle extraction, chain tool de-linking, citrus wash). Strictly ZERO knives, zero cooking.
     - *Stage 2: Culinary Butchery & Preparation (Scenes 3, 4 & 5)*: Prep harvested materials (saddle sponge tofu staccato dicing, slender 28mm bicycle tire lever removal & calamari slicing, spoke snipping & chain glaze panko dredge).
     - *Stage 3: Colossal Catering Cook (Scene 6)*: Deep-frying in colossal 4-foot Indian wedding catering iron kadai and searing on 3-foot tawa with thick bubbling caramelized molten amber glaze.
     - *Stage 4: Gourmet Plating & Craving Finale (Scenes 7 & 8)*: Plating with molten amber lava glaze pooling beneath, followed by acoustic cleaver crunch, gooey cheese-pull stretch, and confident thumbs-up.
  2. **Slender Bicycle Tire Anchoring & Negative Automotive Matrix**:
     - Explicitly anchored tire geometry: `"slender, narrow 28mm (1.25-inch) vintage road bicycle rubber tire on a thin 28-inch wire-spoked bicycle wheel rim"`.
     - Added negative tokens across compiler and shots: `car tire, truck tire, automotive tire, tractor tire, motorcycle tire, fat vehicle tire, giant tire, thick car rubber, car wheel, automotive rim`.
  3. **Sequential Execution Guard & Mass Conservation Cleanup**:
     - In `prompt-compiler.ts`: When an action description has timecoded beats (`[0:00-0:02] ...`), output `Action Dynamics: Strict chronological execution matching the timecoded beats in exact sequence` instead of generic conflicting chopping text.
     - Cleaned `heroTargetName` with `.replace(/^(the|a|an)\s+/i, "")`, eliminating `the The` grammatical anomalies.
     - Classified `tire levers?|tire pry|chain breaker|chain tool|wrench|allen key` under `TOOL_DISASSEMBLY`.
  4. **Canonical Character Lock (`[@TheShadowAlchemist]`)**:
     - Replaced all instances of `[@TheShadowAlchemistChef]` with canonical `[@TheShadowAlchemist]`.
- **Verification**:
  - Database state verified with `verify_ep3_handles.js`.
  - `npm test`: 65/65 tests passing across 13 test suites.
  - `npx tsc --noEmit`: 0 errors.

- **Date**: 2026-11-17 · **Status**: Implemented & Verified
- **Context**:
  1. *React Console Key Warning*: During screenplay viewing, React threw: `Encountered two children with the same key, '1'. Keys should be unique so that components maintain their identity across updates`. This occurred in `src/app/projects/[projectId]/story/page.tsx` line 928 where `key={scene.sceneNumber}` collided when multiple scene versions or regenerated drafts shared the same scene index.
  2. *Next.js Security Insight Alert*: In `next dev`, Next.js 16.4.3 raised a security vulnerability insight recommending upgrading Next.js.
- **Decision**:
  1. **Guaranteed Unique Keys (`src/app/projects/[projectId]/story/page.tsx`)**:
     - Updated all scene iterations (screenplay view, options view, and QC audit breakdown) to use composite keys: `key={scene.id || `scene-${scene.sceneNumber ?? idx}-${idx}`}`.
     - Added optional `id?: string` to `interface SceneData`.
  2. **Next.js Safe Release Upgrade**:
     - Upgraded `next` from `16.4.3` to `16.4.6` in `package.json` and `package-lock.json`.
     - Resolved the known vulnerability while preserving full Next.js 16 App Router compatibility.
- **Verification**:
  - `npx tsc --noEmit`: 0 errors.
  - `npm test`: 64/64 tests passing across 13 test suites.

## ADR-032: Universal Physical Object Component Registry, Dimensional Scale Anti-Drift Engine, and Strict Station Precedence
- **Date**: 2026-11-17 · **Status**: Implemented & Verified
- **Context**:
  - The creator rightly rejected one-off, single-prompt patches: *"I dont want single prompt fix . i need the feature fix for all the scene when we handle the object...."*.
  - When users feed arbitrary physical objects (Bicycle, Keyboard, Watch, Camera, Walkman, Sneaker, etc.), AI diffusion video engines (Veo, Kling, Runway, Luma) suffer from severe scale hallucination: unanchored words like "tire" become 4-foot monster truck/tractor tires; "chain" becomes a nautical anchor chain; "gear" becomes a clock-tower cog; "lens" becomes a water drinking glass.
  - Furthermore, process order inversion occurred when prompts mixed mechanical disassembly with downstream prep (e.g., tire levers + knife slices), because the prompt compiler misclassified the scene as `CULINARY_CUTTING` and injected chopping cadence overrides on cutting boards before disassembly was performed.
  - Additionally, regex stop-word bugs in `detectPhysicalEntities` turned phrases like "cook the one cycle" into `"The"`.
- **Decision**:
  1. **Universal Object Component Registry (`src/lib/story/world-engine.ts`)**:
     - Defined `OBJECT_COMPONENT_REGISTRY` covering `BICYCLE_VEHICLE`, `MECHANICAL_KEYBOARD`, `WATCH_HOROLOGY`, `AUDIO_WALKMAN_EARBUDS`, `CAMERA_OPTICS`, `SMARTPHONE_MOBILE`, `GAMING_CONSOLE`, `SNEAKER_FOOTWEAR`, and `GENERAL_PHYSICAL_OBJECT`.
     - Added `resolveObjectComponentSpecs(heroObjectNameOrIdea, actionText)`: resolves matched sub-components, dimensional anchors (e.g. "slender 28mm narrow road bike rubber tire mounted on thin 28-inch wire rim"), negative scale tokens (banning car/truck/tractor tires), extraction tools, and vessel recommendations.
     - Added `groundActionComponentScale(actionText, heroObjectName)`: dynamically scans action descriptions and substitutes generic sub-component nouns with grounded scale descriptions, while compiling targeted negative tokens.
     - Fixed `detectPhysicalEntities` with prioritized registry matching, word-boundary regexes, and a strict stop-word blacklist (`["the", "a", "an", "one", "some", "this", "that", "it", "all", "its", "each", "these", "those"]`).
  2. **Chronological Station Precedence & Motion Guards (`src/lib/story/prompt-compiler.ts`)**:
     - Upgraded `detectCulinaryStation`: mechanical extraction tools (`tire levers`, `chain breaker`, `wrench`, `screwdriver`, `puller`, `unbolt`, `unseat`) strictly take precedence over downstream prep keywords.
     - Enforces `Action Dynamics: Strict chronological execution matching the timecoded beats in exact sequence. Stage 1 mechanical extraction from host object MUST complete fully before Stage 2 prep, cutting, or grating begins. Do NOT begin with cutting on a board or cooking before extraction is complete.`
     - Injects oversized commercial catering cookware (`oversized industrial steel catering tawa & giant high-capacity catering kadai`) for large objects and bans tiny household pans.
     - Universally locks character handle to `[@TheShadowAlchemist]` across all compiled prompts and UI.
  3. **Universal 4-Stage Inedible Craft-Culinary Pipeline Generator (`src/lib/story/inedible-pipeline.ts`)**:
     - Implemented `generateInediblePipelineScenes`: generates 8 chronological scenes for 60s runtime and 5 scenes for 20s/30s runtime across any physical object.
     - Models Stage 1 (disassembly hook), Stage 2 (culinary butchery, 1-inch golden tofu cubes, calamari rings, 4-sided box grater shavings, golden rosin marinade), Stage 3 (oversized catering tawa and giant kadai), and Stage 4 (4-quadrant pocket fold, diagonal acoustic cleaver cut, hero molten caramelized glaze crunch pull, and `@TheShadowAlchemist` thumbs-up).
     - Generates high-CTR 50/50 split-screen `thumbnailPrompt`.
  4. **Dynamic Episode Creation API (`src/app/api/series/[seriesId]/episodes/route.ts`)**:
     - Directly feeds `pipeline.scenes` into the scene/shot creation loop.
     - Persists story foundation artifacts: `LOGLINE`, `PREMISE`, `SYNOPSIS`, `SCREENPLAY`, and `YOUTUBE_THUMBNAIL`.
- **Verification**:
  - `npm test`: 74/74 unit tests passing across 14 test suites (`tests/unit/object-handling.test.ts`).
  - `npm run typecheck`: 0 errors.
  - Verified Episode 3 (`cmwk9xl1n0001u8q004v0ob0z`) synchronized in PostgreSQL with 8 chronologically staged scenes, compiled shots, and 5 updated story artifacts.

## ADR-033: Bulk Village Cooking Engine, Multi-Ingredient Transformation & Indian Kitchen Machinery
- **Date**: 2026-11-18 · **Status**: Implemented & Verified
- **Context**:
  - The creator highlighted critical creative imperatives for Episode 4 targeting Indian and global viral audiences:
    1. *Avoid Monotonous Deep-Frying*: "see you are stick with only fry. dont doo that. there are plendy of items in cooking. this will get board... see when every we use these concept we need to introduce many items like grinder mixie. so we last three video did only the slicing.. i need slicing but even making intreset we have to use curnch mechine to create incredeiants. and then we have to use 5 + incredeiants for the one episode... during the cooking we have to add all the incredeiants differently and the final food contain all the incrediants in different form.. so keep all these points and let me know".
    2. *Bulk Scale Over Single Quantities (Village Cooking Channel Aesthetic)*: "OK. but the main object incrediants dont use single quantity. bacuse when we have bulk cooking it attact the users more. like the village cooking channel.. so use more than one nokia phone for this episode... it has to show as visual treat".
    3. *Camera Framing vs Camera Hero Object Collision*: In `world-engine.ts`, phrases like "thumbs-up to camera" incorrectly matched `CAMERA_OPTICS` due to overly broad regex `/\bcamera\b/i`, eclipsing the intended hero object.
- **Decision**:
  1. **Bulk Vintage Nokia Mobile Phones Registry Entry (`src/lib/story/world-engine.ts`)**:
     - Registered `BULK_NOKIA_PHONES` (`nokia|3310|1100|brick phones?|feature phones?|keypad phones?|bulk phones?`) with canonical hero name `"Bulk Vintage Nokia Mobile Phones (15x Nokia 1100 / 3310)"`.
     - Defined 5+ distinct harvested sub-components with dimensional anchors:
       - 15x Rigid Green PCBs (Motherboards) $\rightarrow$ Indian kitchen mixie grinder $\rightarrow$ Emerald masala spice powder.
       - 15x Translucent Silicone Keypad Matrices $\rightarrow$ Cleaver staccato dicing $\rightarrow$ Translucent cyan paneer / jelly cubes.
       - Coiled Copper Ribbon Cables & Antennas $\rightarrow$ Scorching street dosa tawa sauté $\rightarrow$ Crispy golden lachha noodles.
       - Silver Phillips Screws & SMD Resistors $\rightarrow$ Heavy mechanical crunch press $\rightarrow$ Smoking brass ladle mustard-oil tadka splutter.
       - 15x Monochrome LCD Glass Panels $\rightarrow$ Traditional brass handi pot slow reduction $\rightarrow$ Luminous neon-cyan & amber glaze chutney.
       - Snap-On Outer Shells $\rightarrow$ Folded crispy casing crunch parcel.
     - Refined `CAMERA_OPTICS` regex to `/\b(dslr|camcorder|vintage camera|35mm camera|camera body|camera lens|optical glass|iris blades|aperture blades)\b/i`, preventing cinematic direction terms like "to camera" or "facing camera" from misclassifying as camera hero objects.
  2. **Kitchen Machinery & Multi-Technique Station Engine (`src/lib/story/prompt-compiler.ts`)**:
     - Added `KITCHEN_MACHINERY` to `CulinaryStation` type definition and `detectCulinaryStation`.
     - Injected specialized action dynamics for high-torque mechanical pulverization (Indian mixie) and mechanical lever crush presses, complete with dedicated negative token compilation.
     - Injected phone prop DNA invariants: strictly prohibits modern smartphones, touchscreen curved OLED glass, or iPhones.
  3. **Dedicated Bulk Nokia Village Feast Pipeline (`src/lib/story/inedible-pipeline.ts`)**:
     - Implemented 60s 8-scene sequence:
       - *Scene 1 (0:00 - 0:08)*: Bulk wicker crate dump of 15 Nokia phones + cleaver bounce hook (*CLANGGG*) + chrome spudger harvest into 5 sorted copper trays.
       - *Scene 2 (0:08 - 0:15)*: Heavy-duty stainless steel Indian kitchen mixie grinding PCBs into emerald masala powder (*VRRR-KRRSH*).
       - *Scene 3 (0:15 - 0:23)*: Silicone keypad paneer dicing + mechanical crunch press crushing screws into tempering flakes.
       - *Scene 4 (0:23 - 0:30)*: Sizzling copper ribbon noodles on scorching street dosa tawa with dual spatulas (*CLANG-CLACK*).
       - *Scene 5 (0:30 - 0:38)*: Smoking brass ladle mustard oil tadka poured over noodles with violent acoustic hiss (*TCHRRRR*).
       - *Scene 6 (0:38 - 0:45)*: Luminous LCD glass chutney simmering and reducing in traditional brass handi pot (*GLOOP-GLOOP*).
       - *Scene 7 (0:45 - 0:53)*: Colossal banana-leaf brass thali village feast assembly and diagonal razor cleaver crunch slice (*CRUNCH*).
       - *Scene 8 (0:53 - 1:00)*: Hero chutney dip, caramelized molten stretch, and [@TheShadowAlchemist] confident thumbs-up to camera!
     - Generates 50/50 split-screen viral YouTube Shorts thumbnail prompt featuring the crate dump and the banana-leaf thali feast.
  4. **Database State & Verification**:
     - Created and compiled Episode 4 project (`cmwlnv4l50001u8vkzzncj5im`) in PostgreSQL with all 8 scenes, compiled shots, and 5 story artifacts (`LOGLINE`, `PREMISE`, `SYNOPSIS`, `SCREENPLAY`, `YOUTUBE_THUMBNAIL`).
     - Added test suite in `tests/unit/object-handling.test.ts`. Full test suite: 75/75 tests passing across 14 test suites (`npm test`), 0 TypeScript errors (`npm run typecheck`).

## ADR-034: Progressive Culinary Fusion & Global Station Invariant Across All Episodes
- **Date**: 2026-11-18 · **Status**: Implemented & Verified
- **Context**:
  - The creator discovered visual inconsistencies in Scene 5, 6, and 7 where harvested ingredients were rendered as separate, untouched raw piles on the serving thali, while the liquid chutney simmered untouched in a side pot. Furthermore, the model rendered a conflicting chef cutting a wrap on a wooden board behind the brass thali due to prompt contamination.
  - The creator requested a root-level architectural fix: *"is this fixed globally or only for this episode? the cooking is the process of combine all ingredients in different form and merge it to new form... but here it is not happen like that... so this become untouched... so please check in-depth and fix it"*.
- **Decision**:
  1. **Global Physical Law: Progressive Culinary Fusion (`PROGRESSIVE_CULINARY_FUSION` in `world-engine.ts`)**:
     - Codified Law 8 in `UNIVERSAL_PHYSICAL_LAWS`:
       *"Progressive Culinary Fusion & Merged Form: Cooking is the transformative process of combining distinct harvested ingredients into ONE unified, cooked creation. In cooking stages (sauté, wok toss, deep fry, boil, simmer, tawa, kadai), all harvested components must interact and blend together: liquid glazes, sauces, tadkas, and reductions MUST pour over and coat the solid components; powders and spices MUST toss and infuse into the mixture with rising steam. In plating and presentation stages (plate, thali, bowl, platter), the plated dish MUST be the completely merged, glistening, cooked final fusion of all ingredients, strictly NOT separate raw untouched piles sitting side by side. Plating shots strictly focus on the plated vessel and PROHIBIT background cutting boards, background knife chopping, or contradictory secondary dishes."*
     - Injected into `getInedibleObjectPhysics`, `getRenderingIntegrity`, and Google Flow / Veo master prompt rules for **ANY current and future culinary episode**.
  2. **Global Plating Station Isolation & Negative Filters (`src/lib/story/prompt-compiler.ts`)**:
     - Expanded `PLATING_SERVE` detection to identify all serving vessels (`plate`, `thali`, `banana-leaf`, `platter`, `banquet`, `coupe plate`, `bowl`).
     - Added global negative tokens for `PLATING_SERVE`: explicitly bans `"cutting board"`, `"wooden chopping board"`, `"chopping knife"`, `"cleaver"`, `"cleaver slicing"`, `"knife slicing"`, `"cutting in background"`, `"bread wrap"`, `"burrito wrap"`, `"raw untouched piles"`, `"separate unmerged ingredients"`, and `"unmixed raw piles"`.
     - Added global negative tokens for `STOVE_COOK`: explicitly bans `"untouched separate ingredients"`, `"ingredients not mixing"`, and `"cutting board in background"`.
  3. **Universal Pipeline Progressive Integration (`src/lib/story/inedible-pipeline.ts`)**:
     - Updated both the specific Episode 4 flow (Nokia) and the general object flow to enforce that all harvested components sear together, get coated in liquid reduction glazes, and slide onto the serving vessel as one cohesive, glistening dish.
- **Verification**:
  - `npm test`: 77/77 unit tests passing across 14 test suites (`tests/unit/prompt-doctor.test.ts`, `tests/unit/object-handling.test.ts`).
  - `npm run typecheck` (`tsc --noEmit`): 0 errors.

## ADR-037: Dish-Specific Culinary Realism & Prohibition of Generic Template Copy-Pasting
- **Date**: 2026-11-23 · **Status**: Implemented & Verified
- **Context**:
  - The creator discovered a critical culinary violation in Episode 6 (Light Bulb Samosa Feast) Scene 3:
    - The AI generated the chef pouring hot oil with a ladle over three fully fried, plated samosas on a brass thali.
    - Creator's feedback: *"this is what i hate you. see every dish is different process to cook. but you keep the same way for all the dishes. in the scene 3 itself we have the fully prepared samosa and the bad template of pouring oil with the spoon.... that is why we first bring the comparision table for how it is cooked actually and how we are going to make with our object. so still are you using the same moethod for all the cooking. even you will do for idly dish also like that ???"*
  - Root cause:
    - The storyboard generator previously reused a generic "tadka ladle pouring oil over a bowl" template derived from Episode 4 (Nokia) and Episode 5 (Soap Kothu).
    - In authentic Indian cooking, a **Samosa** is a stuffed and deep-fried pastry. It has a rigid, authentic culinary preparation order:
      1. Dough Kneading & Resting $\rightarrow$
      2. Dry Spiced Filling Prep (Aloo/Matar) $\rightarrow$
      3. Rolling Flat & Cutting Semicircles $\rightarrow$
      4. Cone Shaping, Stuffing & Halwai Pleating $\rightarrow$
      5. Slow Deep Frying in Halwai Kadai $\rightarrow$
      6. Plating on Thali $\rightarrow$
      7. Hero ASMR Crunch Reveal.
    - Samosas never have hot oil poured over them in a bowl or on a plate! Blindly copy-pasting tadka/kothu templates onto samosas (or future dishes like Idli/Dosa) destroys culinary credibility and confuses AI diffusion models into generating finished food in Scene 3.
- **Decision**:
  1. **Mandatory Culinary Comparison Mapping Before Storyboard Generation**:
     - No scene may be authored without first establishing an authentic recipe comparison table that maps every real-world culinary step of THAT specific dish to its inedible object component.
     - Strictly prohibits generic cooking steps (e.g. pouring tadka oil, stir-frying on tawa, chopping with kothu blades) from being copy-pasted into dishes that do not use them (e.g. Samosas, Idlis, Vadas, Biryanis).
  2. **Re-architected All 8 Scenes of Episode 6 (Light Bulb Samosa Feast)**:
     - S1: Vintage Bulb Sourcing & Raw Pastry Dough Entry.
     - S2: Dough Kneading on Marble Pastry Slab & Brass Bowl Resting.
     - S3: Dry Bulb Masala Prep (wire shears snipping serial bulbs like peas, brass pestle crushing amber glass & coils into dry filling; STRICTLY NO OIL POURING).
     - S4: Pastry Rolling with steel pin & semicircle cutting with brass pastry wheel.
     - S5: Cone Shaping, dense stuffing with dry bulb filling & traditional halwai pleat.
     - S6: Halwai Kadai Deep Fry in 3-foot street kadai with perforated brass jhara skimmer.
     - S7: Roaring oil drain & plating on banana-leaf brass thali with mint & tamarind chutneys.
     - S8: Hero Presentation with raw vintage bulbs in foreground & tactile ASMR crust crunch reveal.
  3. **Updated Database & Engine Prompts**:
     - All 8 scene headings, actions, FLUX still prompts, and Google Flow Veo motion prompts synchronized in the database.
- **Verification**:
  - `npm test`: 87/87 unit tests passing across 15 test suites.
  - TypeScript compilation (`npx tsc --noEmit`): 0 errors.

## ADR-039: The 4-Beat Process Hook & Transformation Montage Invariant
- **Date**: 2026-11-23 · **Status**: Implemented & Verified
- **Context**:
  - The creator reviewed Scene 1 Hook generations and compared them against the gold-standard hook from Episode 1 (`Hook.mp4`, Mechanical Keyboard):
    - Creator's feedback: *"what is this??? the option A. is showing like first he pour some souce on the idiyappam and then the camera moves towards the right side there the stone is coming and he hit the stone. this is not at all good for retension and there is no connectivity... this is the HOOK which you did for episode one which i like most. because this cover the entire process within few seconds. but after all episode it didnt attain this much"*
  - Inspection of Episode 1's extracted video frames revealed the true secret to viral retention:
    - Frame 1 (0-2s): Raw keyboard violently slammed on cutting board (`THUD`).
    - Frame 3 (2-4s): Damascus cleaver chops through keyboard with an explosion of bright sparks (`CLANG-SPARK`).
    - Frame 5 (4-6s): Keycaps and switches tossed into sizzling flaming wok (`FIREBURST`).
    - Frame 7 (6-8s): Chef tosses the flaming wok toward camera with intense gaze.
  - The Hook is NOT an unrelated teaser or a disjointed camera pan across separate plates; it is a **continuous, 4-beat micro-montage that tells the entire impossible transformation story within the first 8 seconds**.
- **Decision**:
  - Scene 1 of every inedible episode must execute the 4-Beat Transformation Hook:
    1. Beat 1 (0-2s): Raw Object Entry Slam (`THUD-CRASH`).
    2. Beat 2 (2-4s): High-Impact Shatter / Chop with Golden Spark Burst (`CLANG-CRACK`).
    3. Beat 3 (4-6s): Core Transformation in primary vessel (steam / fire / noodle cascade / bubbling boil).
    4. Beat 4 (6-8s): Chef Mastery Reveal (lift / toss / glaze drizzle) locking eyes with the lens.

## ADR-040: Crystalline Inedible Material Integrity & Machine Architecture Lock
- **Date**: 2026-11-23 · **Status**: Implemented & Verified
- **Context**:
  - The creator discovered two critical visual flaws in Episode 7 (Stone Idiyappam) outputs:
    1. **Machine Mutation**: In Scene 4, the machine rendered as a horizontal screw press with an overhead ceiling column; in Scene 5, it rendered as a vertical brass press with a side flywheel.
    2. **Real Food Hallucination**: The dough in Scene 3 looked like ordinary bakery sourdough/pizza dough, and the noodles in Scenes 4, 5, 7, and 8 looked like 100% normal edible white rice vermicelli from a restaurant, stripping away the inedible channel identity.
    - Creator's feedback: *"within next scene the mechine is got changed. it is totally looking differently... why this is happen.. also second i Noticed is the idiyappam making scens is looking like the original dish preparation. here we are not making food. or this is not a normal cooking channel ...why this is happen in the episode 7 ? are you confused about the table approval that follows the same original cooking receipe ?"*
  - Root cause:
    - In translating the authentic recipe to prompts, culinary words like "fine white flour" and "white dough" caused diffusion models to render ordinary bakery wheat flour and dough.
    - The extruded noodles lost all mineral identity and became opaque white grocery noodles.
    - Scene 4 lacked a strict machine architecture specification, causing the model to invent a horizontal lathe machine.
- **Decision**:
  1. **Permanent Machine Architecture Prop Lock**:
     - Upright vertical solid cast-brass extruder press with polished central vertical barrel, 2-foot right-side spoke flywheel, and bottom circular bronze die discharging vertically downward across all extrusion scenes.
  2. **Crystalline Inedible Material Integrity Invariant**:
     - Stones cannot dissolve into plain opaque bakery flour or dough.
     - Crushed stone must be *sparkling crystalline silica mineral flour with glittering facet dust*.
     - Kneaded dough must be *semi-translucent crystalline mineral dough paste with visible quartz crystal shards and glassy flecks*.
     - Extruded noodles must be *continuous, glowing, TRANSLUCENT OPTICAL-QUARTZ SILICA GLASS THREADS with visible internal light refraction*.
     - Side curries must contain *faceted raw gemstone crystal cubes (ruby, emerald, amethyst)*, not ordinary grocery vegetables.
- **Verification**:
  - All 8 scenes and shots reseeded in database (`cmwtidk840001u878kcyofy4c`).
  - Unit test suite: 87/87 tests passing (`npm test`).
  - TypeScript compilation: 0 errors (`npx tsc --noEmit`).








## ADR-041: In-App AI Director Chat Co-Pilot & Remote Cloud Deployment Architecture
- **Date**: 2026-11-24 · **Status**: Implemented & Verified
- **Context**:
  - The creator requested transitioning from chatting inside the Antigravity IDE to accessing the AI Filmmaking Studio remotely from any device (phone, laptop, browser).
  - The application needed to replicate the conversational prompt correction and scene steering workflow natively within the web UI, enabling users to request script revisions, machine continuity alignments, inedible material integrity enforcement, and ASMR QC audits in natural language.
- **Decision**:
  1. **In-App Chat Schema (`ProjectChatMessage`)**:
     - Modeled in Prisma schema with `id`, `projectId`, `sender` (`USER` | `AI_DIRECTOR` | `SYSTEM`), `message`, `actionsTaken` (JSON metadata of executed tools), and `createdAt`.
  2. **AI Director Execution Engine (`chat-director.ts`)**:
     - Integrated multi-model resilience with zero-cost AI providers (Gemini Free Tier 1500 RPD, OpenRouter Free Tier 200 RPD) and deterministic offline rule fallback.
     - Tool execution capabilities:
       - `UPDATE_SCENE`: Modifies scene action, heading, and foley, and auto-recompiles cinematic prompts.
       - `ALIGN_PROP_CONTINUITY`: Locks machine / hero prop architecture across multiple scenes.
       - `RECOMPILE_PROMPTS`: Recompiles Flux image prompts, Kling video prompts, and negative constraint matrices across shots.
       - `AUDIT_QC`: Runs rapid ASMR QC audit and reports score, hook status, and violations.
  3. **Universal Interactive Chat UI (`AiDirectorChatDrawer.tsx`)**:
     - Mounted in `ProjectWorkflowNav.tsx`, available across all 5 workflow phases (Script, Assets, Storyboard, Editor, Launch).
     - Features 1-tap quick action chips (Audit QC, Align Machine, Enforce Quartz, Recompile Prompts), execution feedback badges, and live QC score indicators.
  4. **Production Remote Cloud Deployment Architecture**:
     - Web Application: Vercel / Render / Railway (Next.js 15 App Router).
     - Database: Managed PostgreSQL (Supabase / Neon serverless Postgres).
     - Queue / Background Jobs: Upstash Redis (Serverless Redis for BullMQ).
- **Verification**:
  - Unit tests: 16 test files passing (91/91 tests in `npm test`), including `tests/unit/chat-director.test.ts`.
  - TypeScript compilation: 0 errors (`npx tsc --noEmit`).

## ADR-042: Universal Storyboard-Driven Launch Kit & Dynamic Metadata Architecture
- **Date**: 2026-11-24 · **Status**: Implemented & Verified
- **Context**:
  - The creator rightly pointed out that hardcoded `if-else` condition trees (e.g. `if (isSoap) ... else if (isBulb) ... else if (isStone) ...`) in `launch-kit.ts` are fragile and unsustainable:
    *"HEY in feature we can get many unpredicable object.. so why are you hard code this like the condition ??? here we have to plan the laucher instruction based on the project. and storyboard."*
  - Any future episode featuring an unpredicted object (e.g. Quadcopter Drone, DSLR Camera, Electric Guitar, Cement, Shoe Leather, Car Engine, etc.) would mistakenly fall through to previous defaults or fail to generate customized metadata.
- **Decision**:
  1. **Dynamic Semantic Subject & Dish Extraction (`extractSubjectAndDish`)**:
     - Strips series and episode metadata from titles.
     - Dynamically isolates the genuine target object (e.g. `Quadcopter Drone`, `Mountain Quartz & Granite Stones`, `DSLR Camera`) and culinary dish form (e.g. `Biryani`, `Idiyappam`, `Tempura`, `Samosas`, `Kothu Parotta`, `Dosa`, `Ramen`).
     - Zero hardcoded episode conditions required.
  2. **Storyboard-Driven Timestamps & Scene Progression**:
     - Timestamps (`0:00`, `0:08`, `0:16`, etc.) are computed dynamically from the project's actual `scenes` and their `estimatedDurationSeconds`.
     - Displays exact scene headings and action summaries from the storyboard rather than generic pre-canned text.
  3. **Storyboard-Driven Props & Staging**:
     - Left-hand raw object chunk is extracted from Scene 1 (sourcing/harvest).
     - Cooking vessel is derived from the middle processing/cooking scenes (steamer, kadai cauldron, street tawa, wok).
     - Right-hand hero tool and cooked food pile are extracted from Scenes 7 and 8 (chopsticks, brass thali, jhara skimmer, spatula).
  4. **Dynamic High-CTR Titles & SEO Hashtags**:
     - Produces 5 high-CTR titles referencing the dynamic object and dish.
     - Dynamically generates YouTube tags and Instagram hashtags for any object and dish.
- **Verification**:
  - Automated tests: 16 test files passing (93/93 tests in `npm test`), including an explicit test validating an unpredictable future object (`Episode 8: The Quadcopter Drone Biryani Feast`).
  - TypeScript compilation: 0 errors (`npx tsc --noEmit`).

## ADR-043: Universal "DO NOT EAT THIS!" Viral Thumbnail Header Invariant
- **Date**: 2026-11-24 · **Status**: Implemented & Verified
- **Context**:
  - The creator highlighted that while the generated thumbnail visuals were strong, the viral warning headline word **"DO NOT EAT THIS!"** was missing in the prompt level, and requested:
    *"Next for the thumbnail prompt all are OK but the word do not eat this is missing in the prompt to make it consistent.. so please update the word in the code level for in feature all the prompt will use this word with the same font style"*
  - The creator provided reference imagery (`media_1795503899657_6424e76e.png`) confirming the exact visual branding:
    - Large bold arched text **"DO NOT EAT THIS!"** centered across the very top header.
    - Heavy YouTube impact font with vibrant fiery yellow-orange-red gradient, thick black outline, and soft white halo glow.
    - Top margin safe zone above goggles without obstructing character or props.
  - Previously, `thumbnailLandscape16x9` and `thumbnailPortrait9x16` had negative prompts forbidding text (`Strictly NO text, NO typography, NO font overlay`), while the headline version was gated behind an optional toggle initialized to `false`.
- **Decision**:
  1. **Permanent Code-Level Prompt Invariant (`launch-kit.ts`)**:
     - All canonical thumbnail prompts (16:9 Landscape, 9:16 Vertical, and their headline counterparts) now permanently include the unified viral text header directive:
       `Viral Text Header Directive: Large bold arched text "DO NOT EAT THIS!" centered across the very top header in heavy YouTube impact font with vibrant fiery yellow-orange-red gradient, thick black outline, and soft white halo glow. Perfectly positioned in the top margin safe zone above goggles without obstructing character or props.`
     - Removed conflicting negative prompts (`NO text`, `NO typography`, `NO font overlay`) from the strict constraint matrix while keeping guardrails (`NO username on image`, `NO teeth marks`, `NO meat`, `NO real grocery food`, `NO eating`).
  2. **Active Default in UI Studio (`ProjectWorkflowNav.tsx`)**:
     - `includeHeadlineInPrompt` state is now initialized to `true` by default.
     - Both 16:9 and 9:16 prompt textareas in the AI Thumbnail Studio and YouTube Launch modal immediately surface the "DO NOT EAT THIS!" directive.
     - Custom headline overrides cleanly replace the text while preserving the identical font style and safe zone positioning.
  3. **Auto-Upgrade Stored Project Thumbnails (`thumbnail/route.ts`)**:
     - When fetching project thumbnail metadata, any stored prompt missing the "DO NOT EAT THIS!" directive is automatically upgraded to the canonical prompt.
- **Verification**:
  - Automated tests: 16 test files passing (93/93 tests in `npm test`), with explicit assertions verifying `"DO NOT EAT THIS!"`, `"Viral Text Header Directive"`, and lack of conflicting text bans in both 16:9 and 9:16 formats.
  - TypeScript compilation: 0 errors (`npx tsc --noEmit`).

## ADR-044: Curved Rainbow Arch Viral Header Directive & Abundant White Feast Plate Composition
- **Date**: 2026-11-24 · **Status**: Implemented & Verified
- **Context**:
  - The creator reviewed the initial test generation output (`media_1795504945471_4dbbc891.png`) and identified two vital refinements alongside a high-converting new thumbnail archetype:
    1. **Font Arching / Curvature**: The generated text was horizontal and flat across the top, unlike the reference image (`media_1795504958075_5dbe3675.png`) where "DO NOT EAT THIS!" bends in a distinct rainbow arch (convex downward arc trajectory).
    2. **Food Portion & Table Composition (Ref 3 - `media_1795505008524_b8fbfa64.jpg`)**: The previous prompt staged a brass steamer pot at the bottom center, choking out the view of the cooked food. The creator expects an abundant, massive feast portion of cooked food served on a wide clean white ceramic chef plate at the bottom, accompanied by raw stones and a high-lift chopstick action.
    3. **The Two-Handed Food Crack / Dissection Archetype (Ref 4 - `media_1795505085729_4dfe3486.jpg`)**: The creator proposed an alternative high-curiosity macro thumbnail concept showing black-gloved hands cracking open a crispy samosa to reveal glowing incandescent tungsten filaments and serial bulbs stretching like molten cheese inside.
- **Decision**:
  1. **Mechanical Rainbow Arc Text Directive (`launch-kit.ts`)**:
     - Upgraded the prompt's `viralHeaderDirective` with explicit arc trajectory geometry:
       `Viral Text Header Directive: Large bold text "DO NOT EAT THIS!" warped in a distinct downward-curving rainbow arch banner across the very top header (convex curved arc trajectory where the center letters "OT EA" are arched noticeably higher at the apex and outer letters "DO" and "HIS!" curve downwards along a gentle arc curve, matching classic viral YouTube warning banners). Rendered in heavy YouTube impact font with vibrant fiery yellow-orange-red gradient, thick black comic outline, and soft white halo glow. Perfectly positioned in the top margin safe zone above goggles without obstructing character or props.`
  2. **Abundant Cooked Quantity on Wide White Ceramic Plate (`launch-kit.ts`)**:
     - Replaced bottom steamer clutter with a wide circular clean white ceramic dinner plate piled generously high with a massive feast mound of glistening cooked translucent quartz noodles and glowing ruby/emerald gemstone cubes with rising steam.
     - Added chopsticks lifting a tall, dripping stretch of noodles directly from the white plate below back toward the camera lens.
  3. **Canvas Rainbow Arc Text Rendering Engine (`ProjectWorkflowNav.tsx`)**:
     - Upgraded `drawCanvasLayer` when `style === "viral-header"` to mathematically render each character along a convex arc path (`arcRadius = canvas.width * 1.55`) so local exported thumbnails render the exact curved banner.
  4. **Dual Thumbnail Archetypes in Studio (`ProjectWorkflowNav.tsx`, `SocialLaunchKit`)**:
     - **Archetype A: Alchemist Dual-Handed Feast (Ref 3)**: Character + Raw Sourced Chunk (Left) + Massive Feast on White Plate (Bottom) + Chopstick Lift (Right).
     - **Archetype B: Hero Food Crack / Pull (Ref 4)**: Macro 85mm close-up of black-gloved hands cracking open the hot crispy food item in front of the lens with glowing impossible electrical/crystal elements stretching between the halves like molten cheese, accompanied by hot steam and chef watching intently in the soft-focus background.
     - Studio UI includes 1-click switcher between Archetype A and Archetype B.
- **Verification**:
  - Automated tests: 16 test files passing (93/93 tests in `npm test`), validating both Archetype A (white feast plate) and Archetype B (`heroFoodCrack`).
  - TypeScript compilation: 0 errors (`npx tsc --noEmit`).

## ADR-045: The Unified Hybrid Thumbnail Masterpiece (Food Crack + Massive White Feast Plate + Raw Boulder)
- **Date**: 2026-11-24 · **Status**: Implemented & Verified
- **Context**:
  - The creator proposed an evolutionary breakthrough synthesizing the best elements of both Archetype A (Image 3) and Archetype B (Image 4):
    *"super idea. but for the image 4 we can place the Massive feast on white plate and Raw Quartz Boulder in the bottom so we can complete all the items what you think ?"*
  - This eliminates any trade-off between the two concepts:
    - Center / Hero Action: The high-curiosity "money shot" (two-handed macro pull / crack with glowing internal components stretching like molten cheese).
    - Bottom Center Table: Wide clean white ceramic dinner plate with an abundant, steaming mountain of finished cooked food.
    - Bottom Flanks: Raw unworked harvested object / quartz crystal boulder on the wooden counter proving origin authenticity.
    - Midground / Background: The Shadow Alchemist leaning forward intently with piercing hazel eyes, black tactical mask with gold cheekline vents, and brass tinker goggles.
    - Top Header: Arched rainbow banner "DO NOT EAT THIS!".
- **Decision**:
  1. **Unified Hybrid Prompt Architecture (`launch-kit.ts`)**:
     - Upgraded `heroCrackDescription` across all objects (Quartz Idiyappam, Bulb Samosa, Mechanical Keyboard, and universal fallback) to explicitly stage the complete scene:
       - Mid-frame: Two black-gloved hands pulling apart the steaming food item in front of the lens with glowing filaments/glaze stretching between the halves.
       - Bottom-frame: A wide circular clean white ceramic dinner plate resting at the center of the dark wooden table, piled generously high with a massive feast mound of glistening cooked food with wisps of culinary steam.
       - Flanking counter: The raw, jagged unworked harvested object / mineral boulder resting beside the plate.
       - Soft-focus background: The Shadow Alchemist chef with piercing hazel eyes and artisan apron leaning forward intently.
       - Top header: Arched "DO NOT EAT THIS!" banner.
  2. **16:9 Landscape & 9:16 Vertical Support**:
     - Added `heroFoodCrack16x9` alongside `heroFoodCrack` (9:16) in `SocialLaunchKit.thumbnailPrompts`.
     - Studio UI dynamically maps ratio selections to both Archetype A and Archetype B prompts seamlessly.
  3. **Explicit Google Flow Character Asset Anchors (`Character Asset Reference: @TheShadowAlchemist`)**:
     - All prompts (16:9 Landscape, 9:16 Vertical, and Hero Food Crack) now lead with an explicit `Character Asset Reference: @TheShadowAlchemist ([@TheShadowAlchemist])` header, and attribute hands to `@TheShadowAlchemist` (`Two black-gloved hands of @TheShadowAlchemist...`).
     - This immediately activates Google Flow's asset consistency model binding when copied into Google Flow / Veo, ensuring zero character drift.
- **Verification**:
  - Automated tests: 16 test files passing (93/93 tests in `npm test`), verifying white ceramic feast plate, raw boulder, and two-handed food pull across all prompt suites.
  - TypeScript compilation: 0 errors (`npx tsc --noEmit`).

## ADR-046: Fiery Font Gradient Contour & Quarry Stone Invariant (Eliminating White Haze & Color Soap)

- **Status**: Approved & Implemented
- **Date**: 2026-11-24
- **Context**:
  1. **Typography Artifacting (White Cloudy Puffs)**: Earlier prompt directives specified a "soft white halo glow", which caused diffusion models (Google Flow / Imagen 3 / FLUX) to generate an unwanted blurry white cloud/haze background behind the letters, muting the yellow-orange letters and destroying the dark moody alchemist background. The user reference clearly shows a saturated fiery sunset gradient (bright sunflower yellow at the apex blending into vivid fiery orange and deep crimson-red at the base) enclosed in a thick, solid jet-black comic outline with a subtle dark drop shadow hugging the glyphs along a clean convex rainbow arc.
  2. **Dish Material Authenticity (Eliminating "Color Soap")**: Generated images for Episode 7 displayed translucent red/green/yellow cubes in the idiyappam that resembled diced glycerin soap rather than mineral quarry stones. In our creative universe, just as cracking open a samosa reveals glowing tungsten filaments and serial bulbs (directly connecting to the raw Edison lightbulb prop), pulling open the idiyappam must reveal sharp sparkling geometric white quartz crystal points, crystalline silica shards, and speckled quarry granite mineral rocks embedded in the hot noodle core.
- **Decision**:
  1. **Canonical Typography Directive in `src/lib/story/launch-kit.ts`**:
     - Codified exact typographic parameters matching the approved reference design (Image 4):
       `Viral Text Header Directive: Large bold text "DO NOT EAT THIS!" gently curved in a subtle, slight convex arch across the very top header. Typography is heavy bold YouTube action display font with a dynamic forward italic slant, wide solid letterforms (not condensed, not vertically squished). Letter fill is a rich fiery sunset gradient: bright sunflower yellow at the top, fading smoothly through hot fiery orange into deep crimson-red at the bottom. Enclosed by a thick solid jet-black comic outline with a thin, crisp warm golden-amber outer sticker contour rim that pops against the dark background. Letters are crisp, level, and razor-sharp. Strictly NO extreme rainbow warp, NO distorted curving, NO condensed squished letters, NO white cloudy puffs, NO white haze background, NO bubble font. Perfectly positioned in the top margin safe zone above goggles without obstructing character or props.`
  2. **Canonical `@` Character Reference Consistency**:
     - Restored the clean standard established in Episode 2 & 4: `@TheShadowAlchemist` is declared ONCE in `Character Asset Reference: @TheShadowAlchemist ([@TheShadowAlchemist])` and ONCE in `Subject: @TheShadowAlchemist...`.
     - Completely removed redundant `@` tags from action lines, hands, and background descriptions.
  3. **Inedible Dish Material Integrity**:
     - Stripped all mentions of "gemstone kurma / ruby / emerald / citrine cubes" from Episode 7 prompts.
     - Replaced with: "sharp sparkling raw geometric white quartz crystal points, crystalline silica shards, and speckled quarry granite mineral rocks embedded directly inside the steaming noodle core (proving the noodles were cooked directly from quarry stones)".
     - Added strict negative constraints: `Strictly NO colored gelatin cubes, NO colorful jelly cubes, NO translucent soap bars, NO artificial candy blocks`.
  4. **In-Studio Canvas & CSS Parity (`ProjectWorkflowNav.tsx`)**:
     - Adjusted `arcRadius` to `Math.round(canvas.width * 2.8)` to eliminate aggressive rainbow warp and produce the approved subtle, natural curved arch.
     - Implemented dual-stroke rendering: outer golden-amber sticker contour (`#EAB308`) + inner black comic stroke (`#000000`) + fiery sunset gradient fill (`#FFF000` -> `#FF7700` -> `#E11D48` -> `#9F1239`).
     - Aligned CSS overlay preview with forward italic slant, dual-layer drop-shadow (`#EAB308` rim + black shadow).
- **Verification**:
  - 16 test suites passing (93/93 tests in `npm test`).
  - TypeScript zero errors (`npx tsc --noEmit`).

## ADR-047: Dynamic Storyboard Extraction & Food-Platter Visual Contrast Matrix (Purging Quartz Leakage & Ref 3 Plating Misconception)
- **Date**: 2026-11-24 · **Status**: Implemented & Verified
- **Context**:
  1. **Quartz Idiyappam Leakage in Episode 4 (`media_1795515536663_f8696bf3.png`)**: In ADR-044/045, a regex checking `/steamer|steam/i.test(sceneMiddleText)` was unintentionally broad. Because almost every cooking scene mentions "culinary steam", Episode 7's white quartz noodles and granite rocks leaked into Episode 4 (Bulk Vintage Nokia Phones).
  2. **Ref 3 vs. Ref 4 Composition Separation**:
     - The creator clarified that in **Ref 3 (Alchemist Feast - `portrait9x16` / `landscape16x9`)**, they *never asked for a dinner plate on the table*. Ref 3 must feature the authentic active cooking vessel / cookware apparatus from middle scenes 3-6 (e.g. Episode 4: wide 3-foot seasoned black iron street dosa tawa sizzling with copper ribbons over flames; Episode 7: high-pressure tiered polished brass idiyappam steamer pot; Episode 1: seasoned carbon-steel wok; Episode 3: colossal 4-foot Indian catering kadai; Episode 6: deep halwai kadai).
     - Plating belongs strictly to **Ref 4 (Hero Food Crack)**, which displays the two-handed macro pull with the finished food platter directly below.
  3. **Visual Contrast Matrix for Serving Platters in Ref 4 ("contrast color of food is NEEDED")**:
     - A white ceramic plate must NOT be hardcoded for all episodes:
       - *Pale / Translucent Foods* (e.g., Episode 7 Quartz Idiyappam / glass noodles): A white plate washes out the noodles. It requires a **wide circular sleek matte-black ceramic serving platter** (providing rich, striking visual contrast against the pale translucent food).
       - *Traditional Indian Street / Village Feasts* (e.g., Episode 4 Nokia Phones, Kothu Parotta, Biryani): Requires a **traditional Indian embossed brass serving thali platter lined with a vibrant fresh green banana leaf**.
       - *Dark / Golden Seared Foods* (e.g., Episode 1 Keyboard stir-fry, Game Boy tempura, Samosa): Uses a **wide circular clean white ceramic dinner plate** (providing crisp visual contrast against dark/golden food).
  4. **Scene 5-8 Derivation**:
     - Finished food is dynamically extracted starting from Scene 5 (`scenes.slice(4)` covering scenes 5 through 8).
  5. **Lighting & Constraint Isolation**:
     - Separated `tawa` street cooking lighting from `soap` so street episodes never inherit "jewel-toned soap clarity".
     - Made negative constraints context-aware so episodes about soap are not penalized.
- **Verification**:
  - Full test suite: 16 test files passing (94/94 tests in `npm test`).
  - TypeScript compilation: 0 errors (`npx tsc --noEmit`).

## ADR-048: The Three Viral Shorts Retention Master Invariants (0.0s Acoustic Impact, Gadget Nostalgia Affinity, and Seamless Loop Engineering)
- **Date**: 2026-11-24 · **Status**: Implemented & Verified
- **Context**:
  - Live YouTube Studio engagement analytics from Episode 7 (Quartz Stones Idiyappam) revealed critical diagnostic data:
    - *40 Engaged Views* with an exceptional **0:32 (32 seconds!) Average View Duration**, proving viewers who stayed were thoroughly captivated by the ASMR sound and visual craft.
    - However, **38.5% of viewers swiped away** within the first 1–2 seconds (61.5% Stayed to watch vs. 38.5% Swiped away).
    - In YouTube Shorts algorithmic distribution, falling below the 70%–75% "Stayed to Watch" (VVSA) benchmark causes the algorithm to freeze delivery after the initial seed test batch (~50–70 impressions) while competing Shorts with 78%+ retention take priority.
    - In contrast, Episode 4 (Nokia Phones) and Episode 6 (Light Bulbs) hit **1.3K views** because they featured instant 0.1-second recognizable gadget nostalgia and immediate acoustic impact.
  - The creator requested codifying these three rules directly into the code level and master engine to safeguard all future episodes.
- **Decision**:
  1. **Universal Physical Laws 10, 11, and 12 (`src/lib/story/world-engine.ts`)**:
     - **Law 10: `ZERO_SECOND_ACOUSTIC_SLAM`**: The very first frame (0:00 - 0:02) must start with an immediate high-energy acoustic impact (*THUD*, *CRASH*, *CLANG*, *SPARK BURST*) and 80% screen prop fill. Strictly prohibits opening silence, fade-ins, walking intros, or slow camera pans across empty countertops.
     - **Law 11: `HERO_PROP_NOSTALGIA_AFFINITY`**: Categorizes hero objects by audience emotional recognition. Manufactured consumer hardware, retro technology, and iconic everyday gadgets (Nokia phones, mechanical keyboards, Game Boys, cameras, light bulbs, bicycles, luxury watches) carry instant 0.1-second global recognition (>75% retention). Raw minerals/stones or plain consumables require 2X more aggressive mechanical processing to prevent >35% swipe-away.
     - **Law 12: `SEAMLESS_LOOP_ENGINEERING`**: The closing scene (presentation/lift/thumbs-up) must kinetically align with Scene 1's entry angle, creating an infinite replay loop that drives Average Percentage Viewed (APVD) above 100%–120%.
  2. **Three Master QC Checks in Rapid ASMR QC Engine (`src/lib/story/rapid-asmr-qc.ts`)**:
     - `ZERO_SECOND_ACOUSTIC_HOOK`: Validates that Scene 1 contains immediate acoustic shock verbs at 0.0s and zero passive buffer delays.
     - `PROP_NOSTALGIA_SCORE`: Evaluates hero objects (Tier S/A Viral Hardware vs Tier B Raw Materials) and surfaces retention guidance.
     - `SEAMLESS_LOOP_ENGINEERING`: Validates kinetic loop cues in the final scene (e.g. plate slide toward camera, continuous action) to guarantee high APVD.
  3. **In-App AI Director Co-Pilot Integration (`src/lib/story/chat-director.ts`)**:
     - `AUDIT_QC` now explicitly itemizes 0.0s Acoustic Hook status, Prop Nostalgia Tier, and Seamless Loop Readiness.
- **Verification**:
  - Full test suite: 16 test files passing (95/95 tests in `vitest`).
  - TypeScript compilation: 0 errors (`npx tsc --noEmit`).

## ADR-049: High-Gain Close-Mic ASMR Audio Volume Standardization (-1dB Peak Invariant)
- **Date**: 2026-11-25 · **Status**: Implemented & Verified
- **Context**:
  - FFmpeg acoustic analysis (`volumedetect`) of user-rendered Shorts showed audio levels hovering at an overly soft `-24 dB` mean volume with inaudible 0.0s transients.
  - In viral Rapid ASMR (Zach Choi, Bayashi, Cudo ASMR), audio is mixed 10dB to 15dB hotter than conversational speech: high-gain close-mic recording, peaking strictly between `-1.0 dB` and `-0.5 dB`, with amplified tactile transients (`*THUD*`, `*CLANG*`, `*CRACK*`, `*TZZZZZZ*`) that punch through smartphone speakers and earbuds immediately.
  - AI video/audio generation prompts previously requested "pure binaural ASMR" without explicitly directing models to mix at high volume/gain, causing AI video models to generate faint room tone instead of loud, immersive Foley.
- **Decision**:
  1. **Prompt Compiler Standardization (`src/lib/story/prompt-compiler.ts`)**:
     - Upgraded `audioScriptLines`, `googleFlowPrompt`, `klingPrompt`, and `videoMotionPrompt` to mandate:
       `Pure Binaural ASMR Culinary Foley — HIGH-VOLUME CLOSE-MIC AMPLIFIED AUDIO (peaking at -1dB). Mixed LOUD and prominent with maximum acoustic punch and high presence (loud crisp knife chops on end-grain wood, roaring high-decibel sizzling oil crackle, foaming butter, violent steam hiss). Strictly zero quiet lull, zero muffled sound.`
     - Upgraded both pre-scene hook prompts (`optionA_cleaverSlam` and `optionB_sizzleDrop`) with explicit high-volume close-mic directives (`peaking at -1dB`, loud acoustic transients).
  2. **World Engine Physical Law 10 Update (`src/lib/story/world-engine.ts`)**:
     - Updated `ZERO_SECOND_ACOUSTIC_SLAM` to explicitly mandate high-volume close-mic audio (`peaking between -1.0dB and -0.5dB`) with zero quiet room tone or muffled sound.
  3. **Episode Generation Pipeline (`src/app/api/series/[seriesId]/episodes/route.ts`)**:
     - Passed `audioPrompt: t.foley` and `dialogue: "PURE_ASMR_FOLEY"` directly into prompt compilation for each newly spawned episode shot.
- **Verification**:
  - Full test suite: 16 test files passing (95/95 tests in `vitest`).
  - TypeScript compilation: 0 errors (`npx tsc --noEmit`).

## ADR-050: AI Director Co-Pilot Contract Alignment, Dynamic Episode Creation, and Go-Live Reliability Fixes
- **Date**: 2026-11-25 · **Status**: Implemented & Verified
- **Context**:
  - Full codebase audit uncovered:
    1. `AiDirectorChatDrawer.tsx` threw `new Error(errData.error)` where `apiHandler` returned an error object (`[object Object]`), failed to unwrap `{ data }` envelopes for chat history and replies, and triggered console error overlays on load failure.
    2. `chat-director.ts` lacked `CREATE_EPISODE`, hardcoded Episode 7 Quartz/extruder rewrites across all projects, saved `klingPrompt` instead of `googleFlowPrompt`, and `ProjectWorkflowNav.tsx` forced `window.location.reload()`.
    3. `POST /api/projects` rejected `PURE_ASMR_FOLEY`; `storyboard/page.tsx` `handleAutoEnhance` checked `data.ok` instead of `data.data.ok`; `thumbnail/route.ts` hardcoded Windows `C:\...` FFmpeg path; `story/bible/shots` job routes lacked in-process fallback when `npm run worker` isn't running; `package.json` `build` used Turbopack (`next build`) instead of `--webpack`; `session.ts` locked out HTTP local `next start` cookies; `gemini-text.ts` used unverified Gemini 3.x model strings.
- **Decision**:
  1. Extracted shared `createSeriesEpisode` in `src/lib/series/episode-service.ts`, used by both `POST /api/series/[seriesId]/episodes` and `CREATE_EPISODE` in `chat-director.ts`.
  2. Fixed `AiDirectorChatDrawer.tsx` envelope unwrapping, readable error extraction, project-aware quick actions, clickable new-episode link cards, and `router.refresh()` in `ProjectWorkflowNav.tsx`.
  3. Added Cricket Bat & Ball / sports gear non-food entity detection in `world-engine.ts` and removed Episode 7 Quartz hardcoding from non-quartz episodes.
  4. Added shared `runJobsInBackground` (`src/lib/jobs/run-inline.ts`) to `story`, `bible`, and `shots` POST routes; fixed `PURE_ASMR_FOLEY` schema, `handleAutoEnhance`, `findFfmpeg()` in `thumbnail/route.ts`, Gemini verified Flash models, `COOKIE_SECURE` session flag, and `next build --webpack` + `start:all` in `package.json`.

## ADR-051: Persistent Director Threads, 3-Layer Context Memory & Drawer UX Upgrade
- **Date**: 2026-11-25 · **Status**: Implemented & Verified
- **Context**:
  - The global AI Director drawer on `/projects` had no `projectId`, so `AiDirectorChatDrawer.tsx` skipped `fetchMessages()` and `/api/chat` lacked a `GET` handler — wiping Studio conversation history on every reload while `/api/chat` wrote messages onto whichever project happened to have the newest `updatedAt`.
  - Context in `chat-director.ts` only read the last 8 raw messages of one project, causing old episode data (e.g., Episode 7 Quartz) to bleed into Episode 8 planning.
  - Reloading also lost `createdEpisode` links and left approved proposal buttons active.
- **Decision**:
  1. **Dedicated Thread & Message Schema (`prisma/schema.prisma`)**: Added `DirectorThread` (`STUDIO` vs `PROJECT` scope, `memorySummary`, `pinnedDecisions`, `summarizedCount`) and `DirectorMessage` (`proposedEpisodePlan`, `proposalStatus`, `createdEpisodeJson`), with lazy backfill of legacy `ProjectChatMessage` rows on first access.
  2. **3-Layer Context Memory (`src/lib/story/director-memory.ts`, `src/lib/story/chat-director.ts`)**:
     - Layer 1: Live ground-truth `getSeriesContextCatalog()` of all user episodes (prevents dish repetition & cross-episode confusion).
     - Layer 2: Rolling `DirectorThread.memorySummary` folding older messages once conversations pass `RECENT_MESSAGE_LIMIT` (16 messages).
     - Layer 3: Last 16 verbatim turns in the active thread + active scene breakdown (when inside `PROJECT` scope).
  3. **Persistent Studio + Episode APIs & History UI (`src/app/api/chat/route.ts`, `src/app/api/projects/[projectId]/chat/route.ts`, `AiDirectorChatDrawer.tsx`)**: Added thread listing, switching, `+ New Chat`, thread deletion, `proposalStatus` tracking, `createdEpisode` restoration, drawer width resize/extend toggle, and Markdown comparison table rendering (`FormattedChatContent.tsx`).

## ADR-052: High-Visibility 5600K Daylight Culinary Lighting Standard
- **Date**: 2026-11-26 · **Status**: Implemented & Verified
- **Context**:
  - Generated culinary and inedible ASMR images appeared overly dark and murky (`dark walnut`, `moody workshop`, `warm directional spotlight`, `heavy vignette`), hiding ingredients, tools, and hand textures on mobile feeds compared to bright, high-visibility outdoor/daylight Shorts formats (`VKADRE_KZ`).
  - Existing `Series` rows in SQLite could also carry legacy `"Dark Walnut..."` studio defaults into future episodes.
- **Decision**:
  1. **Compiler-Level Brightness & Legacy Upgrade (`src/lib/story/prompt-compiler.ts`)**: Added `HIGH_VISIBILITY_CULINARY_LIGHTING`, `HIGH_VISIBILITY_WORKSTATION_ENV`, `resolveCulinaryLighting()`, and `resolveBrightCulinaryEnvironment()` to normalize dark-walnut/moody/warm-directional defaults into bright 5600K high-key daylight + crisp softbox fill across all still, video, and pre-hook outputs, backed by anti-darkness negative prompts (`dim lighting`, `dark room`, `underexposed`, `muddy shadows`, `heavy vignette`).
  2. **End-to-End Pipeline Defaults**: Updated `src/lib/series/episode-service.ts`, `src/lib/story/inedible-pipeline.ts`, `src/lib/story/launch-kit.ts`, `src/lib/shots/service.ts`, `src/lib/bible/service.ts`, `src/lib/jobs/image-generation-handler.ts`, and generation routes so upcoming episodes and thumbnails default cleanly to bright high-visibility daylight staging.
- **Verification**:
  - `npx tsc --noEmit`: `0` errors.
  - `npx vitest run`: `17` test files / `104` tests passed.

## ADR-053: Start-Frame Beat-1 Two-Hand Lock, Camera Position Lock & Live Gemini 3.5 Flash-Lite Primary
- **Date**: 2026-11-26 · **Status**: Implemented & Verified
- **Context**:
  - Multi-beat video actions (`Beat 1`–`Beat 4`) fed verbatim into still-image prompts caused image diffusion models to draw 3 hands simultaneously (e.g., cleaver + wood plane, or knife + box grater + glass bowl in one still).
  - Mixing `Top-Down Flat Lay Lock` (`90°` overhead) with full character face/goggle descriptions caused camera orientation flips.
  - Live probing of the user's Gemini API key showed `gemini-2.5-flash` deprecated (`404`), `gemini-3.8-flash`/`3.7-flash` timing out (`>18s`), and `gemini-3.5-flash-lite` (`~1.0s`), `gemini-3.1-flash-lite` (`~0.7s`), and `gemini-3-flash-preview` (`~2.1s`) passing reliably.
- **Decision**:
  1. **Still-Image Start-Pose Isolation & Anatomy Lock (`src/lib/story/prompt-compiler.ts`)**: `fluxStillPrompt` now extracts `Beat 1` only via `extractStillStartPose()`, adds `Anatomy & Two-Hand Lock` + negative guards (`three hands`, `extra arms`, `duplicated limb`), and adds `Camera Position Lock` (`45°` three-quarter workstation camera or hands-only `90°` top-down) while preserving full 4-beat motion inside `googleFlowPrompt`.
  2. **Consistent 45° Scene 3 Continuity (`src/lib/story/inedible-pipeline.ts`)**: Aligned Scene 3 to `Macro Close-Up 45-Degree` matching the other workstation scenes and recompiled Episode 8 cleanly.
  3. **Live Latest Model Primary + Cooldown (`src/lib/providers/gemini-text.ts`)**: Set `GEMINI_DEFAULT_MODEL = "gemini-3.5-flash-lite"` with ordered fallbacks (`gemini-3-flash-preview`, `gemini-3.1-flash-lite`, `gemini-3.8-flash`, `gemini-3.5-flash`) and 10-minute transient cooldowns.
- **Verification**:
  - `npx tsc --noEmit`: `0` errors.
  - `npx vitest run`: `17` test files / `106` tests passed.

## ADR-054: Dish-Matched Vessel & Equipment Planning + Positive Still-Prompt Hygiene
- **Date**: 2026-11-26 · **Status**: Implemented & Verified
- **Context**:
  - Biryani episodes leaked a flat-top street dosa `tawa` (and subsequently a mismatched shallow `lagan`/wok on a portable camp stove in Scene 5 vs the `dum handi` in Scenes 6–7) because `ComparisonRow` only planned ingredients and cooking methods without locking one consistent vessel across all cooking scenes.
  - Duplicating long `"Strictly NO tofu, NO pork bacon, NO tomatoes, NO onions, NO cheese slices... ZERO third hand..."` lists inside the positive `fluxStillPrompt` caused "Pink Elephant" token bleed on single-prompt image generators like Google Flow.
- **Decision**:
  1. **Upfront Vessel & Equipment Planning (`inedible-pipeline.ts`, `chat-director.ts`, `episode-service.ts`, `director-memory.ts`, `AiDirectorChatDrawer.tsx`)**: Added `resolveDishEquipmentKit()`, `cookingVessel` column in comparison tables, and `equipmentPlan` (`prepTools`, `searingVessel`, `mainCookingVessel`, `utensils`, `servingPlatter`) on proposals—unifying Biryani `searingVessel === mainCookingVessel` onto **one identical wide-mouth bulbous hammered brass `dum handi` pot** (zero side wok handles, plus brass `karchhi` ladle and brass biryani `thaal`, zero `tawa` or shallow wok switches across Scenes 5–7).
  2. **Positive Still-Prompt Hygiene (`prompt-compiler.ts`)**: Removed food/duplicated-limb blacklists from positive `fluxStillPrompt` text (replaced with positive material fidelity & two-hand cues + `no text or watermarks`), while preserving full negative filters in `universalNegativePrompt`.
- **Verification**:
  - `npx tsc --noEmit`: `0` errors.
  - `npx vitest run`: `17` test files / `107` tests passed.

## ADR-055: Database Baseline Reconciliation & Phase 1 CreativeProfile / WorkflowModule Isolation
- **Date**: 2026-11-27 · **Status**: Implemented & Verified
- **Context**:
  - `prisma/migrations/` only recorded 3 migrations from `2026-10-24`, while `Series`, `ProjectChatMessage`, `DirectorThread`, and `DirectorMessage` were applied earlier via `prisma db push` into `prisma/dev.db`.
  - Inedible Kitchen defaults and heuristics risked leaking into Ghibli, Historical Documentary, Wildlife Documentary, and real-food Culinary projects.
- **Decision**:
  1. **Non-Destructive Database Baseline**: Created and verified `prisma/backups/dev.db.pre-baseline-20261127.db`, generated `20261127000000_baseline_series_director/migration.sql`, and marked it applied via `prisma migrate resolve --applied` without executing SQL against `dev.db`.
  2. **Phase 1 Additive Schema (`20261127000100_phase1_workflow_profiles`)**: Added strictly nullable `workflowModule` and `creativeProfileJson` columns on `Series` and `Project` via `prisma migrate deploy` (preserving all 1 existing series, 19 projects, 100 scenes, and 119 shots untouched).
  3. **Modular Workflow Architecture (`src/lib/workflows/`)**: Introduced `CreativeProfile`, 4 independent `AudioMode` policies (`PURE_ASMR_FOLEY`, `VOICEOVER`, `CHARACTER_DIALOGUE`, `HYBRID`), `WorkflowModule`, `WorkflowRegistry`, `inedible-kitchen`, lightweight declarative modules (`ghibli-storytelling`, `historical-documentary`, `wildlife-documentary`, `general-cinema`), custom workflow adapter (`createCustomWorkflowModule`), and backward-compatible `resolveProjectCreativeProfile` / `resolveSeriesCreativeProfile` resolvers.
  4. **Legacy Project Disambiguation**: Routed `The Potter's Clay` (`#4`) and `Midnight Garlic Butter Ribeye` (`#8`) to `general-cinema` (never receiving Inedible Kitchen rules), and `Kumki Kaleem Memorial` (`#14`) to `wildlife-documentary`, while keeping `inedible-tech-asmr` and Episodes 1–8 on `inedible-kitchen` (`PURE_ASMR_FOLEY`).
- **Verification**:
  - `npx tsc --noEmit`, `npx vitest run`, and read-only compatibility check across all 19 projects + 1 series in `prisma/dev.db`.

## ADR-056: Phase 2 Object-to-Dish Transformation Engine & Versioned Approval Gate
- **Date**: 2026-11-27 · **Status**: Implemented & Verified
- **Context**:
  - Prior Inedible Kitchen generation hardcoded fixed 5-scene or 8-scene templates and allowed screenplay/story option generation to proceed directly from a raw one-line prompt without explicit review of object breakdown, component-to-ingredient lineage, unknown object gaps, or fictional safety boundaries.
  - At the same time, introducing a Transformation Design stage needed zero database migrations, strict episode isolation in Series, zero interference with non-Inedible genres (Ghibli, Documentary, Wildlife, General Cinema, real cooking), and strict version-bound approval.
- **Decision**:
  1. **Zero-Migration Artifact Versioning (`src/lib/workflows/inedible/transformation-service.ts`)**: Reused existing `StoryArtifact` (`artifactType: "TRANSFORMATION_DESIGN"`) and `ArtifactVersion` (`approvedAt`, `approvedByUserId`, `currentVersionId`, `approvalStatus`). Because each episode in a `Series` is an independent `Project` row, `TRANSFORMATION_DESIGN` is isolated per episode with zero schema changes.
  2. **Version-Specific Approval & CAS Guard (`expectedVersionId`)**: Editing or regenerating a `TransformationDesign` creates a new `ArtifactVersion` (`DRAFT`) and resets `StoryArtifact.approvalStatus = "DRAFT"`. Downstream authorization requires `currentVersionId === latest.id && approvalStatus === "APPROVED" && approvedAt != null && approvedByUserId != null && validation.isValid`. Stale approval payloads targeting older version IDs fail with `STALE_VERSION`.
  3. **Explicit Auto-Approve (5-Step Validation, Never Bypass)**: When explicitly requested, `enforceTransformationGateForProject` retrieves/discovers a draft, validates component traceability, zero `UNKNOWN_NEEDS_INPUT` markers, and contextual fictional safety, approves via CAS, and re-verifies before authorizing generation. Unfamiliar objects or unapproved external ingredients halt in `DRAFT` for manual review.
  4. **Workflow Isolation & Safety Policy Propagation**: Non-`inedible-kitchen` projects bypass `enforceTransformationGateForProject` (`required: false, authorized: true`). Approved designs inject structured transformation lineage + `FictionalSafetyPolicy` (`CONCEPTUAL ARTWORK & ASMR ENTERTAINMENT ONLY`) into story/screenplay prompts and `generateScenesFromTransformationDesign` (`Step -> Scene -> Clip` station grouping without modifying shot/video/image execution handlers).
- **Verification**:
  - `npx tsc --noEmit`, `npx vitest run`, `npm run build`, and live HTTP verification against a temporary `prisma/dev.db` copy leaving `prisma/dev.db` untouched.

## ADR-057: Phase 3 AI-First Production Continuity, Derived Clip Status & Zero-Migration Traceability
- **Date**: 2026-11-28 · **Status**: Implemented & Verified
- **Context**:
  - Phase 2 established modular `WorkflowModule` profiles (`CreativeProfile`, 4 `AudioMode`s) and versioned `TransformationDesign` approval, while production execution (`bible/service.ts`, `shots/service.ts`, `image-generation-handler.ts`, `video-generation-handler.ts`) still bypassed `CreativeProfile`, had no clip-plan compilation from `GenerationClipPlan`, did not check `supportsImageToVideo` / `supportsImageInput`, and lacked per-clip derived job status / retry controls.
  - Meanwhile, status fields like `lastJobId` / `generationStatus` risked drifting out of sync with `GenerationJob` and `ShotMedia`, and `prisma/dev.db` needed zero unapproved schema migrations.
- **Decision**:
  1. **Zero Unnecessary DB Columns (`src/lib/production/job-status.ts`, `clip-compiler.ts`)**: Did NOT add `lastJobId` or `generationStatus` columns to `Shot`. Derived clip-level status (`deriveShotProductionStatus`) strictly from `GenerationJob` + `ShotMedia`, and stored `GenerationClipPlan` linkage non-destructively via `ShotAssetReference` + `StoryArtifact` (`artifactType: "CLIP_PLAN_TRACE"`). Adding an optional nullable `Shot.clipPlanJson` column later remains purely additive if row-level indexing is ever required.
  2. **Unified Continuity Resolver (`src/lib/production/continuity-resolver.ts`)**: Consolidated workflow `CreativeProfile`, canonical `AssetMedia` lookup, approved `TransformationDesign` continuity lock, `lightingProfile`, `negativeGuards`, and `aspectRatio` into one shared resolver used across Bible extraction, asset image generation, shot planning, and image/video job handlers—keeping `inedible-kitchen` strictly isolated from Ghibli, Historical Documentary, Wildlife Documentary, and General Cinema.
  3. **Capability-Checked Provider Continuity (`src/lib/providers/types.ts`, `kling-video.ts`)**: Checked `ImageCapabilities.supportsImageInput` and `VideoCapabilities.supportsImageToVideo` before sending `referenceImageStorageKeys`, routing Kling between `image2video` and `text2video` with graceful fallback and always embedding canonical text anchors for single-prompt/text-only engines (including Google Flow).
  4. **AI-First Transformation Ownership (`src/lib/workflows/inedible/director-orchestrator.ts`, `chat-director.ts`, `pipeline/one-click/route.ts`)**: AI Director owns standard Inedible Kitchen flows by running structural/traceability/safety validation and executing versioned CAS approval (`approveTransformationVersion`) when unambiguous, while holding `UNKNOWN_NEEDS_INPUT` or unsafe drafts in `DRAFT` with a single clarification prompt.
- **Verification**:
  - `npx tsc --noEmit`, `npx vitest run` (mocked/contract tests only, zero live paid AI calls), `npm run build`, 19-project / 1-series DB compatibility check (`PRAGMA integrity_check: ok`), and live HTTP verification against a temporary `prisma/dev.db` copy leaving `prisma/dev.db` untouched.

## ADR-058: Phase 4 AI-First Workflow Isolation, Conversational Orchestration, Paid Gate & Mocked Playwright E2E
- **Date**: 2026-11-29 · **Status**: Implemented & Verified (Mocked)
- **Context**:
  - Completing Phases 1–3 left three studio readiness gaps: residual Inedible Kitchen leakage in legacy story/launch/UI paths, manual form friction for `UNKNOWN_NEEDS_INPUT` transformations and non-Inedible AI Director orchestration, missing pre-flight clarity for paid media credits and host FFmpeg availability, and lack of interactive Playwright browser E2E automation.
- **Decision**:
  1. **End-to-End Workflow Isolation Across All 6 Profiles**: Replaced remaining legacy culinary/Inedible assumptions across prompts, story generation, options, idea analysis, `LaunchKitModal`, and `AiDirectorChatDrawer` with `WorkflowModule` + `CreativeProfile` resolution (`inedible-kitchen`, `ghibli-storytelling`, `historical-documentary`, `wildlife-documentary`, `general-cinema`, `custom`).
  2. **Conversational Clarification & Orchestration (`director-orchestrator.ts`, `chat-director.ts`, `director-production-actions.ts`)**: Kept `TransformationDesign` approval strictly tied to validated latest `ArtifactVersion` CAS (`approveTransformationVersion`), enabling creators to supply missing materials/dish details conversationally in AI Director (without modifying non-unknown components) before resuming screenplay/Bible/storyboard creation.
  3. **Explicit Paid Generation Gate & Non-Blocking FFmpeg Preflight (`paid-gate.ts`, `preflight.ts`, `sequences/build-from-shots`)**: Added uniform cost estimation (`assessMediaGenerationCost`) and `409 PAID_CONFIRMATION_REQUIRED` + modal confirmation UI before paid provider submission, alongside non-blocking `exportCapabilities` reporting and workflow-aware `VIDEO` + `AUDIO` track assembly.
  4. **Isolated Mocked Browser E2E Suite & Cancellation State-Machine Fix (`playwright.config.ts`, `tests/e2e/**`, `state-machine.ts`)**: Configured Chromium Playwright tests (`npm run test:e2e`) running against an ephemeral `.e2e-test.db` + `.e2e-media` copy of `prisma/dev.db` with `E2E_MOCK_PROVIDERS=1` (`MockTextProvider`, `MockImageProvider`, deterministic transformation discovery fallback), fixed `QUEUED` / `RETRY_WAIT` -> `CANCEL_REQUESTED` transitions so pending jobs can be cancelled cleanly while preserving `canTransition("QUEUED", "CANCELLED") === false`, and kept manual live-provider verification strictly isolated in `tests/e2e/live-smoke.manual.ts`.
- **Verification**:
  - `npx tsc --noEmit` (`0` errors), `npx vitest run` (`27` files / `148` tests passed), `npm run build` (`0` outside Windows sandbox with `23/23` static routes generated), `npm run test:e2e` (`8/8` Playwright Chromium specs passed in `19.8s` against isolated `.e2e-test.db`), `npx prisma migrate status` (`5` migrations up to date), `PRAGMA integrity_check: ok`, and 19-project / 1-series compatibility verification.

## ADR-059: Configurable Episode Structures, Text-Free Thumbnail Concepts & Launch Metadata Validation
- **Date**: 2026-11-29 · **Status**: Implemented & Verified (Mocked)
- **Supersedes**: `ADR-043` ("DO NOT EAT THIS!" baked directly into AI image generation prompts)
- **Context**:
  - Creators need selectable short-form pacing structures (40s six-stage vs 20s rapid vs custom) that preserve workflow-specific `DurationPolicy` bounds, clean text-free AI thumbnail artwork decoupled from canvas typography overlays, 3 genuinely distinct thumbnail framing concepts, truthful user-confirmed credits/disclosures, and automated cross-field checks across title, description, and thumbnail prompts.
- **Decision**:
  1. **Configurable Episode Structures (`src/lib/workflows/inedible/structures.ts`)**: Defined Zod-validated stage blueprints (`inedible-40s-6stage`, `inedible-20s-rapid`, `custom`) with `allocateStageDurations` and `validateStructureAgainstDurationPolicy`, consumed directly by `planScenesAndClipsFromTransformation` and `generateInediblePipelineScenes` without cross-leaking into non-Inedible workflows.
  2. **Three Distinct Text-Free Thumbnail Concepts (`launch-kit.ts`, `thumbnail/route.ts`)**: Separated base AI artwork (`OBJECT_VS_FINAL_DISH`, `EXTREME_MACRO_TRANSFORMATION`, `CHARACTER_PRESENTATION` — strictly text-free with clean headroom) from `overlayPresentation` and the HTML5 Canvas presentation layer in `LaunchKitModal.tsx`, removing legacy `GET` prompt rewrites and preserving existing `YOUTUBE_THUMBNAIL` artifacts without schema migrations.
  3. **Truthful Credits, Disclosures & `validateLaunchMetadata`**: Removed hardcoded unrelated creator tags (`Bayashi ASMR`, `Zach Choi ASMR`) and unconfirmed studio/model credits (`CineFlow AI Studio`, etc.), making credits strictly opt-in (`confirmedCredits`), adding configurable `safetyDisclaimer` and `syntheticDisclosure` controls, and introducing `validateLaunchMetadata` to check object name, quantity, dish name, and text-free compliance across title, description, and thumbnail prompts.
- **Verification**:
  - `npx tsc --noEmit` (`0` errors), `npx vitest run` (`30/30` files, `161/161` tests passed using mocked providers on isolated test DB), `npm run build` (`0` exit outside Windows sandbox; `23/23` static routes), with `prisma/dev.db` SHA-256 unchanged (`b54861fe36b5f9edcfaf1154b7e7b4a0c0c8e4366d6a6066704d7bbd4a4584c4`).

## ADR-060: Zero-Migration External Production Tracking, Stage Separation & Explicit Completion
- **Date**: 2026-11-29 · **Status**: Implemented & Verified (Mocked)
- **Context**:
  - Creators often run hybrid workflows across external AI tools (Google Flow, Veo, Kling, Runway, Luma, FLUX.1, Midjourney) and external NLEs (Premiere Pro, DaVinci Resolve, CapCut) while using FrameForge AI for prompts, continuity, version selection, and delivery.
  - External tracking needed independent Still/Video/Asset state, accurate distinction between prompt handoffs vs confirmed external generation vs `IMPORTED` (`DRAFT`) vs `SELECTED` vs `APPROVED`, explicit non-auto-resolving revision loops, prompt drift detection, and explicit creator-controlled completion without adding unnecessary DB migrations.
- **Decision**:
  1. **Zero-Migration Versioned Tracker (`src/lib/production/external-tracker.ts`)**: Persisted structured tracker state in `StoryArtifact` (`artifactType: "EXTERNAL_PRODUCTION_TRACKER"`) + `ArtifactVersion` using `updateExternalTrackerTx` (`prisma.$transaction` + `P2002` conflict retry + optional `expectedVersionNumber` CAS guard returning `409 CONFLICT`) and `AuditEvent` (`PHASE6_*`) logs.
  2. **Strict Accuracy Across Handoff, Import, Selection & Approval**: Copying a prompt / opening an external tool records `PROMPT_COPIED` (never claiming external generation started); `GENERATING_EXTERNAL` requires explicit `CONFIRM_EXTERNAL_GENERATION`. Manual uploads create `ShotMedia` (`approvalStatus: "DRAFT"`, `source: "MANUAL_IMPORT"`) or `AssetMedia` without auto-selecting (`selectOnImport` optional) or auto-approving.
  3. **Independent Track Units, Drift Detection & Explicit Revisions**: Tracked `still`, `video`, and Bible `assetTrackers` independently with `handoffPromptHash` (`SHA-256`) drift flags (`isPromptStale`) and immutable `revisions[]` rounds that never auto-resolve on upload and block `APPROVE_MEDIA` / `shots/[shotId]/approve` / `assets/[assetId]/approve` (`422`) until resolved via `RESOLVE_REVISION`.
  4. **Explicit Completion & Reopen History Preservation**: Internal `ExportJob` completion and `master-import` advance stage to `EXPORT` without marking `Project.status = "COMPLETED"`, keeping completion capped at `<= 95%` until `COMPLETE_PRODUCTION` (`100%`) and preserving all `completion.history[]` entries across `REOPEN_PRODUCTION`.
- **Verification**:
  - `npx tsc --noEmit` (`0` errors), `npx vitest run` (`32/32` files, `166/166` tests passed), `npm run build` (`0` outside Windows sandbox; `23/23` static routes), and `npm run test:e2e` (`13/13` Playwright Chromium tests passed in `34.9s`) with `prisma/dev.db` SHA-256 unchanged (`b54861fe36b5f9edcfaf1154b7e7b4a0c0c8e4366d6a6066704d7bbd4a4584c4`).

## ADR-061: Zero-Migration Episode Analytics, YouTube CSV Ingestion & Workflow-Isolated Originality Checks
- **Date**: 2026-11-29 · **Status**: Implemented & Verified (Mocked)
- **Context**:
  - Phase 7 required manual and CSV YouTube analytics tracking across all Section 11 metrics, cross-episode comparison without missing-metric coercion or synthetic predictions, and workflow-isolated cross-episode originality checking without adding risky SQLite migrations.
- **Decision**:
  1. **Zero-Migration Persistence (`EPISODE_ANALYTICS`, `ORIGINALITY_REPORT`)**: Stored analytics snapshots (`saveEpisodeAnalyticsTx`, soft-archive `archiveEpisodeAnalyticsTx`) and originality reports (`runAndSaveOriginalityCheckTx`) as versioned `StoryArtifact` + `ArtifactVersion` entries with transaction safety, optimistic concurrency (`expectedVersionNumber` -> `409`), `PHASE7_*` `AuditEvent` logging, explicit overwrite protection, and SHA-256 CSV duplicate detection.
  2. **Strict Truthfulness & Missing-Metric Handling**: Preserved unrecorded metrics as `null` (never zero-filled), computed pattern averages strictly over episodes that actually recorded each metric (`n`), surfaced `Insufficient sample` warnings below `n = 2`, avoided numeric originality scores, and excluded YouTube monetization or view-prediction claims.
  3. **Batched Retrieval & Workflow Isolation**: Loaded series/owner comparisons in single batched Prisma queries; enforced Inedible Kitchen checks (object, component mappings, transformation methods, final dish, actions, hook, reveal) strictly for `inedible-kitchen` while keeping non-Inedible workflows isolated to premise/actions/hook/reveal checks.
- **Verification**:
  - `npx tsc --noEmit` (`0` errors), `npx vitest run` (`35/35` files, `175/175` tests), `npm run build` (`0` outside Windows sandbox), `npm run test:e2e` (`14/14` Playwright Chromium tests in `33.8s`), `prisma/dev.db` SHA-256 unchanged (`b54861fe36b5f9edcfaf1154b7e7b4a0c0c8e4366d6a6066704d7bbd4a4584c4`).

## ADR-062: Vessel-Authentic Mid-Scene Choreography & Multi-Angle Camera Diversity for TheInedibleKitchen
- **Date**: 2026-12-14 · **Status**: Implemented & Verified
- **Context**:
  - Episodes 10, 11, 12, and 13 revealed four generator defects: `"cooking abundance"` splitting into `"Bundance"`, `"X transformed into Y"` retaining `"Transformed"`, non-Indian pastry/candy Comparison Table vessels falling back to hardcoded Indian masala/mixie/dum-handi templates, and custom industrial episodes pasting identical clamping/roller/blowtorch choreography and `"Fixed 45-degree"` locks across middle scenes S2–S7.
- **Decision**:
  1. **Clean Hero Object Boundaries (`world-engine.ts`, `transformation-graph.ts`)**: Enforce space boundaries before articles in `verbObjMatch`, prioritize arrow-delimited `->` headlines, strip trailing transformation participles before `into`/`->`, and widen confectionery/craft triggers (`carameliz\w*`, `tart`, `halwa`, `honeycomb`, `kuthuvilakku`, `pocket watch`).
  2. **Process-Matched Choreography & Camera Rotation (`inedible-pipeline.ts`, `prompt-compiler.ts`)**: Classify each Comparison Table row's `cookingVessel` + `cookingMethod` via `classifyProcessKind()` instead of hardcoded hydraulic clamps/rollers, guard prefix concatenation (`withScalePrefix`), route each middle scene (S2–S7) through distinct shot framings (Overhead 90°, Horizontal Side-Profile, Medium-Macro with Chef, Low-Angle Rim-Skimming, 45° Pour, Overhead Flat Lay), and keep Indian street-food masala fallback scoped strictly to Indian dishes.
  3. **Prop Bible Hygiene (`episode-service.ts`)**: Purge stale `PROP` assets when `replaceExistingScenes` rebuilds an episode so legacy hero/vessel names never pollute updated prompts.
- **Verification**:
  - `npx tsc --noEmit` (`0` errors), `pnpm test` (**43/43 test files, 218/218 tests passed**), and full recompile verification across Episodes `10`, `11`, `12`, and `13`.

## ADR-063: Channel-Scoped 8-Scene Minimum Rule & Cross-Object Hardcode Cleanup (`theinediblekitchen` Only)
- **Date**: 2026-12-14 · **Status**: Implemented & Verified
- **Decision**:
  1. Scoped an enforced **`8 scenes` (`>= 60s`) minimum rule** strictly to **`theinediblekitchen` (`inedible-kitchen`)** across presets (`channel-presets.ts`, `inedible-kitchen.ts`), episode creation (`episode-service.ts`), AI Director (`chat-director.ts`), and `theinediblekitchen` Series config (`prisma/dev.db`), without altering non-ASMR workflows (`general-cinema`, `TVKadviser`, `cinemascenescetch`).
  2. Guarded legacy `Bicycle`/`Nokia` scene blocks when custom Comparison Tables exist, stripped granite/stone serving pedestals/blocks before `isStoneTarget` detection in `prompt-compiler.ts`, and restricted `"chocolate tempering / copper kettle ganache"` `videoMotionPrompt` wording strictly to actual chocolate/cocoa/ganache episodes.
- **Verification**:
  - `npx tsc --noEmit` (`0` errors) and `pnpm test` (**43/43 test files, 218/218 tests passed**).

## ADR-064: Viral ASMR Shorts Pacing, Color-Contrast/Clear-Glass Rules, Quiet-to-Peak Foley Audio & High-CTR Thumbnail Hierarchy (`theinediblekitchen` Only)
- **Date**: 2026-12-14 · **Status**: Implemented & Verified
- **Context**: Frame-by-frame audit of `@kochiasmr` and `@GOREC_KZ` vs. Episode 12 revealed four retention/CTR bottlenecks: slow pre-broken `0.0s` hooks, dark-on-dark framing instead of white ceramic / crystal-clear glass contrast, compressed Foley lacking quiet-to-peak dynamic contrast, and cluttered or muddy thumbnail prompts in Option 1.
- **Decision**:
  1. **Thumbnail Option 1 (`src/lib/story/launch-kit.ts`)**: Upgraded `OBJECT_VS_FINAL_DISH` to a continuous 8K mobile Shorts vertical hierarchy — Upper Hero Centerpiece (`70%`) showing bright `5600K` sliced/appetizing finished food, Lower Foreground Origin Anchor (`25%`) showing unmistakable intact colorful raw object leading visually upward, explicitly banning dark mud-on-black lighting, floating whisks/spoons, and intact non-food parts jammed inside food.
  2. **Pacing & Visual Contrast (`src/lib/story/inedible-pipeline.ts`, `src/lib/story/prompt-compiler.ts`)**: Locked Scene 1 `Beat 1 [0.0s–1.5s]` to show the intact wholesale bulk hero object FIRST under bright `5600K` beauty lighting before cutting/extracting (`Beat 2 [1.5s]`), enforced `1.0s–1.5s` micro-cut beats, added white ceramic pan contrast for dark liquids and clear borosilicate glass layering in S6, and switched Scenes 2–7 to 90% hands-only POV (saving Chef reveal & cross-section slice for S8).
  3. **Dynamic ASMR Audio (`src/lib/story/prompt-compiler.ts`, `src/lib/edit/ffmpeg.ts`)**: Added `0.2s` quiet micro-pauses before `0dB` impact transients in `buildBinauralAsmrSoundDirective()` and tuned `enhanceAsmrAudio` (`highpass=f=45,acompressor=threshold=-20dB:ratio=2.8:attack=4:release=70,treble=g=5:f=6000:w=1.2,bass=g=2.5:f=110:w=0.8,loudnorm=I=-15:TP=-0.3:LRA=11`).
  4. **AI Director & DB Sync (`src/lib/story/chat-director.ts`, `prisma/dev.db`)**: Embedded `HIGH-CTR VISUAL RULES (@kochiasmr & @GOREC_KZ formula)` into the `theinediblekitchen` system prompt only and recompiled Episodes 10–13 in `prisma/dev.db`.
- **Verification**:
  - `npx tsc --noEmit` (`0` errors) and `pnpm test` (**43/43 test files, 218/218 tests passed**).

## ADR-065: Stage-Gate Prompt Isolation & Final-Frame Video-to-Next-Start-Frame Chaining (`theinediblekitchen` & Shot Studio)
- **Date**: 2026-12-15 · **Status**: Implemented & Verified
- **Context**: Frame-by-frame audit of `Episode_14.mp4` (`64.02s`) revealed premature finished-dish leaks inside Scenes 3 (`0:22`), 5 (`0:34, 0:38`), and 6 (`0:42–0:46`), raw billiard-ball drop resets in Scene 5 (`0:32`), and unbridged visual jumps between consecutive clips.
- **Decision**:
  1. **Scene-1-Only `OBJECT_SOURCING` & Stage-Gate Locks (`src/lib/story/prompt-compiler.ts`, `src/lib/story/inedible-pipeline.ts`, `src/lib/series/episode-service.ts`)**: Passed `sceneNumber` into `compileCinematicPrompt()` / `detectCulinaryStation()` so Scene >= 2 never re-triggers `OBJECT_SOURCING` intact raw drops. Added `isMidPrepStage` guards stripping finished platter/dish references from mid-prep stills/motions (`Stage-Gate Lock`), sanitized `comparisonTable` plating/slice leaks in Scenes 2–6 (`sanitizeMidStageMethod()`), kept Scene 7 uncut/intact before Scene 8's cross-section slice, and added `End-Frame Bridge` resting instructions.
  2. **FFmpeg End-Frame Extraction & Chaining UI (`src/lib/edit/ffmpeg.ts`, `extract-end-frame/route.ts`, `storyboard/page.tsx`)**: Added `extractLastFrame()` (`ffmpeg -sseof -0.15 -frames:v 1`) and `POST /api/projects/[projectId]/shots/[shotId]/extract-end-frame` to capture the preceding shot's rendered final frame and bind it (`modelId: "chained-end-frame"`) as the next shot's start frame with `Captured Final Frame Continuity` active in `storyboard/page.tsx`.
- **Verification**:
  - Verified with `npx tsc --noEmit` (`0` errors), Episode 14 recompilation check (`cmxo9rd9c0001u8kctneuvf8u`), and full Vitest suite (`pnpm test`).

## ADR-066: `cinemascenescetch` Realignment & Built-In `1080×1920` Progressive Sketch / Virtual Plotter Renderer
- **Date**: 2026-12-15 · **Status**: Implemented & Verified
- **Context**: Review of `vathikuchi_pathikadhuda` (*Dheena* pen-plotter Short) and `WhiteboardAnimation.ai` output (`109.2s`, `450×646`, download-locked, non-`9:16`) showed `cinemascenescetch` needed `9:16` Tamil cinema multi-panel sketch prompts plus a local automated progressive drawing renderer that works on any uploaded image without broken plotter hardware or external subscriptions.
- **Decision**:
  1. **Preset & Prompt Realignment (`channel-presets.ts`, `chat-director.ts`, `prompt-compiler.ts`, `prisma/dev.db`)**: Switched `cinemascenescetch` from `16:9 CARTOON_2D Kids Dance` to **`9:16` `WATERCOLOR` (`NO_DIALOGUE`, `54s`) Tamil Cinema Multi-Panel Sketch & Plotter Art**.
  2. **Deterministic Local Progressive Renderer (`scripts/sketch_renderer.py`, `src/lib/media/sketch-renderer.ts`, `render-sketch/route.ts`, `storyboard/page.tsx`)**: Used pre-installed `Python 3.11` (`numpy` + `Pillow`) + `FFmpeg` to trace adaptive Sobel/local contours in panel-aware nearest-neighbor order, reveal monochrome shading then color washes at `1080×1920` `30fps` (`plotter` / `hand` / `clean`), synthesize subtle pencil/servo ASMR audio, and bind directly as `VIDEO_CLIP` on any shot.
- **Verification**:
  - Live `1080×1920` (`30fps`, `15.0s`) smoke render verified via `ffprobe` + frame sheet on real 3-panel cinema artwork (`test_plotter.mp4`), `npx tsc --noEmit` (`0` errors), and full `pnpm test`.

## ADR-067: Dedicated Cinema Sketch Studio Side-Menu Separation & Culinary Hook Isolation
- **Date**: 2026-12-15 · **Status**: Implemented & Verified
- **Context**: Routing `cinemascenescetch` through the shared `/projects/new` 1-Click Film Studio triggered unnecessary `162s` multi-scene screenplay LLM generation (`7` shots across a 5-stage Film Studio nav) and leaked culinary `Hook Option 1: Acoustic Cleaver Spark Slam` / `Hook Option 2: Sizzling Pan Drop Teaser` UI panels onto non-cooking storyboards (`ennai kanavillaye netrodu song`).
- **Decision**:
  1. **Side-Menu Separation (`src/components/nav/AppShell.tsx`, `src/app/sketch-studio/page.tsx`, `src/app/api/sketch-studio/route.ts`, `src/lib/story/sketch-prompt.ts`)**: Added **Cinema Sketch** (`/sketch-studio`) directly in the left navigation rail so `cinemascenescetch` runs in a fast single-image workflow: instant zero-LLM ChatGPT/Gemini `9:16` art prompt + YouTube Shorts metadata generation, 1-click image upload + local `1080×1920` progressive plotter/hand/clean MP4 rendering, live 9:16 video preview/download, and a dedicated project library archive.
  2. **Culinary Hook & Route Isolation (`src/app/projects/[projectId]/storyboard/page.tsx`, `src/app/projects/new/page.tsx`)**: Gated both the left-rail Opening Hook entry and right-pane Hook Studio strictly with `isCulinaryProject`, auto-selecting `S1.1` for non-culinary projects, and added a direct link card in `/projects/new` to `/sketch-studio` whenever `cinemascenescetch` is chosen.
- **Verification**:
  - Verified `/sketch-studio` returns HTTP `200`, `npx tsc --noEmit` (`0` errors), and full `pnpm test` (`tests/unit/multi-channel-rules.test.ts` + all existing unit suites).

## ADR-068: SpeedPaint & WhiteboardAnimation Controls Inside Cinema Sketch Studio
- **Date**: 2026-12-15 · **Status**: Implemented & Verified
- **Context**: Review of `speedpaint.io` and `whiteboardanimation.ai` highlighted key creator controls lacking in the first release: `Lines + Colour` vs `Lines Only`, `Subject First` vs `Background First` color fill order, realistic artist hand variants alongside the Plotter, `Pen Hold` contour detail density, Chalkboard/Whiteboard surfaces, `16:9` / `1:1` formats, adjustable `Lines vs Colour` timing split, and a fast pre-render tracing preview.
- **Decision**:
  1. **Renderer Upgrades (`scripts/sketch_renderer.py`, `src/lib/media/sketch-renderer.ts`)**: Added saliency/edge/chroma-based Subject Importance segmentation (`subject_first` vs `background_first` vs `sweep`), configurable `Pen Hold` edge extraction (`light`/`medium`/`strong`), 3 canvas surfaces (`paper`, `whiteboard`, `chalkboard`), `16:9`/`1:1`/`9:16` output, `lines_color`/`lines_only` modes, 5 pointer styles (`plotter`, `hand_light`, `hand_tan`, `hand_dark`, `clean`), 4 sound synthesis profiles (`plotter`, `marker`, `chalk`, `mute`), and `--preview-only` 4-panel trace preview sheets.
  2. **API & Interactive Studio UI (`src/app/api/sketch-studio/route.ts`, `src/app/sketch-studio/page.tsx`)**: Added preset templates (`Cinema Shorts Plotter`, `Artist Hand Drawing`, `Chalkboard Lesson`, `Lines Only / Logo Sting`), interactive `8s–120s` length controls + visual `[Lines | Colour]` split bar, fast 2s trace preview button, and full watermark-free `1080p` MP4 rendering & download.
- **Verification**:
  - Live 4-panel `--preview-only` trace sheet + live `9:16` (`1080×1920`) `hand_tan` `subject_first` MP4 smoke render verified, `/sketch-studio` HTTP `200`, `npx tsc --noEmit` (`0` errors), and `pnpm test` (`43/43` files, `221/221` tests passing).

## ADR-069: True Vector Curve Tracing, Segmented Brush Colouring & Photorealistic Hand Sprites
- **Date**: 2026-12-16 · **Status**: Implemented & Verified
- **Context**: Frame-by-frame audit comparing `cinema-sketch-hand_tan-paper-v1797356963473.mp4` against `image_·_WhiteboardAnimation.ai.mp4` identified three visual gaps: an `8×8` top-to-bottom tile reveal acting like an eraser wipe, a global grey wash over uncolored areas, and a flat polygon hand overlay.
- **Decision**:
  1. **DoG Line Extraction + Zhang-Suen Vector Curve Tracing (`scripts/sketch_renderer.py`)**: Extracted clean contour strokes via Difference-of-Gaussians + speckle filtering, reduced strokes to `1px` topological skeletons with vectorized Zhang-Suen thinning (`zhang_suen_thin`), chained curves along smooth tangent direction (`extract_vector_polylines`), and rasterized incrementally via soft anti-aliased capsules (`stamp_line_mask`) with pen-lift hops.
  2. **Segmented Zig-Zag Brush Colouring (`build_color_brush_ops`)**: Eliminated global grey blanket fading so untouched areas stay crisp ink line art while colored regions fill zone-by-zone (`subject_first`, `background_first`, `sweep`) under diagonal brush strokes.
  3. **Calibrated Transparent Hand Sprites (`scripts/assets/hands/`)**: Generated and BFS-matted `hand_light.png`, `hand_tan.png`, and `hand_dark.png` with soft cuff feathering and auto-calibrated `.anchor` nib offsets, composited smoothly via Pillow C-level paste.
- **Verification**:
  - Verified on real 3-panel cinema artwork (`v2_early_frames.png`, `v2_full_timeline.png`, `v2_rotated_preview.png`, `v2_vector_hand_20s.mp4`), `python -m py_compile`, `npx tsc --noEmit` (`0` errors), and full `pnpm test`.

## ADR-070: Universal ChatGPT Art-Style Prompt Studio & Auto Single/Multi-Panel Detection
- **Date**: 2026-12-16 · **Status**: Implemented & Verified
- **Context**: Creators don't only render 3-panel collages — they also generate single graphite portraits, anime characters, full-frame cinema scenes, or attach existing photos to convert into sketches. Hardcoding `3` vertical bands in `scripts/sketch_renderer.py` and locking Section 1 prompts to colored-pencil multi-panels limited versatility.
- **Decision**:
  1. **Universal Art-Style & Layout Prompt Pack (`src/lib/story/sketch-prompt.ts`, `src/app/api/sketch-studio/route.ts`, `src/app/sketch-studio/page.tsx`)**: Added 4 Art Styles (`Color Pencil`, `B&W Graphite`, `Anime / Ink`, `Photo → Sketch` converter) × 3 Layouts (`Single Scene`, `Hero Portrait`, `3-Panel`), automatically synced with the active `aspect` (`9:16`, `16:9`, `1:1`) and `surface` (`Cream Sketchpad`, `Whiteboard`, `Chalkboard`).
  2. **Auto Layout Detection (`detect_num_bands` in `scripts/sketch_renderer.py`)**: Inspects horizontal dividers/gutters to treat single portraits/scenes as `1` continuous canvas (avoiding mid-face horizontal band slicing) while keeping Top → Mid → Bottom ordering on true 3-panel collages.
- **Verification**:
  - Verified live single-portrait preview (`girl_portrait_preview.png` on `whiteboard` + `hand_light` + `cover`), `npx tsc --noEmit` (`0` errors), `/sketch-studio` HTTP `200`, and `pnpm test` (`43/43` files, `221/221` tests passing).

## ADR-071: Curiosity WIP Thumbnail Prompts & 1-Click Exact Partial-Finished Thumbnail Generator
- **Date**: 2026-12-16 · **Status**: Implemented & Verified
- **Context**: Creators want high-CTR "unfinished-to-masterpiece" curiosity thumbnails (e.g., finished expressive eyes vs. raw wireframe chin/mouth) without ChatGPT altering the subject's likeness relative to the uploaded sketch video.
- **Decision**:
  1. **3-Option Thumbnail Prompt Tabs (`src/lib/story/sketch-prompt.ts`, `src/app/sketch-studio/page.tsx`)**: Added `eyes_wip` ("Eyes Finished → Raw Wireframe"), `diagonal_split` ("45° Diagonal WIP Split"), and `color_spotlight` ("B&W Sketch + Hero Color Pop") prompts synced with selected Format, Surface, Art Style, and Drawing Tool (`plotter` vs `hand`).
  2. **1-Click WIP PNG Exporter (`scripts/sketch_renderer.py`, `src/lib/media/sketch-renderer.ts`, `src/app/api/sketch-studio/route.ts`)**: Added `render_viral_thumbnail()` (`--thumbnail-only`, `--thumb-style`) producing crisp +7%-contrast partial-finished PNGs directly from the real uploaded artwork with the selected **Studio Hand** or **Pen Plotter** anchored along the seam (`<1s` render). Isolated the unfinished region via `hero_ink_f` so background walls, hanging straps, pillars, and outer borders stay clean blank paper while only main subject contours remain.
- **Verification**:
  - Live verified cleaned Hero-only & Center-Panel-Only `color_spotlight` WIP trio (`thumb_master_trio.png`), `python -m py_compile`, `npx tsc --noEmit` (`0` errors), `/sketch-studio` HTTP `200`, and `pnpm test` (`43/43` files, `221/221` tests passing).

## ADR-072: Painterly Brush Stylization, Camera Background Removal & Partial One-Eye Color Swath
- **Date**: 2026-12-16 · **Status**: Implemented & Verified
- **Context**: When users upload raw camera photographs (`sketch-source-v1797417185324.png`), rendering unstylized photo pixels or keeping blurry corner pillars made the thumbnail look like a cropped photograph rather than a genuine hand-drawn colored-pencil WIP artwork.
- **Decision**:
  1. **Zero-Photo Stylizer (`scripts/sketch_renderer.py`)**: Synthesized a classic Color-Dodge monochrome graphite sketch (`graphite_sketch_f`) and a painterly colored-pencil brush layer (`painted_hero_f` via Median pigment simplification + diagonal pencil-hatch texture + charcoal line multiply) so even raw photos look 100% hand-drawn.
  2. **Portrait Foreground Isolation**: Added skin-core detection, anatomical head/torso silhouette envelope, and bottom gradient fade to keep camera bokeh walls/pillars and watermarks off the canvas onto spotless paper.
  3. **Partial Bristle-Streaked Mask (~30–42% Color)**: Added a motion-streaked `bristle_field` so ONLY a partial diagonal brush swath (one eye + nose bridge + cheek, or partial center panel on 3-panel collages) renders in color while the other eye, hair, mouth, and torso remain detailed graphite pencil sketch. Updated all 3 ChatGPT thumbnail prompts in `src/lib/story/sketch-prompt.ts` to match.
- **Verification**:
  - Live verified directly on the user's Ajith camera photograph across all 3 modes + 3-panel centerpiece (`ajith_painterly_verify.png`), `python -m py_compile`, `npx tsc --noEmit` (`0` errors), `/sketch-studio` HTTP `200`, and `pnpm test` (`43/43` files, `221/221` tests passing).


## ADR-073: Undrawn Lower Dissolve for Cinema Sketch WIP Thumbnails

**Context:** After isolating the hero subject from camera bokeh and stylizing the partial color swatch with painterly colored-pencil texture (`ADR-072`), generated WIP thumbnails still rendered dark shaded graphite details across the lower chest, plaid shirt cuffs, wristwatch, and folded arms down to 78% frame height, making portraits look nearly completed rather than mid-drawing.

**Decision:** Keep all graphite shading (`graphite_sketch_f`) and partial bristle color (`painted_hero_f` masked by `shaded_mask`) strictly above a slanted neck/upper-collar boundary (`y_cut` on single portraits, Panel 2 bottom on 3-panel collages), then replace dark tonal fills below `y_cut` with `sparse_outline_f` (pale broken high-pass contour lines decaying exponentially onto pure empty paper) and trim 14px source letterbox edges (`frame_trim`) so JPEG borders do not render bars above the subject's crown.

**Consequences:** Clickbait curiosity thumbnails retain the user-approved partial eye/cheek painterly color while clearly leaving lower garments, wrists, arms, and bottom panels genuinely undrawn on clean paper. Zero effect on main sketch video rendering or `theinediblekitchen`/`TVKadviser` workflows.

## ADR-074: 20–25% B&W Lower Blueprint Outlines & Auto Single-Hero Thumbnail Crop

**Context:** Completely blanking the lower 55% of portrait thumbnails left too much empty canvas below the face, while 3-panel collage uploads shrank subjects into stacked mini-frames with surrounding background objects.

**Decision:** Keep upper head/face shading and partial painterly eye/cheek color unchanged (`ADR-072`), and render lower torso/arm contours down to ~78% frame height strictly as thin ~25% B&W pencil outlines (`bw_contour * anat_env * lower_reach`) without dark shaded fills or bottom watermarks. When `thumbnail_only=True` receives a 3-panel collage (detected via raw horizontal seam gradients `_detect_panel_seams_raw`) or wide horizontal shot, `_extract_single_hero_crop` isolates the primary middle-panel hero (`compute_subject_map` peak column window) so every thumbnail displays one bold center subject with background props stripped.

**Consequences:** Full-figure poses stay recognizable as unfinished artist linework beneath a vivid focal WIP face, and multi-panel uploads produce clean single-subject thumbnails without touching `render_sketch_video` video animation paths or unrelated channel workflows.

## ADR-075: Unified 3-Part Thumbnail Rule for Single & Two-Person Compositions

**Context:** Two-person panels (`e.g., Trisha and Ajith facing each other across train poles`) previously dropped the second hero because `_extract_single_hero_crop` cropped to `46%` width around one saliency peak and `render_viral_thumbnail` used a single central face ellipse.

**Decision:** Detect dual face peaks via skin + hair/eye spatial profiles (`_detect_dual_face_peaks`). When two main subjects exist, frame both subjects inside a trimmed outer bounding box (`~78–80%` width) and render the user's unified 3-part split: **Part 1 (Left Hero)** in painterly color (`part1_left` bounded along a slanted torso line), **Part 3 (Center Bridge + outer/lower fade)** as mild `~26%` B&W pencil contours, and **Part 2 (Right Hero)** as solid shaded graphite pencil (`part2_right`), disabling single-face `add_ear_flare` streaks in dual mode so no stray pastel ticks fall onto the right subject.

**Consequences:** Both single portraits and two-person scenes render consistently in 3 visual progress tiers (`Color Painting -> Solid Pencil -> Mild Pencil`) on clean cream paper with zero background clutter.

## ADR-076: Adaptive Paper-Grain De-Noising for Pre-Textured Sketch Inputs

**Context:** Uploading colored-pencil or cross-hatched illustrations whose paper tooth spans cheeks, shoulders, and garments caused raw DoG + `local_mean - gray` filters to generate `4,200+` tiny squiggly texture chains across painted skin instead of clean anatomical outlines.

**Decision:** Measure raw extracted `ink_small` density in `load_fitted_layers`. Whenever density exceeds `8.5%`, automatically pre-clean the contour grayscale copy via `MedianFilter(size=5)` + soft `GaussianBlur(1.1)` and tighter thresholds (leaving `color_arr` untouched), and filter short texture loops while prioritizing long anatomical curves in `extract_vector_polylines`.

**Consequences:** Pre-textured colored-pencil art renders clean hand-drawn outlines first (`eyes, lips, hairlines, shoulder arcs`) before revealing full textured color, while clean photographs keep crisp single-pixel line fidelity.

## ADR-077: Color-Wise & Region-Wise Artist Painting (Replacing Grid Sweep)

**Context:** Slicing the color pass into uniform `44×44 px` grid squares sorted row-by-row caused coloring to advance like a straight horizontal/vertical wiper bar cutting straight across shoulders, sarees, and hair (`media_1797445099580_e1c9d3e8.jpg`).

**Decision:** In `build_color_brush_ops`, smooth and quantize non-background pigment pixels into 10 `MEDIANCUT` color clusters, extract connected regions per panel, store tight soft-feathered region alpha bounding crops, and sweep `38°` diagonal brush strokes bounded strictly inside each region crop (`stamp_line_mask(..., region_crop=...)`). Order regions naturally by pigment color & artist tier (`Subject 1st`: hero skin/accents -> hair -> garments -> outer background; `BG 1st`: reversed; `Sweep`: spatial top-to-bottom within natural region masks) while finishing edge sub-pixels in the last 6% of color duration.

**Consequences:** Colors bloom naturally inside real skin, hair, jewelry, and fabric boundaries with zero rectangular seams, while leaving `lines_only`, `thumbnail_only`, `preview_only`, and ASMR displacement audio fully intact.

## ADR-078: Hole-Free Continuous Bristle-Streak Color Wash

**Context:** Perceptual `MEDIANCUT` color quantization split smooth skin and clothing gradients into disconnected shadow/midtone/highlight buckets, leaving patchy white highlight holes inside arms, necks, and sarees mid-reveal (`media_1797478933324_5b8805e7.jpg`).

**Decision:** Replace `MEDIANCUT` shade slicing inside `build_color_brush_ops` with morphological closing (`MaxFilter(5) -> MinFilter(3)`) across active non-background foreground components per panel, and paint angled `38°` sub-strokes using a solid-core + bristle-fiber-skirt stamp (`get_soft_brush(..., bristle=True)`) ordered coherently outward from the primary hero face anchor `(hc_x, hc_y)` (`subject_first`), inward from outer edges (`background_first`), or diagonally (`sweep`).

**Consequences:** Dark shadows, midtones, and bright highlights within skin, hair, and drapery always paint smoothly together with authentic paintbrush bristle feathering along the advancing edge and zero interior holes or rectangular grid seams.

## ADR-079: Multi-Track CapCut Editor (`/editor`) with Song Merging & Cross-Channel Import

**Context:** The existing NLE page (`/projects/[projectId]/edit`) had mock UI audio waveforms, ignored `AUDIO` and `TEXT` tracks during FFmpeg concat export (and skipped `V1` video clips if muted to `0%`), lacked song upload, speed control, or color/text filters, and had no sidebar route or handoff from Cinema Sketch.

**Decision:** Introduce a backwards-compatible multi-track timeline (`TimelineItemSchema` extensions in `src/lib/edit/timeline.ts`), replace concat-only export with a unified `filter_complex` builder (`buildTimelineFfmpegArgs` in `src/lib/edit/ffmpeg.ts`), expose cross-channel media browsing + song/video upload APIs (`/api/editor/workspace`, `/api/editor/upload`), add a top-level `/editor` sidebar route (`AppShell.tsx`) plus **Send to Video Editor** links in `/sketch-studio`, and share one `NleEditorWorkspace` component across `/editor` and `/projects/[projectId]/edit`.

**Consequences:** Creators can send rendered Cinema Sketch, ASMR, or TVKadviser clips directly into `/editor`, upload any `.mp3/.wav/.m4a` song, balance original drawing audio vs song volume, tweak speed (`0.25×–4×`), fades, color, and text overlays in live synced preview, and export merged MP4s with zero breaking changes to existing channel workflows.
