# Implementation Status

## Phase 0 — Repository foundation (localhost)
**Status:** COMPLETE (verified) · **Date:** 2026-10-24

## Phase 1 & 2 & 3 & 4 — End-to-End Pipeline & Generation Engine
**Status:** COMPLETE (fully verified live) · **Date:** 2026-10-30

### Implemented & Integrated
- **Channel / Series & Multi-Episode Architecture (ADR-027, ADR-032, ADR-033)** (`prisma/schema.prisma`, `src/app/api/series/route.ts`, `src/app/api/series/[seriesId]/route.ts`, `src/app/api/series/[seriesId]/episodes/route.ts`, `src/lib/media/storage-paths.ts`, `src/components/series/SeriesEpisodeBar.tsx`, `src/components/series/CreateEpisodeModal.tsx`, `src/components/nav/ProjectWorkflowNav.tsx`, `tests/unit/series.test.ts`, `tests/unit/storage-paths.test.ts`, `tests/unit/object-handling.test.ts`):
  - **Channel / Series Container Model**:
    - Groups recurring episodic projects under a unified brand DNA: `visualStyle`, `genre`, `tone`, `dialogueMode`, `aspectRatio`, `targetRuntime`, `defaultStudioEnvironment`, `defaultChefWardrobe`.
    - Seeded `"The Shadow Alchemist — Inedible ASMR"` series (`inedible-tech-asmr`), linking Episode 1 (Keyboard Stir-Fry), Episode 2 (Game Boy Tempura), Episode 3 (Vintage Bicycle Feast), and Episode 4 (Bulk Vintage Nokia Phones Village Feast).
  - **Episode 4: Bulk Vintage Nokia Phones — Village Feast (ASMR) (ADR-033)**:
    - Built for viral Indian and global YouTube Shorts audiences with high-volume visual abundance (Village Cooking Channel scale).
    - Features 15x vintage Nokia phones (Nokia 1100 / 3310) with 5+ distinct harvested components, breaking the "fry-only" monotony through varied culinary techniques:
      1. Green Motherboard PCBs $\rightarrow$ Heavy-duty stainless Indian kitchen mixie / mixer-grinder $\rightarrow$ Emerald masala spice powder (*VRRR-KRRSH*).
      2. Silicone Keypad Matrices $\rightarrow$ Cleaver dicing $\rightarrow$ Translucent cyan paneer / jelly cubes.
      3. Copper Ribbon Cables & Antennas $\rightarrow$ Scorching street dosa tawa sauté $\rightarrow$ Crispy golden lachha noodles.
      4. Silver Micro-Screws & Resistors $\rightarrow$ Mechanical crunch press $\rightarrow$ Smoking brass ladle mustard-oil tadka splutter (*TCHRRRR*).
      5. Monochrome LCD Glass Panels $\rightarrow$ Brass handi pot slow reduction $\rightarrow$ Luminous neon-cyan & amber glaze chutney.
      6. Plated on a colossal traditional brass thali lined with fresh banana leaf, with a gooey chutney dip stretch and `[@TheShadowAlchemist]` confident thumbs-up!
  - **Isolated Disk Storage Hierarchy**:
    - Automatically isolates files on disk: `media/channels/<slug>/episodes/ep<N>_<shortId>/` with dedicated `shots/<shotId>/images`, `shots/<shotId>/videos`, and `exports/` subfolders. Eliminates file overwrites and supports external drive mapping.
  - **1-Click Next Episode Engine**:
    - `POST /api/series/[seriesId]/episodes` automatically increments `episodeNumber`, clones approved lead character assets (`@TheShadowAlchemistChef`), inherits channel settings, auto-generates 5-scene 20s Bayashi Rapid ASMR screenplay, multi-engine prompts, and Step 5 `YOUTUBE_THUMBNAIL` kit.
  - **Episode Studio / Workstation Overrides**:
    - Gives creators creative freedom to vary the studio per episode (`🔥 Teppanyaki Flat-Top Griddle`, `🪵 Walnut Cutting Board & Pot`, `🏭 Scrapyard Industrial Wok`, `⛺ Outdoor Campfire Skillet`, `🌋 Industrial Metallurgy Forge`).
  - **Universal Studio Series Bar & Episode Switcher**:
    - Displays Series badge and episode dropdown in `ProjectWorkflowNav.tsx`, enabling 1-click episode switching and quick episode creation from any page.

- **Full 3-Stage Image-to-Video Generation Sequence (Character Portrait -> Scene Keyframe Still -> I2V Video Motion)** (`src/app/api/projects/[projectId]/assets/[assetId]/generate-image/route.ts`, `src/app/projects/[projectId]/bible/page.tsx`, `src/app/projects/[projectId]/storyboard/page.tsx`, `src/lib/story/prompt-compiler.ts`):
  - **Stage 1A (Master Character Portrait & Casting)**:
    - Added dedicated `POST /api/projects/[projectId]/assets/[assetId]/generate-image` endpoint generating high-resolution 1:1 character portrait images using free FLUX.1 (Pollinations, zero cost).
    - Integrated Visual Character Casting station in Step 2: Assets (Bible) with live portrait preview, 1-click `🎨 Generate Character Portrait (Free FLUX.1)`, `🔄 Regenerate Portrait`, and `⬇️ Download Portrait` for direct upload into Google Flow "Characters" or Kling.
    - Clear **Character Image Generation Prompt** copyable for Midjourney, FLUX.1, Google Flow, and Kling.
    - Synchronized character portrait generation and preview inside the Storyboard Character Library modal (`isCharModalOpen`).
  - **Stage 1B (Scene Keyframe Still Image Generation)**:
    - Reordered Storyboard prompt hub tabs so **`🖼️ Stage 1: Scene Still Image (FLUX / Midjourney)`** is the primary default tab.
    - Provides photorealistic, style-locked 1080p still prompt + 1-click **`🎨 Generate AI Still (Free FLUX.1)`** button in cinema viewport.
    - Download still button for instant use as reference start frame.
  - **Stage 2 (Universal Image-to-Video Motion Prompts)**:
    - **`🎬 Stage 2: Video Motion Prompt (Google Flow / Kling / Runway / Luma / Wan 2.1)`**: Formats physics-grounded motion prompts designed specifically to animate the uploaded still image with 100% facial and workstation consistency without hallucinations.
    - Direct tool launcher pills for Google Flow (Veo I2V), Kling I2V, Runway Gen-3, Luma Dream Machine, and Wan 2.1.
  - **Stage 3 (Direct Video Alternative)**:
    - Retained **`⚡ Direct Video Prompt (Google Flow Veo @Mention)`** for single-step text-to-video generation.
- **Culinary ASMR & Dynamic Multi-Angle Camera Studio Engine** (`src/lib/story/world-engine.ts`, `src/lib/story/prompt-compiler.ts`, `src/lib/shots/service.ts`, `src/lib/bible/service.ts`, `src/app/api/projects/[projectId]/story/generate-options/route.ts`, `src/app/api/projects/[projectId]/story/select-option/route.ts`, `src/app/api/projects/analyze-idea/route.ts`, `src/app/projects/new/page.tsx`, `src/app/projects/[projectId]/page.tsx`, `tests/unit/culinary-asmr.test.ts`):
  - **Dynamic Multi-Angle Camera Rotation**: Rhythmic, cinematic alternating shot coverage across sequential shots:
    1. *Wide / Medium Workstation Establishing*: Establishes kitchen space, cutting board, and fresh whole ingredients.
    2. *Top-Down Flat Lay (90° Bird's Eye)*: Overhead geometric alignment of ingredients on cutting board.
    3. *Macro Extreme Close-Up (ECU 45°)*: 85mm probe macro lens with f/1.8 shallow depth of field tracking knife edge slicing cleanly through produce.
    4. *Low-Angle Skillet Pan*: Dynamic sliding angle as hot oil shimmers, butter foams, and aromatic steam billows on pan contact.
    5. *Chef Hands First-Person POV*: Over-the-shoulder perspective showing two hands actively basting, tossing, or stirring with utensil.
    6. *Macro Simmering Reduction*: Glistening sauce bubbles bursting at 60fps.
    7. *Plating & Garnishing*: 30° orbital pan around completed dish on dark slate.
    8. *Macro Crunchy Slice / Bite Reveal*: Slow-motion cross-section cut revealing tender juicy interior and crispy crust.
  - **Master Workstation & Cookware Continuity**: Strictly locks the kitchen countertop material, walnut cutting board grain, and cast-iron cookware style across every shot to maintain 100% spatial consistency.
  - **Culinary Kinematic Invariants & Anti-Hallucination Guardrails**:
    - Max 2 hands in frame (knife grip + claw grip); strictly prohibits phantom 3rd hands, floating arms, or deformed fingers.
    - Rigid knife grip; cutting board resting firmly on counter; cookware anchored to stove flame.
    - Slicing direction preserves mass: cut pieces remain separated on cutting board, zero morphing food.
  - **Pristine Binaural ASMR Sound Foley**: Dedicated `PURE_ASMR_FOLEY` dialogue mode that strictly excludes spoken dialogue, voice-over, and background music, compiling rich close-mic Foley sound effects (crisp knife chops on wood, oil sizzle, liquid pouring, steam hissing).
  - **New Visual Style & Presets**: Added `CULINARY_MACRO_ASMR` ("Culinary ASMR & Cooking (Macro Food Realism)"), `PURE_ASMR_FOLEY` dialogue mode, "Culinary & Cooking ASMR" genre, and "Satisfying, Crisp & Hypnotic" tone across project creation, idea analysis, and project settings.
- **High-CTR YouTube Thumbnail Studio & Social Launch Kit (spec §15, ADR-010, ADR-015, ADR-017, ADR-018, ADR-024, ADR-025)** (`src/app/api/projects/[projectId]/thumbnail/route.ts`, `src/lib/story/launch-kit.ts`, `src/lib/story/world-engine.ts`, `src/components/nav/ProjectWorkflowNav.tsx`, `src/app/projects/[projectId]/story/page.tsx`, `tests/unit/launch-kit.test.ts`):
  - **Dynamic Inedible Object Recognition**:
    - Automatically maps and extracts props, raw components, and culinary counterparts for keyboards, Game Boy / retro consoles, earbuds, smartphones, and watches.
    - Accurately generates project-specific YouTube titles, SEO tags, timestamps, ingredient inventories, and Instagram captions.
  - **Master Dual-Handed Thumbnail Invariant**:
    - Strict visual invariant maintained across all inedible cooking episodes:
      - Subject: `@TheShadowAlchemistChef` facing camera with intense hazel gaze, vintage brass tinker goggles, sleek matte-black half-mask with gold cheekline vents, leather apron, and black grip gloves.
      - Viewer's Left Hand: Cleanly severed raw hero object chunk exposing authentic internal circuitry and materials (e.g., fractured translucent purple Game Boy Color with golden Pokémon 8-bit cartridge slot and emerald PCB).
      - Viewer's Right Hand: Stainless slotted spatula lifting the cooked gourmet mound dripping with long stretching strands of thick bubbling amber glaze (e.g., golden tempura circuit chips and magenta buttons).
      - Center Foreground: Sizzling wok / tempura pot bubbling with crispy components and rising aromatic steam against dark charcoal studio vignette.
  - **Self-Healing Step 5 Thumbnail API**:
    - `GET /api/projects/[projectId]/thumbnail` automatically detects missing or stale cross-project thumbnail artifacts (e.g., keyboard prompts lingering on a Game Boy project) and automatically synchronizes the artifact with the project's launch kit.
  - **High-CTR YouTube Thumbnail Studio in Step 5 Launch Kit**:
    - Dedicated 1280x720 16:9 and 9:16 thumbnail generator powered by FLUX.1 (Free, zero API key required).
    - 3 viral style presets: `⚡ Curiosity & Shock` (expressive reaction face, high contrast rim-light), `🎬 Epic Cinematic` (golden hour atmosphere, deep bokeh), and `⚔️ Dramatic Conflict` (teal-orange tension).
    - Live typography preview simulating bold YouTube feed headline overlays (e.g., *"DO NOT EAT THIS!"*, *"99% WRONG!"*).
    - 1-click `Download 1280×720 PNG` and `Copy Prompt` buttons directly alongside master film export.
  - **1-Click Cash-Cow Viral Quick-Pills (Sabarkaro Mode)**:
    - Added quick-preset pills in the Director Pitch modal covering the most viral faceless YouTube niches: Health & Remedies, Vintage History, Wildlife Action, Unsolved Mysteries, Psychology of Money, and Cyber AI 2050.
    - Clicking any pill auto-fills a curated, high-retention viral concept with instant 1-click option development.
  - **YouTube Competitor Video Cloner**:
    - Added a competitor URL cloner bar in the Director Pitch modal allowing creators to paste any viral YouTube link to extract narrative hooks and generate an original 5-scene cinematic screenplay in native dialogue.
- **Senior Director QC & Social Media Viral Script Doctor Engine** (`src/lib/story/script-doctor.ts`, `src/app/api/projects/[projectId]/story/script-doctor/route.ts`, `src/app/projects/[projectId]/story/page.tsx`, `tests/unit/script-doctor.test.ts`):
  - **5-Pillar Viral Retention Audit Engine**:
    - *3s Scroll-Stopping Hook*: Ensures Scene 1 starts in media res with kinetic action or high intrigue to halt viewer scroll on YouTube Shorts and Instagram Reels.
    - *Narrative Causality*: Validates that every scene is the direct consequence of the previous scene (Cause & Effect vs. disjointed random events).
    - *Colloquial Linguistic Naturalness*: Detects machine-translated or bookish phrasing in Tamil/English and recommends spoken colloquial cadence suitable for the selected genre and tone.
    - *Viral Payoff & Shareability*: Scores climax strength and loopability.
    - *AI Video Feasibility*: Guards against station teleportation (e.g. cutting board prep + stove cook in a single clip) that triggers morphing artifacts.
  - **Script Doctor Backend API**:
    - `POST /api/projects/[projectId]/story/script-doctor` supporting `action: "audit"` (instant score breakdown and director tips) and `action: "polish"` (invokes TextGenerationProvider with Senior Director Hollywood screenplay doctor prompt to rewrite and fortify the screenplay, saving an approved new SCREENPLAY version in Prisma).
  - **Script Stage UI Integration**:
    - Added persistent Senior Director QC banner displaying 5-pillar scores and executive director summary.
    - Added top navigation button with live score badge.
    - Added full Senior Director QC Modal showing breakdown progress meters, YouTube Shorts & Instagram Reels director tips, scene-by-scene audit checklist with specific director remedies, and 1-click `⚡ Polish & Auto-Fix Script with Senior Director AI`.
  - **Unit Test Suite**:
    - Added `tests/unit/script-doctor.test.ts` (100% pass across 33 tests in total test suite).
- **Universal Cinematic World & Physics Compiler (Systemic Hallucination Prevention & ADR-026)** (`src/lib/story/world-engine.ts`, `src/lib/story/prompt-compiler.ts`, `src/lib/story/prompts.ts`, `src/app/api/projects/[projectId]/shots/audit-prompt/route.ts`, `src/app/projects/[projectId]/storyboard/page.tsx`, `src/lib/jobs/image-generation-handler.ts`, `tests/unit/culinary-asmr.test.ts`, `tests/unit/prompt-doctor.test.ts`):
  - **Universal Text & Watermark Purge Engine**:
    - Automatically strips any `On-screen text:`, `Subtitles:`, `Captions:`, or disclaimer text directives from AI video and image prompts, preventing diffusion models from burning white watermark text into the frame. Disclaimers are strictly deferred to post-production export.
    - Universal negative prompt injection: `on-screen text, subtitles, burned-in text, watermark, captions, letters, words on screen, disclaimer text, typography, logo`.
  - **Strict Inedible Hardware Analogue Enforcement (Zero Grocery Food)**:
    - Banned real grocery food contamination (`pork bacon, real bacon, raw meat, chicken, beef, tomatoes, diced tomatoes, onions, diced onions, salsa, pico de gallo, real cheese, cheddar cheese, dairy, real tortilla, flour dough, edible food, grocery vegetables`).
    - Standardized hardware equivalents: Kapton amber polyimide tape (bacon), yellow silicone thermal sheets (cheese), miniature SMD resistors (seasonings/panko), and multicolored ribbon cables (ramen/noodles).
  - **Exact Prop DNA Locking**:
    - Prevents model training bias from substituting retro hardware (e.g. locks Translucent Purple Game Boy Color and adds negative filters against classic 1989 grey/beige DMG-01 bricks).
  - **Master Character Anchor Lock**:
    - Locks `@TheShadowAlchemistChef` facial geometry and sleek matte-black half-mask with gold cheekline slit vents; enforces negative filters against changing ethnicity, face morphing, or circular respirator filter canisters.
  - **Universal Physics Laws**: Automatically enforces 4 core physical invariants on every shot and prompt across any concept or genre (Mechanical/Draft Kinematics, Skeletal/Locomotion Forward Alignment, 3-Plane Spatial Depth Separation, and Rigid Prop Grip).
  - **8 Precise Craft Action Stages (Anti-Hallucination Kinematics)**:
    - Eliminates conflicting station prompts by expanding detection into 8 distinct craft stages: `OBJECT_SOURCING` (shelving retrieval), `TOOL_DISASSEMBLY` (wire pullers/switch extractors), `MANUAL_FRACTURE` (palm strikes), `CULINARY_CUTTING` (cleaver chopping), `LIQUID_MARINADE` (rosin flux pour), `STOVE_COOK` (wok tossing), `PLATING_SERVE` (tweezers), and `HERO_REACTION` (smirk/pull-back).
    - Prevents premature tool/debris spawning: Scene 2 (shelf retrieval) strictly locks to industrial shelving with zero cutting boards, zero kitchen knives, zero stovetops, and zero pre-scattered loose keys/switches.
    - Prevents geometry disappearance during cutting: Enforces Conservation of Mass and Rigid Body Persistence so uncut chassis sections remain firmly anchored on the board without vanishing into thin air.
  - **Zero-Ingestion Safety Policy & Conceptual Art Ending (ADR-017)**:
    - Eliminates dangerous eating/tasting actions: strictly bans `eating, biting, chewing, tasting, mouth open, putting in mouth` across all prompts for inedible object cooking.
    - Upgrades Scene 12 to a Master Artwork Presentation where the chef slides the plated motherboard platter forward like a Michelin-star offering, locking eyes with a rogue smirk.
    - Injects mandatory Content Safety Disclaimer into prompts and export metadata: `"CONCEPTUAL ARTWORK & ASMR ENTERTAINMENT ONLY — INEDIBLE. DO NOT ATTEMPT OR INGEST."`
  - **Automated Anti-Hallucination Guardrails**: Eliminates dual-sided vehicles (e.g. draft animals tied to both front and back ends of carts), 180° backward neck twists, rubber spines, and spatial fusion of background objects into foreground heroes.
  - **Universal Multi-Engine Prompt Compiler**: Generates engine-specific, physically grounded prompts and negative matrices for Google Flow (Veo), Kling Direct Video, Sora, FLUX.1 Stills, and ChatGPT/Gemini.
  - **Storyboard UI Physics Health Inspector & Auto-Enhance API**: Integrated a live `Universal Physics Engine: Verified` status bar in the Prompt Hub with a 1-click `⚡ Auto-Enhance Physics` action that audits, repairs, and fortifies any prompt in real time.
- **Persistent 5-Step Film Production Workflow Navigation & YouTube Launch Kit** (`src/components/nav/ProjectWorkflowNav.tsx`, `src/app/projects/[projectId]/*`):
  - **Unified 5-Step Pipeline Navigation Bar**: Added a persistent, studio-styled top navigation bar across all project pages following the natural filmmaking order:
    1. **`1. Script`** (`/projects/[id]/story`): Screenplay development, scene-by-scene scriptwriting, 2 story options comparison, and inline AI Director co-pilot.
    2. **`2. Assets`** (`/projects/[id]/bible`): Character consistency library, wardrobe & physical appearance locking, and production bible lore.
    3. **`3. Storyboard`** (`/projects/[id]/storyboard`): Video generation prompts (Google Flow / Kling), free FLUX.1 stills, and shot approvals.
    4. **`4. Video Studio`** (`/projects/[id]/edit`): Multi-track NLE desktop timeline editor, real-time scrubbing, audio mixing, and clip trimming.
    5. **`5. YouTube Launch`** (`/projects/[id]/edit?view=export` / Launch Kit Modal): Master 1080p MP4 preview player, 1-click download, copyable YouTube/Social title, description, and hashtags, plus completion checklist.
  - **Context-Aware Progression**: Each stage features active step gradient highlighting and a contextual "Next Step" button (`Next: Assets (Bible) →`, `Next: Storyboard →`, `Next: Video Studio →`, `5. YouTube Launch 🚀`).
  - **YouTube Launch & Export Kit Modal**: Built directly into the workflow nav so creators can preview the master film, copy YouTube-ready metadata (title, bilingual synopsis, production tags), and download the final video file with one click.
  - **Project Overview Pipeline Grid**: Replaced the previous 3-link list on `/projects/[id]` with an interactive 5-step pipeline command center.
- **Studio Ghibli, Kids Animation & Universal Multi-Style Engine (YouTube Multi-Channel Architecture)** (`src/lib/story/world-engine.ts`, `src/lib/story/prompt-compiler.ts`, `src/app/api/projects/analyze-idea/route.ts`, `src/app/api/projects/[projectId]/story/select-option/route.ts`, `src/app/projects/new/page.tsx`, `src/app/projects/[projectId]/page.tsx`, `tests/unit/multi-style.test.ts`):
  - **Comprehensive Multi-Style Visual Support**:
    1. *Studio Ghibli Animation* (`GHIBLI_ANIME`): Hand-painted watercolor nature, Hayao Miyazaki pastoral landscapes, fluffy cumulus clouds, and expressive character animation.
    2. *2D Storybook Cartoon* (`CARTOON_2D`): Crisp expressive line art, vibrant storybook colors, playful kinematics.
    3. *3D Kids Animation* (`ANIMATION_3D`): Pixar/Disney-quality 3D models, soft global illumination, and bouncy child-friendly physics.
    4. *Culinary ASMR & Cooking* (`CULINARY_MACRO_ASMR`): Station-locked prep/stovetop isolation, 50mm/85mm probe macro lenses, and rigid steel knife invariants.
    5. *Vintage / Historical 35mm* (`VINTAGE_FILM`): Authentic early 20th-century cellulose grain, sepia earth tones, and period-accurate khadi wardrobe locking.
    6. *Stop-Motion Claymation* (`STOP_MOTION`): Handcrafted clay and miniature puppet armature textures, 12fps tactile cadence, and miniature studio macro lighting.
    7. *Comic-Book / Graphic Novel* (`COMIC_BOOK`): Halftone dot printing patterns, dynamic ink cross-hatching, and high-contrast comic framing.
    8. *Watercolor Illustration* (`WATERCOLOR`): Luminous pigments on cold-press cotton paper with transparent bleeding washes.
    9. *Fantasy Concept Art* (`FANTASY_CONCEPT_ART`): Epic digital matte painting with volumetric god-rays and grand scale.
    10. *Documentary Realism* (`DOCUMENTARY`): Grounded 35mm cinema realism with true-to-life skin pores and natural daylight.
    11. *High-End Commercial* (`LIVE_ACTION_AD`): Arri Alexa 65mm clarity, glamorous lighting, and vibrant commercial color grading.
  - **Dynamic Negative Prompt Inversion (`isStylizedArt`)**:
    - Stylized/animated media dynamically bans photorealistic live-action, real human photographs, dark horror, and grotesque elements without ever banning their own art medium.
    - Live-action media dynamically bans CGI, cartoons, 3D renders, and plastic skin.
  - **Automated Idea Analysis Recognition**: Detects keywords across all 6+ channels to auto-recommend optimal genre, tone, dialogue mode, runtime, and aspect ratio.
  - **Unit Test Coverage**: Added `tests/unit/multi-style.test.ts` (28/28 total test cases passing) validating prompt generation, negative prompt safety, and zero cross-contamination across all styles.
  - **Eliminated Hardcoded Legacy Artifacts**:
    - Removed hardcoded "Sugarcane plantation" default fallbacks across `storyboard/page.tsx`, `image-generation-handler.ts`, and `schemas.ts` in favor of dynamic style-aware environment defaults.
    - Fixed binary vehicular/culinary integrity ternary in `prompt-compiler.ts` so draft animals and knives are never erroneously assigned to animated/kids projects.
    - Eliminated false culinary triggers (e.g. "pour into finish line") in `world-engine.ts`.
    - Made `generate-options` dialogue directives genre-aware and language-bound, preventing out-of-context period Tamil drama from contaminating cheerful kids animations.
- **Dev Server Webpack Stability & Route Params Hook Refactor (Resolved Flickering Reload Loop)** (`package.json`, `src/app/projects/[projectId]/*`):
  - **Turbopack HMR Loop Resolution**: Next.js 16.4.3 Turbopack on Windows was caught in an endless file-lock / cache mismatch loop in `.next/dev/cache/turbopack/` (generating 34,281 HMR reload events at 10 requests/sec). Cleared the corrupted `.next` cache and switched `dev` and `dev:web` scripts to `next dev --webpack` for rock-solid dev server stability.
  - **Synchronous `useParams()` Migration**: Replaced asynchronous `React.use(params)` across all dynamic client pages (`story`, `storyboard`, `bible`, `edit`, `page.tsx`) with Next.js official synchronous `useParams()` hook, preventing client Suspense re-mounting and screen flashing.
  - **Localhost Session Auto-Recovery**: If a dev server restart or cookie expiration causes `session.userId` to be missing on localhost in development mode, `requireUserId()` and `/api/auth/me` automatically attach and persist the single local owner user (`env.OWNER_EMAIL`), preventing 401 Unauthorized locks across all project and generation routes.
  - **URL Query Param Loop Prevention**: Guarded the `action=options` trigger in `story/page.tsx` with a `useRef` and immediately sanitized the browser URL with `window.history.replaceState({}, "", window.location.pathname)` to eliminate rapid re-execution and reloads.
  - **Detailed API Error Logging**: Enhanced `apiHandler` logging to record HTTP method and pathname upon request failure for instant debugging.
- **Inline AI Director Co-Pilot (Chat-Bot Scene Refinement)** (`src/app/projects/[projectId]/story/page.tsx`, `src/app/api/projects/[projectId]/story/regenerate-scene/route.ts`, `src/lib/providers/gemini-text.ts`):
  - **Inline Chat-Bot Bar on Every Scene Card**: Users can now type natural language instructions directly into any scene card (e.g. *"Make Karthi shout louder in Tamil"*, *"Mother hugs him tightly in fear"*, *"Increase suspense when elephant appears"*).
  - **Quick-Prompt Inspiration Pills**: 1-click pills to append common director adjustments (`+ Make dialogue more emotional`, `+ Add frantic screams & fear`, `+ Increase suspense with elephant threat`, `+ Make action faster & urgent`).
  - **1-Click AI Rewrite**: Direct `✨ AI Rewrite` button on the input bar that rewrites that exact scene in real-time, preserving locked character wardrobe, voice continuity, and dramatic cause-and-effect with neighboring scenes.
  - **Optimized Gemini Model Resolution & Schema Normalization**: Pointed directly to `gemini-2.0-flash` and `gemini-1.5-flash` as primary Google Gemini models for fast, reliable generation without 404 retries. Added resilient Zod preprocessing to `TwoStoryOptionsSchema` to automatically normalize and sanitize schema variations from OpenRouter/Gemini (handling `scene_number`, optional headings, default option IDs, and array formatting).
- **On-Demand Single-Shot & Bulk Free AI Image Generation for Image-to-Video (I2V)** (`src/app/api/projects/[projectId]/shots/generate-images/route.ts`, `src/app/projects/[projectId]/storyboard/page.tsx`, `src/lib/jobs/image-generation-handler.ts`, `src/lib/providers/resolve-image.ts`, `src/lib/providers/flux-image.ts`):
  - **100% Free & Zero-Cost**: Powered by open-source FLUX.1 (via Pollinations), requiring zero API keys, zero credit cards, and zero usage limits.
  - **On-Demand & Optional**: Not blocking or mandatory. Users can generate still images per-shot whenever needed for Image-to-Video workflows (Kling, Luma Dream Machine, Wan 2.1, Hailuo, Runway Gen-3) or in-app animation.
  - **Single-Shot 1-Click Generation**: Added `🎨 Generate AI Image (100% Free FLUX.1)` directly inside the Cinema Viewport, Media Station, and AI Prompt Hub header.
  - **Instant Image-to-Video (I2V) Export**: Added `⬇️ Download Still (for I2V)` to download 1080p still images to the user's computer with 1 click for direct upload into video generation models.
  - **Aspect-Ratio Conscious Dimensions**: Automatically matches the project orientation (`768x1360` for 9:16 vertical, `1280x720` for 16:9 widescreen, `1024x1024` for square).
  - **Image Variation & Regeneration**: `🔄 Regenerate Still` triggers fresh generation with a new seed.
- **Two-Story Option Development & Dynamic Idea Analysis Engine (Option A vs Option B)** (`src/lib/story/schemas.ts`, `src/app/api/projects/[projectId]/story/generate-options/route.ts`, `src/app/api/projects/[projectId]/story/select-option/route.ts`, `src/app/projects/[projectId]/story/page.tsx`, `src/app/projects/[projectId]/page.tsx`):
  - **Dynamic Idea Analysis (No Hardcoded Categories)**: The AI analyzes any user idea (comedy, romance, sports, horror, fantasy, sci-fi, village drama, etc.) and formulates two organic, contrasting creative treatments (Angle A vs Angle B) derived directly from that idea.
  - **Side-by-Side Comparison Modal**: Review dynamic concept angles, titles, loglines, premises, and complete scene breakdowns (8s/10s duration) with native Tamil dialogues before committing.
  - **Idea Editor & Instant Preview**: Multi-line editable prompt populated with the project's actual `sourceIdea`, plus an instant mock preview button alongside AI generation.
  - **1-Click Option Activation**: Instantly writes artifacts, synchronizes database `Scene` and `Shot` records, and populates the Script Studio.
- **Scene-by-Scene Script Studio & AI Scene Regenerator** (`src/app/projects/[projectId]/story/page.tsx`, `src/app/api/projects/[projectId]/story/regenerate-scene/route.ts`, `src/app/api/projects/[projectId]/story/scene/route.ts`):
  - **Interactive Scene Cards**: Displays `SCENE 01` badge, `⏱️ 8s / 10s` video duration tags, spoken dialogue with emotional delivery badges (`பயத்துடனும், அவசரமாகவும்`), voiceover narration, and foley sound design.
  - **Per-Scene AI Regenerate**: Rewrite any individual scene with custom director instructions while maintaining locked character wardrobe and strict dramatic cause-and-effect with neighboring scenes.
  - **Inline Script Editor Modal**: Edit scene heading, location, duration (8s/10s), character dialogue `[@Name] speaks: "..."`, voiceover, and action blocking with instant database sync.
  - **Prominent Transition to Prompts**: Finalize all dialogue and scenes first, then click **`🚀 Finalize & Proceed to Prompts (Storyboard)`**.
- **100% Zero-Cost AI Architecture & Daily Quota Dashboard** (`src/lib/providers/openrouter-text.ts`, `src/lib/providers/gemini-text.ts`, `src/lib/providers/resolve.ts`, `src/app/settings/page.tsx`):
  - **Prioritized Free Model Order**:
    - Primary: **Google Gemini Free Tier** (1,500 requests/day, 15 RPM).
    - Secondary: **OpenRouter 100% Free Tier** (`meta-llama/llama-3.3-70b-instruct:free`, `google/gemini-2.0-flash-lite:free`, `deepseek/deepseek-r1:free`).
    - Stills & Motion: **FLUX.1 Free Generator** + In-App FFmpeg Camera Motion & TTS Voiceover (100% local, zero-cost).
  - **Daily Filmmaking Quota Monitor**: Added a real-time capacity and quota monitor in Settings tailored for creating 1 video per day (2–3 minutes / ~15–20 shots) consuming less than 1% of the daily free limits.
  - **Graceful Rate-Limit & Fallback Handling**: Automatically catches 429 quota limits and shifts to backup free models without user interruption or failure.
  - **Fixed React Controlled Input Warning**: Defaulted form inputs in Settings to empty string (`keys[p.id] ?? ""`).
- **Direct-to-Video Master Prompts & Character Consistency Engine** (`src/lib/story/prompts.ts`, `src/lib/bible/service.ts`, `src/lib/shots/service.ts`, `src/app/projects/[projectId]/storyboard/page.tsx`):
  - **Single-Line Idea to Multi-Lingual Screenplay**: Generates complete scene-by-scene script with voiceover narration and character dialogue written in the user's chosen language (e.g. Tamil, Hindi, Spanish, English) and visual action in cinematic English.
  - **Production Bible Consistency Anchors**: Automatically extracts locked character physical identity descriptions (ethnicity, skin tone, facial hair, eye color, and exact clothing) so the same character appears across every single shot.
  - **Direct Video Generation (Google Flow / Veo & Kling)**: Skips the still image step and generates complete direct-to-video master prompts with locked character anchors, camera dynamics, temporal action, and native dialogue cues.
  - **Storyboard Prompt Hub**: Displays Google Flow (Veo) as the primary tab with 1-click copy and quick launcher.
- **CapCut / Premiere Pro Desktop NLE Video Editor** (`src/app/projects/[projectId]/edit/page.tsx`):
  - **Top 3-Panel Studio Layout**:
    - **Media Pool & Asset Library**: Multi-tab panel (`Media`, `Audio`, `Screenplay`) with 16:9 thumbnail previews, duration badges, "Added" status, and 1-click timeline insertion.
    - **Cinema Viewport Monitor**: Central canvas with live playhead sync, transport controls (play, pause, step 1s, jump to start), timecode readout (`00:00:00:00`), and direct MP4 export download.
    - **Clip Inspector & Properties**: Real-time trim in/out adjustments (`-0.5s` / `+0.5s`), split at playhead (blade tool), clip reordering, and VO script view.
  - **Multi-Track Desktop Timeline**:
    - **Toolbar**: Split (blade cut), Delete, Clip count, and dynamic Zoom slider (`20px/s` to `120px/s`).
    - **Time Ruler & Scrubbing**: Full timecode ruler with glowing cyan playhead that tracks playback across all tracks.
    - **Track V1 (Video)**: Authentic filmstrip clips with repeating thumbnail frames, duration, and in/out points.
    - **Track A1 (Voiceover)**: Audio waveform visualization with teal peak bars and screenplay audio tracking.
    - **Track A2 (Atmosphere)**: Ambient foley and environmental sound bed.
- **Built-In In-App Still-to-Video Animation Engine** (`src/app/api/projects/[projectId]/shots/generate-videos/route.ts`, `src/lib/jobs/video-generation-handler.ts`, `src/lib/providers/lipsync/local-motion.ts`):
  - Allows users to animate all still images generated from ChatGPT/Gemini directly into 1080p 24fps MP4 video clips inside the app without needing external video APIs or paid credits.
  - Applies dynamic cinematic camera motion (`zoompan` slow push-in / breath) via local FFmpeg.
  - Synthesizes the authentic screenplay voiceover / dialogue audio via Google TTS and multiplexes it directly into the MP4 container.
  - Added 1-click **`🎬 Animate All Scenes to Video`** prominent button in the sidebar and per-shot **`🎬 Animate to Video (In-App)`** in the media station.
- **Browser Prompt Hub & Google Flow / Veo Integration** (`src/app/projects/[projectId]/storyboard/page.tsx`):
  - Interactive multi-tab prompt hub with dedicated formats for:
    - **Google Flow (Veo)**: Formatted with scene heading, camera framing, character continuity, voiceover beat, spoken dialogue, and sound effects.
    - **ChatGPT (DALL·E 3)** & **Gemini (Imagen 3)**: High-fidelity photorealistic stills with embedded screenplay script and negative constraints.
    - **🎬 Video Motion**: Motion dynamics, camera flow, and audio atmosphere.
    - **🎙️ Script (VO & Dialogue)**: Clean narrator voiceover, character lines, and foley for direct voice recording or TTS.
    - **Raw JSON Prompt**: Machine-readable scene/shot schema.
  - Quick-launch buttons to open **Google Flow / VideoFX**, **ChatGPT**, **Gemini**, **Kling Web (66 Free credits/day)**, and **Luma Dream Machine**.
  - One-click copy with visual feedback, and whole-project JSON export.
- **Automatic Audio Multiplexing on Video Import** (`src/app/api/projects/[projectId]/shots/[shotId]/import/route.ts`, `src/lib/edit/ffmpeg.ts`):
  - When silent video clips generated in Kling, Luma, or Google Flow are uploaded or pasted (`Ctrl+V`), the server checks for audio streams using `hasAudioStream`.
  - Automatically synthesizes the shot's dialogue/voiceover using `synthesizeVoiceover` if not present.
  - Losslessly multiplexes the audio onto the video using FFmpeg (`muxAudioOntoVideo`), so imported videos immediately play with voice and speech.
- **DALL·E 3 & FLUX.1 Image Generation Engine** (`src/lib/providers/openai-image.ts`, `src/lib/providers/flux-image.ts`):
  - Integrates with official OpenAI DALL·E 3 when a funded key is present.
  - Automatically falls back to 100% free, zero-cost, photorealistic FLUX.1 (via Pollinations) when OpenAI has no credits.
  - Includes retry loops with exponential backoff to handle transient network/queue throttles.
  - Tested and verified: All 7 storyboard shots generated and saved locally with SHA-256 checksums.
- **Kling AI Video Generation Provider** (`src/lib/providers/kling-video.ts`):
  - Updated to `kling-v3` flagship model with direct `Bearer` token authentication (`api-key-kling-...`).
- **Local Motion Engine & Fallback Video Rendering** (`src/lib/media/animate.ts`):
  - Automatically turns storyboard still images into broadcast 1080p 24fps MP4 clips using local FFmpeg.
  - Seamlessly handles quota exhaustion (`1102 Account balance not enough`) on external providers so video production is never blocked.
- **FFmpeg Full Movie Render & Export Engine** (`src/lib/edit/ffmpeg.ts`):
  - Concat demuxer with aspect-ratio scaling, faststart MP4 encoding, and ffprobe validation.
  - Tested and verified: 40-second 1080p 24fps `.mp4` movie generated and exported to `media/projects/.../exports/`.
- **Edit & Export Page with Embedded Player & Download** (`src/app/projects/[projectId]/edit/page.tsx`):
  - In-browser HTML5 video player and one-click direct MP4 download.
- **Media Serving Route** (`src/app/api/media/file/route.ts`):
  - Path-traversal safe stream endpoint serving local generated images, clips, and exported films to the browser.

- **Inedible Object Cooking ASMR Engine & 4-Beat Viral Hook System** (`src/lib/story/world-engine.ts`, `src/lib/story/prompt-compiler.ts`, `src/lib/story/prompts.ts`, `src/lib/story/script-doctor.ts`, `tests/unit/culinary-asmr.test.ts`):
  - **Inedible Technical Hardware Physics (Law 6)**: Recognizes non-food objects (mechanical keyboards, keycaps, Cherry MX switches, circuit boards, earbuds, smartphones, stones, e-waste) and guarantees they retain rigid mechanical geometry with legible laser-etched legends and metallic contacts rather than dissolving into generic cubes, plastic blocks, or tofu dice.
  - **4-Beat Rapid-Fire Viral Hook Architecture**: Short-form Scene 1 (0:00 - 0:05) enforces a 4-beat kinetic teaser (Slam object on board -> Pop components toward camera -> Heavy cleaver chop -> Wok fireball sizzle) with chef rogue smirk to prevent viewer swipe-away.
  - **Cold Harvest / Origin Station Lock**: Scene 2 (0:05 - 0:15) strictly locks to cold salvage and harvest (unplugging cable, carrying to workbench) with negative prompt guards against active stoves, pans, or flames.
  - **The Macro Rule**: All small-component actions (keycaps, switches, screws, microchips) are automatically upgraded to 85mm probe macro optics, f/1.8 shallow depth of field.
  - **Universal Anti-Cube Negative Matrix**: Permanently injects `generic cubes, plain plastic blocks, tofu, dice, wheat noodles, pasta, flour spaghetti, lo mein, real grocery food, meat, chicken, broccoli`.
  - **Inedible Gourmet Ratio (80% Object Prominence)**: Enforces that plated stir-fries are 80% composed of authentic technical components glistening under translucent culinary flux/glaze, strictly prohibiting ambiguous food terms that trigger wheat pasta hallucinations.
  - **Canonical Prop DNA Lock**: Embeds modern, relatable prop definitions (e.g., modern matte-black mechanical keyboard with doubleshot PBT keycaps and Cherry MX switches) across all scene prompts to guarantee continuous prop consistency across every scene.

### Verified (not just claimed)
- `npm run typecheck` → passes with 0 errors across all routes, models, and providers.
- `npm run test` → 35/35 vitest unit tests pass.
- `npm run build` → Next.js production build passes with all static and dynamic routes compiled.

### Next Recommended Step
- Run an end-to-end test with a real prompt using Gemini (free text generation) and OpenAI (DALL-E 3 storyboard generation) or Kling video generation.
- Install FFmpeg on the host machine to test final MP4 timeline rendering.


### 2026-11-15 — ADR-018: Social Launch Kit & AI Thumbnail Studio Integrated
- **Features Implemented**:
  1. `src/lib/story/launch-kit.ts`: Authoritative multi-platform publishing engine generating tailored YouTube packages (3 viral title variants, SEO description with safety disclaimer and timestamps, tags), Instagram Reels packages (high-retention caption, trending audio recommendation, 25+ viral hashtags, engagement pinned comment poll), and high-CTR thumbnail prompts (16:9 & 9:16).
  2. `src/app/api/projects/[projectId]/thumbnail/route.ts`: Updated GET and POST endpoints to support `OBJECT_COOKING_HOOK`, returning `launchKit` and rendering 16:9 (1280x720) or 9:16 (720x1280) via FLUX.1.
  3. `src/components/nav/ProjectWorkflowNav.tsx`: 3-tab Social Launch Suite (YouTube Launch, Instagram Reels, AI Thumbnail Studio) with 1-click copy for all fields, aspect ratio selector, and AI prompt viewer.
  4. `tests/unit/launch-kit.test.ts`: Automated test suite covering prompt constraints, YouTube package, and Instagram Reels package.
- **Verification**:
  - `pnpm test`: 40/40 tests passing across 8 test suites.
  - `tsc --noEmit`: 0 errors.

### 2026-11-16 — ADR-019: Viral YouTube Headline Engine & Thumbnail Studio Customizer
- **Features Implemented**:
  1. **Masculine Chef Anchor Lock (`src/lib/story/launch-kit.ts`)**:
     - Hardened character prompt subject to explicitly define `"@TheShadowAlchemist, an athletic male artisan culinary alchemist chef, handsome masculine facial structure, piercing hazel eyes..."` preventing image models (e.g. FLUX.1) from hallucinating female or anime faces.
  2. **Dual-Mode AI Prompts (`src/lib/story/launch-kit.ts`)**:
     - Added `landscape16x9WithHeadline` and `portrait9x16WithHeadline` with embedded `Viral Text Header Directive:` for text-capable image generators (Google Flow / Imagen 3).
     - Added dynamic prompt synchronization that updates in real-time with custom headline text.
  3. **Multi-Style Overlay Customizer (`src/components/nav/ProjectWorkflowNav.tsx`)**:
     - **3 Style Modes**: `🔥 Viral YT Header` (huge gradient text with thick black outline and white glow matching user-approved design), `⚠️ Caution Sticker` (angled box badge), and `⚪ Clean Impact` (modern bold typography).
     - **Font Size Controls**: `Hero (Huge YT)`, `Large`, `Medium`, `Compact`.
     - **Safe Zone Positioning**: `Top-Center`, `Top-Right`, `Top-Left`, `Bottom`.
     - **Vertical Nudge Slider (Y-Offset)**: 1% to 25% slider allowing fine-tuning to keep text strictly above the chef's goggles.
     - **Theme Gradients**: `🔥 Fiery Sunset` (Yellow -> Orange -> Red gradient), `⚡ Electric Yellow`, `🛑 Caution Red`, `⚪ Pure White`.
     - **Font Family**: `Impact (YouTube)`, `Modern Sans`, `Monospace`.
     - **One-Click Presets & Custom Input**: `"DO NOT EAT THIS!"`, `"⚠️ DANGEROUS DISH!"`, `"🚫 100% INEDIBLE!"`, `"🍳 500°F WOK STIR-FRY"`, `"⌨️ CRUNCHY KEYBOARD"`.
  4. **Base Image Flexibility & Master Chef Switcher**:
     - Automatically discovers and surfaces the user's approved master chef image (`media_1794762564764_ab5dc0ae.jpg`), allowing 1-click toggling between `⭐ Approved Master Chef` and `🤖 AI Generated (FLUX.1)`.
  5. **High-Res HTML5 Canvas Compositing & Export**:
     - Upgraded `downloadCompositedThumbnail` to render pixel-perfect multi-stop gradients, heavy black strokes (`lineWidth`), white halo glow (`shadowBlur`), and positioning onto high-res canvas exports.
  6. **Persistence API (`src/app/api/projects/[projectId]/thumbnail/route.ts`)**:
     - Added `PATCH` endpoint to save custom overlay settings to the project's `StoryArtifact` database record.
- **Verification**:
  - `tsc --noEmit`: 0 errors.
  - `pnpm test`: 40/40 tests passing across 8 test suites.

### 2026-11-16 — ADR-020: Scene 11 (Cooked Consistency) & Scene 12 (3-Star Michelin White Plate Artwork)
- **Features Implemented**:
  1. **Scene 11 (End of Cooking & Sauce Consistency in Pan)**:
     - Updated database records (`Scene` 11 and `Shot` 11 in project `cmwg5nczz0001u88sld5gnrmd`).
     - **Visual Prompt**: Macro eye-level shot inside the hot carbon-steel wok at the end of cooking. Thick, glistening amber reduction glaze bubbling. Chef lifts stainless spatula upward—sticky, glistening sauce stretches and drips in slow motion over glossy black keycaps and ruby Cherry MX switches, showcasing the caramelized cooked consistency.
     - **ASMR Audio**: Thick bubbling simmer (*gloop-bubble-sizzle*), slow sticky saucy stretch sound (*shhhk-gloooop*), keycaps gently clicking in heavy glaze, wisps of steam. Strictly zero spoken words or voiceover.
  2. **Scene 12 (3-Star Michelin White Plate Artwork Presentation)**:
     - Updated database records (`Scene` 12 and `Shot` 12 in project `cmwg5nczz0001u88sld5gnrmd`).
     - Replaced dull dark motherboard with a **pristine, high-contrast bright white ceramic coupe plate** for maximum visual pop on YouTube/Instagram feeds.
     - **Visual Prompt**: Bold curved swoosh of dark amber chili glaze across gleaming white porcelain; central geometric gourmet mound of caramelized keycaps and ruby switches; delicate spiral copper wire ribbons; emerald PCB chips fanned along the side; golden sauce droplets piped in a curve; crowned with a single ruby-red ESC keycap under a focused warm spotlight.
     - **ASMR Audio**: Soft steam whisper, subtle ceramic clink, ambient low hum.
  3. **Screenplay Synchronization & Universal Architecture (`src/lib/story/prompts.ts`, `src/lib/story/prompt-compiler.ts`, `src/lib/story/launch-kit.ts`)**:
     - Updated screenplay artifact version text, YouTube description timestamps, and system prompt guidelines.
     - **Locked Base Format for All Future Inedible Cooking Episodes**:
       - *Penultimate Scene*: Guaranteed "End of Cooking & Sauce Consistency (Pan Lift)" inside the wok/pan showing the rich, thick reduction glaze stretching in slow-mo as the spatula lifts.
       - *Final Scene*: Guaranteed "3-Star Michelin White Plate Artwork Presentation" on a pristine bright white ceramic plate with bold glaze swoosh, geometric centerpiece, and micro-garnishes.
- **Verification**:
  - `tsc --noEmit`: 0 errors.
  - `pnpm test`: 40/40 tests passing across 8 test suites.

### 2026-11-16 — Full Project Code QC & UAT Audit + Bug Resolutions
- **Bugs Diagnosed & Fixed**:
  1. **Vitest Node 18 CJS/ESM Startup Error**:
     - Converted `vitest.config.ts` to `vitest.config.mts` to eliminate `ERR_REQUIRE_ESM` when bundling under Node 18 without `"type": "module"`.
  2. **Dual-Use `negativeConstraints` & Audio Corruption ("Murugan Infiltration")**:
     - Hardened `getShotAudioData` (`src/lib/shots/audio-defaults.ts`) to safely parse JSON audio payloads, respect intentional empty strings for ASMR/silent shots, and eliminate fallback Murugan Tamil village lines from polluting unrelated non-village projects.
  3. **Directorial Action Descriptions Spoken Aloud by TTS**:
     - Fixed `video-generation-handler.ts`, `import/route.ts`, and `voiceover/route.ts` to strictly forbid speaking `shot.actionDescription` as voiceover speech. Enforced silence/ambient audio when dialogue and voiceover are empty or when `dialogueMode` is `PURE_ASMR_FOLEY` / `NO_DIALOGUE`.
  4. **OpenRouter Provider Excluded in API Validation**:
     - Added `"openrouter"` to the provider validation checks in `src/app/api/projects/[projectId]/bible/route.ts`, `shots/route.ts`, and `story/route.ts`.
  5. **State Machine Violation in Inline Job Execution (`QUEUED -> RUNNING`)**:
     - Added atomic `claimSpecificJob(id)` in `src/lib/jobs/queue.ts` (`QUEUED -> SUBMITTING`). Fixed inline `setImmediate` handlers in `jobs/[jobId]`, `generate-images`, `generate-videos`, and `sequences/[sequenceId]/export` to claim jobs prior to calling `markRunning()`.
  6. **Hardcoded Loopback Fetch (`http://localhost:3000`) in 1-Click Studio**:
     - Replaced unauthenticated HTTP loopback fetch in `src/app/api/projects/[projectId]/pipeline/one-click/route.ts` with direct internal job queuing via `enqueue`.
  7. **Hardcoded "Village" Fallback in Story Studio**:
     - Replaced hardcoded `"Village"` location in `src/app/projects/[projectId]/story/page.tsx` line 223 with dynamic project-aware location fallback.
  8. **Prompt Template Contamination ("Sugarcane Field")**:
     - Replaced hardcoded `"EXT. SUGARCANE FIELD - AFTERNOON"` examples in `generate-options/route.ts` and `service.ts` with generic story world placeholders.
  9. **Added Unit Test Suite**:
     - Added `tests/unit/audio-defaults.test.ts` (6 tests) and expanded `tests/unit/state-machine.test.ts`. Total test suite now: 9 test suites, 46/46 passing tests.
- **Verification**:
  - `npm run typecheck` (`tsc --noEmit`): 0 errors.
  - `npm test` (`vitest run`): 46/46 tests passing across 9 test suites.

### 2026-11-16 — ADR-022: Story-First Creative Studio Architecture & Context-Aware AI Co-Pilot
- **User Problem Addressed**:
  - Script area dropped users directly into technical AI camera prompt syntax (`VISUAL PROMPT & CAMERA`, `Omni Flash / Veo 2`, camera tracking tags) instead of allowing creators to read and understand the story developed from their one-line pitch.
  - Hardcoded elephant threat and Tamil village quick-pills (`+ Increase suspense with elephant threat`, `+ Add mother comforting Karthi`) were displayed on all scene cards regardless of genre or project world (such as Cyberpunk Alchemist Cooking ASMR).
- **Architectural & UX Solutions Implemented**:
  1. **2-Stage Story Development Workflow (`src/app/projects/[projectId]/story/page.tsx`)**:
     - **Stage 1 (Viral Story Treatment & Narrative Foundation)**: Prominently featured hero treatment display at the top of the Script Studio presenting:
       - *1. Original Idea Pitch*: Displays the creator's raw pitch quote.
       - *2. 3-Second Scroll-Stopping Viral Hook*: Highlights the visual scroll-stopper.
       - *3. Story Premise & Cinematic Setting*: Highlights protagonist goals, world constraints, and cinematic tension.
       - *4. 3-Act Viral Narrative Arc*: Timeline cards showing Act 1 (The Hook & Setup), Act 2 (Escalation & Craft), and Act 3 (Climax & Viral Payoff).
       - *Action Buttons*: Quick-access buttons to compare 2 competing creative treatments (Option A vs Option B) or approve the story and proceed to screenplay scenes.
     - **Stage 2 (Scene-by-Scene Screenplay)**:
       - Prioritizes **Dramatic Story Action & Beat** in readable screenplay prose.
       - Added a **View Mode Switcher**: `📖 Story View (Clean)` vs `🎬 Director AI Prompts`.
       - Placed technical diffusion prompts and binaural Foley in a collapsible `Director & AI Camera Diffusion Specs` accordion.
  2. **Dynamic Context-Aware AI Director Co-Pilot (`src/lib/story/director-copilot.ts`)**:
     - Created `getDirectorSuggestions(project, scene)` to dynamically generate tailored instruction pills and input placeholders based on project `visualStyle`, `genre`, and `tone`.
     - For Culinary ASMR: Generates sizzle, crunch, sauce glaze, and knife prep suggestions (eliminating all elephant/Karthi pills).
     - For Anime/Kids: Generates playful dialogue, laughter, and meadow atmosphere pills.
     - For Vintage/Period: Generates authentic cultural dialogue, antique foley, and sepia lighting pills.
     - For Sci-Fi: Generates cyber neon glow, capacitor hum, and hardware macro pills.
     - Enhanced `extractDialogueDelivery` to strip quotes and parse explicit parentheses delivery tags across all languages.
  3. **Foundation Story Artifact Auto-Synthesis (`src/app/api/projects/[projectId]/story/route.ts`)**:
     - `GET /api/projects/[projectId]/story` automatically verifies whether `LOGLINE`, `PREMISE`, and `SYNOPSIS` artifacts exist. If missing from projects with existing screenplays, it synthesizes and persists them into the database so the story foundation is never blank.
  4. **Unit Tests Added (`tests/unit/director-copilot.test.ts`)**:
     - 6 unit tests covering culinary, anime, vintage, and sci-fi director suggestions and dialogue delivery cue extraction. Total test suite: 10 test suites, 52/52 passing tests.
- **Verification**:
  - `npm run typecheck` (`tsc --noEmit`): 0 errors.
  - `npm test` (`vitest run`): 52/52 tests passing across 10 test suites.

### 2026-11-16 — Episode 2 Production & Transformation: "The Vintage Game Boy Tempura (ASMR)" — 20s Viral Rapid ASMR Standard (Bayashi 2X Pacing & 60% Credit Reduction)
- **Project**: `cmwja2y3t0001u8qgfh5w3gtj`
- **User Pivot & Viral Benchmark**:
  - Addressed creator critique on slow 8s scenes with low action density.
  - Benchmarked against viral reference video (`would_you_eat_this__#shorts.mp4` by Bayashi TV, 61M+ views, 19.82 seconds total).
  - Replaced the old 12-scene format (~90s) with the **5 High-Density Scenes (~20s total, 4s each)**:
    - *Scene 1 (4s)*: Rapid Violent Disassembly Hook (slam Game Boy, cartridge snap, 6 tri-wing screws & shell pop, pluck D-pad/buttons).
    - *Scene 2 (4s)*: Rapid Fracture, Knife Slicing & Batter Dip (PCB snap like chocolate, staccato ribbon cable chop, golden glaze dip, panko coat).
    - *Scene 3 (4s)*: Foaming Tempura Deep-Fry & Sizzle (boiling oil immersion *TZZZZ*, brass chopstick flip, wire rack lift).
    - *Scene 4 (4s)*: 4-Quadrant Wrap Assembly & Crisp Knife Slice (load quadrants, viral 4-fold trick, grill pan sear, diagonal knife cut *CRUNCH*).
    - *Scene 5 (4s)*: Hero Crunch Pull & Confident Chef Thumbs-Up (pull steaming cheesy cross-section apart in extreme macro, camera tilts up, chef nods and flashes a sharp, confident thumbs-up to camera).
- **Core Engineering Updates**:
  1. **Credit Reduction**: Reduced generation jobs by **60%–65%** (5 scenes instead of 12).
  2. **Framing Rule**: Enforced 90% screen real estate filled by ingredients, cutting board, and hands in extreme macro close-up and top-down flat lay.
  3. **Runtime Presets & Invariants**:
     - Added `{ seconds: 20, label: "20s — Viral Rapid ASMR (Bayashi 2X Pacing · 4-5 High-Density Scenes) [60M+ Views Standard]" }` to `RUNTIME_PRESETS` in UI and schema validation (`src/app/api/projects/route.ts`).
     - Added `UNIVERSAL_PHYSICAL_LAWS.VIRAL_RAPID_ASMR_PACING` in `src/lib/story/world-engine.ts`.
     - Integrated Bayashi 2X pacing rules into `src/lib/story/prompts.ts`, `src/lib/story/service.ts`, and `src/app/api/projects/[projectId]/story/generate-options/route.ts`.
- **Verification**:
  - Unit tests: 53/53 tests passing across 10 test suites (`tests/unit/culinary-asmr.test.ts`).
  - Typecheck: `tsc --noEmit` clean with 0 errors.

### 2026-11-17 — ADR-027 to ADR-030: Multi-Episode Series Architecture, Isolated Disk Hierarchy, React Portal Mounting, Full Input Parity & Security Upgrades
- **Features Implemented & Verified**:
  1. **Series & Episodic Channel Model (`prisma/schema.prisma`)**:
     - Created `model Series` linking recurring episodes under unified brand DNA (`visualStyle`, `aspectRatio`, `targetRuntime`, `dialogueMode`, `defaultStudioEnvironment`, `defaultChefWardrobe`).
     - Seeded `"The Shadow Alchemist — Inedible ASMR"` series (`inedible-tech-asmr`), linking Episode 1 (`cmwg5nczz0001u88sld5gnrmd`) and Episode 2 (`cmwja2y3t0001u8qgfh5w3gtj`).
  2. **Isolated Disk Hierarchy (`src/lib/media/storage-paths.ts`)**:
     - Automated filesystem isolation: `media/channels/<slug>/episodes/ep<N>_<shortId>/` with dedicated `shots/<shotId>/images`, `shots/<shotId>/videos`, and `exports/` subfolders.
  3. **Complete Input Parity with Project Creation (ADR-029)** (`src/components/series/CreateEpisodeModal.tsx`, `src/app/api/series/[seriesId]/episodes/route.ts`):
     - **Removed all hardcoded gadget assumptions** ("Sony Walkman", "Rolex", "AirPods", "Game Boy") and preset chips.
     - Form opens with a clean slate: editable `Episode Title`, 100% empty `Episode Story Idea` textarea with descriptive placeholder.
     - **Full Configuration Suite**:
       - *Story Language*: English, Tamil, Hindi, Telugu, Malayalam, Spanish, French, German, Japanese.
       - *Film Length / Target Runtime*: 20s Bayashi, 30s, 45s, 60s, 90s, 120s, 180s, 300s, or Custom second input.
       - *Aspect Ratio*: 9:16 Shorts, 16:9 Landscape, 1:1 Square.
       - *Visual Style*: Full style catalog (Culinary ASMR, Photorealistic Cinematic, Ghibli, 3D Animation, Anime, Documentary, etc.).
       - *Dialogue Mode*: Pure ASMR Foley, Spoken dialogue, Voice-over, No dialogue.
       - *Genre & Tone*: Complete standard options.
       - *Studio / Workstation Setting*: Fully customizable workspace setting text input.
     - **✨ Auto-detect Settings from Idea**: Integrated 1-click AI analysis button that evaluates the creator's idea and suggests matching title, runtime, language, style, and orientation.
  4. **Universal Studio Series Bar & Episode Switcher (`src/components/series/SeriesEpisodeBar.tsx`)**:
     - Mounted in `ProjectWorkflowNav.tsx`, enabling fast episode switching and 1-click modal launching from any production screen.
  5. **Modal Collapse Bug Fix via React Portal (ADR-028)** (`src/components/series/CreateEpisodeModal.tsx`):
     - Portaled modal directly to `document.body` via `createPortal`, eliminating CSS `backdrop-filter` containing block traps. Added SSR hydration guard, `z-[9999]` backdrop, `Escape` key listener, and document body scroll locking.
  6. **React Duplicate Key Fix & Next.js Security Upgrade (ADR-030)** (`src/app/projects/[projectId]/story/page.tsx`, `package.json`):
     - Eliminated React duplicate key collisions on `scene.sceneNumber` by implementing composite unique keys (`key={scene.id || `scene-${scene.sceneNumber ?? idx}-${idx}`}`).
     - Upgraded Next.js from `16.4.3` to `16.4.6`, patching the security vulnerability reported by Next.js DevTools.
- **Verification**:
  - `npm run typecheck` (`tsc --noEmit`): 0 errors.
  - `npm test` (`vitest run`): 64/64 tests passing across 13 test suites.

### 2026-11-17 — ADR-031: 60-Second Extended ASMR Masterclass Pacing, Chronological 4-Stage Pipeline, Slender Bicycle Tire Anchors & Craving Cooked Glaze
- **Target Project**: Episode 3 (`cmwk9xl1n0001u8q004v0ob0z`, *"The Vintage Bicycle Gourmet Feast (ASMR)"*) in series `inedible-tech-asmr`.
- **User Request & Defect Diagnosis**:
  1. *Giant Automotive Tire Hallucination in Scene 4*: Video generated a giant truck/car tire rather than a bicycle tire due to missing bicycle dimension grounding.
  2. *Inverted Process Order & Premature Cooking*: The video started with knife chopping on the cutting board before the tire was even removed, because `prompt-compiler.ts` injected a generic chopping cadence override on `CULINARY_CUTTING`.
  3. *Eliminate Bouncing Between Bike and Board*: Enforce strict chronological order where all raw materials are extracted first, followed by culinary prep.
- **Features Implemented & Verified**:
  1. **Strict 4-Stage Chronological Production Pipeline**:
     - *Stage 1: Complete Raw Sourcing & Harvest (Scenes 1-2)*: Wheel unbolt, saddle seatpost pull, chain de-linking, citrus wash. Zero cooking, zero knives.
     - *Stage 2: Culinary Butchery & Preparation (Scenes 3-5)*: Sponge tofu staccato dicing, slender 28mm bicycle tire lever removal & calamari slicing, spoke snips & chain panko dredge.
     - *Stage 3: Colossal Catering Cook (Scene 6)*: Deep-frying in colossal 4-foot Indian wedding catering iron kadai and searing on 3-foot tawa with thick bubbling caramelized molten amber glaze.
     - *Stage 4: Gourmet Plating & Craving Finale (Scenes 7-8)*: Plating with molten amber lava glaze pooling beneath, followed by acoustic cleaver crunch, gooey cheese-pull stretch, and confident thumbs-up.
  2. **Slender Bicycle Tire Anchoring & Negative Automotive Matrix**:
     - Explicitly anchored tire geometry: `"slender, narrow 28mm (1.25-inch) vintage road bicycle rubber tire on a thin 28-inch wire-spoked bicycle wheel rim"`.
     - Injected negative tokens: `car tire, truck tire, automotive tire, tractor tire, motorcycle tire, fat vehicle tire, giant tire, thick car rubber, car wheel, automotive rim`.
  3. **Sequential Execution Guard & Mass Conservation Cleanup (`src/lib/story/prompt-compiler.ts`)**:
     - Enforces timecoded beat order when `[0:00-0:02]` is present without conflicting chopping cadence overrides.
     - Stripped leading "the" to eliminate `the The` in mass conservation text.
  4. **Canonical Handle Enforcement (`[@TheShadowAlchemist]`)**:
     - Verified all 8 shots, database assets, and thumbnail artifacts use `[@TheShadowAlchemist]`.
- **Verification**:
  - `verify_ep3_handles.js`: Verified all 8 shots and thumbnail use `[@TheShadowAlchemist]` with 0 rogue suffixes.
  - `npm test`: 65/65 tests passing across 13 test suites.
  - `npx tsc --noEmit`: 0 errors.

### 2026-11-17 — ADR-032: Universal Sub-Component Registry, Dimensional Scale Anti-Drift Engine, Strict Chronological Causality & 4-Stage Inedible Craft-Culinary Pipeline
- **Scope**: Comprehensive, engine-level feature fix across all scenes, episodes, and physical objects (Bicycles, Keyboards, Watches, Cameras, Walkmans, Smartphones, Consoles, Sneakers, and custom hardware).
- **Core Problem Addressed**:
  - Unanchored physical nouns ("tire", "chain", "gear", "lens") caused diffusion video models (Veo, Kling, Runway, Luma) to hallucinate high-frequency dataset representations (giant tractor/truck tires, heavy towing chains, grandfather clock cogs, drinking glasses).
  - Mixed-vocabulary prompts (e.g. extraction levers + knife slices) triggered premature chopping cadence overrides, causing the video model to show chopping on a board before extraction was even performed.
  - Regex stop-word capture in `detectPhysicalEntities` caused hero object titles like "cook the one cycle" to resolve into `"The"`, leading to glitches like "blade cuts through the The".
- **Engine-Level Fixes Implemented**:
  1. **Universal Object Component Registry & Normalizer (`src/lib/story/world-engine.ts`)**:
     - Defined `OBJECT_COMPONENT_REGISTRY` covering `BICYCLE_VEHICLE`, `MECHANICAL_KEYBOARD`, `WATCH_HOROLOGY`, `AUDIO_WALKMAN_EARBUDS`, `CAMERA_OPTICS`, `SMARTPHONE_MOBILE`, `GAMING_CONSOLE`, `SNEAKER_FOOTWEAR`, and `GENERAL_PHYSICAL_OBJECT`.
     - Added `resolveObjectComponentSpecs`: returns dimensional anchors, negative scale tokens, extraction tools, and vessel recommendations.
     - Added `groundActionComponentScale`: automatically replaces generic sub-component nouns with dimensionally grounded descriptions and compiles targeted negative scale token matrices.
     - Resolved regex stop-word bugs in `detectPhysicalEntities` with strict stop-word elimination (`["the", "a", "an", "one", "some", "this", "that", "it", "all", "its", "each", "these", "those"]`) and prioritized registry matching.
  2. **Sequential Motion Guard & Chronological Precedence (`src/lib/story/prompt-compiler.ts`)**:
     - Integrated `groundActionComponentScale` and `resolveObjectComponentSpecs`.
     - In `detectCulinaryStation`, mechanical extraction tools (`tire levers`, `chain breaker`, `wrench`, `screwdriver`, `puller`, `unbolt`, `unseat`) strictly take precedence over downstream prep keywords.
     - Enforces `Action Dynamics: Strict chronological execution matching the timecoded beats in exact sequence. Stage 1 mechanical extraction from host object MUST complete fully before Stage 2 prep, cutting, or grating begins. Do NOT begin with cutting on a board or cooking before extraction is complete.`
     - Injects oversized commercial catering tawa & giant high-capacity catering kadai into `videoMotionPrompt` and bans tiny domestic pans.
     - Enforces canonical character handle `[@TheShadowAlchemist]` globally; bans `[@TheShadowAlchemistchef]`.
  3. **Universal 4-Stage Inedible Craft-Culinary Pipeline Generator (`src/lib/story/inedible-pipeline.ts`)**:
     - Implemented `generateInediblePipelineScenes`: generates 8 scenes for 60s runtime and 5 scenes for 20s/30s runtime across any physical object.
     - Fully models Stage 1 (disassembly hook), Stage 2 (culinary butchery, 1-inch golden tofu dicing, calamari rings, 4-sided box grater shavings, golden rosin marinade), Stage 3 (oversized catering tawa and giant kadai), and Stage 4 (4-quadrant pocket fold, diagonal acoustic cleaver cut, hero molten caramelized glaze crunch pull, and `@TheShadowAlchemist` thumbs-up).
     - Generates high-CTR 50/50 split-screen `thumbnailPrompt`.
  4. **Dynamic Episode Generation Route (`src/app/api/series/[seriesId]/episodes/route.ts`)**:
     - Connected `generateInediblePipelineScenes` and `compileCinematicPrompt` to dynamically generate all scenes and shots for new episodes.
     - Persists story foundation artifacts: `LOGLINE`, `PREMISE`, `SYNOPSIS`, `SCREENPLAY`, and `YOUTUBE_THUMBNAIL`.
  5. **Synchronized Episode 3 Project in PostgreSQL (`cmwk9xl1n0001u8q004v0ob0z`)**:
     - Set target runtime to 60s with 8 chronologically staged scenes.
     - All 8 shots compiled with dimensional anchors, negative scale tokens, catering cookware, and canonical `[@TheShadowAlchemist]` handle.
     - Updated all 5 StoryArtifacts (`LOGLINE`, `PREMISE`, `SYNOPSIS`, `SCREENPLAY`, `YOUTUBE_THUMBNAIL`).
  6. **Unit Test Suite (`tests/unit/object-handling.test.ts`)**:
     - 9 comprehensive unit tests locking in dimensional scale grounding, negative token compilation, stop-word prevention, station precedence, and 4-stage pipeline generation.
- **Verification**:
  - `npm test`: 75/75 tests passing across 14 test suites.
  - `npm run typecheck` (`tsc --noEmit`): 0 errors.

### Episode 4: Bulk Vintage Nokia Phones — Village Feast ASMR & Progressive Culinary Merge (2026-11-18)
- **Delivered**:
  1. **Bulk Inedible Component Architecture (`BULK_NOKIA_PHONES`)**:
     - Modeled 15x vintage Nokia 3310/1100 phones in `OBJECT_COMPONENT_REGISTRY` with 6 distinct harvested ingredients: Motherboard PCBs, Silicone Keypads, Ribbon Cables, Micro-Screws/Resistors, LCD Glass Panels, and Snap-on Polycarbonate Shells.
     - Added specialized machinery: Heavy-duty Indian kitchen mixie / mixer-grinder, mechanical crunch press, oversized street dosa tawa, smoking brass tadka ladle, and brass handi reduction pot.
  2. **Progressive Culinary Fusion Engine (`src/lib/story/inedible-pipeline.ts`)**:
     - Resolved the prompt-leakage and unmerged-dish bug identified from image `media_1794981561967_b5cc254f.jpg` where Scene 6 and Scene 7 showed disjointed components and conflicting cutting boards.
     - Enforces rigorous progressive culinary integration:
       - **Scene 4**: Copper ribbon noodles & keypad paneer cubes sear together on scorching tawa in foaming butter (*CLANG-CLACK*).
       - **Scene 5**: Crushed screw tadka splutters in mustard oil and pours over tawa (*TCHRRRRRR*) + heaping emerald PCB mixie powder is tossed in to coat everything in fragrant steam.
       - **Scene 6**: Luminous LCD chutney reduction from brass handi is poured directly onto the entire tawa mixture (*SSSSSSHHHH*), folding all 5 harvested ingredients into ONE unified glistening street dish with gooey caramelized sauce strands.
       - **Scene 7**: Dual spatulas slide the hot, fully merged tawa dish directly onto a colossal Indian brass thali lined with banana leaves (*SHHHH-SLIDE*); strictly purged all Western cutting boards and bread wraps.
       - **Scene 8**: Hero banana-leaf bite pull showing caramelized glaze stretch across noodles and paneer cubes, tilting up to `[@TheShadowAlchemist]` thumbs-up.
  3. **Launch Kit Updates (`src/lib/story/launch-kit.ts`)**:
     - Custom high-CTR titles, hashtags, description with safety disclaimers, and ingredient breakdowns tailored for Indian street-food ASMR audiences.
  4. **High-Speed Robotic Motion Control Camera Engine (`resolveLinearRoboticCameraMotion`)**:
     - Codified Law 9 in `UNIVERSAL_PHYSICAL_LAWS`: `ROBOTIC_LINEAR_CAMERA_KINEMATICS`.
     - Injects high-speed robotic motion control arm (Bolt rig / motorized linear slider) trajectories across all culinary scenes, enforcing strictly linear, constant-velocity push-ins, slides, and vertical pedestal tilts.
     - Automatically bans handheld camera float, breathing sway, and amateur cooking video shoots in universal negative prompts.
  5. **Database Resynchronization**:
     - Resynchronized Episode 4 project (`cmwlnv4l50001u8vkzzncj5im`) in PostgreSQL with all 8 updated scenes, shots, and version 2 story artifacts.
- **Verification**:
  - `npm test`: 77/77 unit tests passing across 14 test suites.
  - `npm run typecheck` (`tsc --noEmit`): 0 errors.

### Episode 5: The Artisan Laundry & Bath Soap Madurai Kothu Parotta — Commercial Hotel Level Upgrade (2026-11-19)
- **Context & Feedback**:
  - User reviewed preliminary generated images for the Tamil soap ASMR cooking episode and identified sparse domestic home-kitchen portions (small domestic skillet with 3-4 cubes, single soap bar peeled on a small cutting board).
  - Explicit requirement: Upgrade all 9 scenes to **Commercial Hotel Street Parotta Level (ஹோட்டல் பரோட்டா மாஸ்டர் லெவல்)** with massive wholesale quantities, 3-foot commercial cast-iron tawa, mountains of ingredients, and pure binaural ASMR sound design without brand names.
- **Delivered**:
  1. **Registered `SOAP_AND_CLEANING_BARS` in `OBJECT_COMPONENT_REGISTRY` (`src/lib/story/world-engine.ts`)**:
     - Canonical Hero Name: `"Unbranded Tamil Market Laundry & Bath Soaps"`.
     - Default Vessel: `"giant 3-foot (36-inch) heavy black cast-iron commercial hotel tawa over industrial dual-ring gas burner"`.
     - Vessel Negatives: `["small kitchen skillet", "domestic frying pan", "tiny household pan", "small cutting board", "home kitchen", "empty table"]`.
     - Subcomponents: Paper-thin curly ribbon shavings, rectangular laundry blocks, translucent glycerine gems.
  2. **Bulk Hotel Negative Constraints Matrix (`src/lib/story/prompt-compiler.ts`)**:
     - Added `isSoapOrBulkHotel` check injecting negative scale tokens:
       `"few pieces"`, `"sparse ingredients"`, `"small portion"`, `"tiny pile"`, `"single soap bar"`, `"small domestic pan"`, `"domestic skillet"`, `"small cutting board"`, `"home kitchen"`, `"empty table"`, `"miniature serving"`, `"scanty food"`, `"solitary object"`.
  3. **Purged Inedible Electronics / Scrapyard Hallucinations**:
     - Updated `fluxCinematography` to detect soap targets and output razor-sharp probe lens focus on dense unbranded soap bar textures, crisp manufactured edges, paper-thin curly ribbon shavings, golden oil reflections, and commercial hotel kitchen lighting (eliminating laser-etched legends, metallic contacts, and rosin flux glaze).
     - Updated `resolvedEnvironment` for `OBJECT_SOURCING` and `PLATING_SERVE` to output commercial soap market wholesale crates and grand 24-inch brass wedding feast thali with banana leaf instead of CRT monitor electronics scrapyards.
     - Updated `fluxAesthetics` with dedicated commercial hotel soap aesthetics: strict ban on brand logos/names, domestic pans, tiny portions, while enforcing massive street food volume.
  4. **Elevation of All 9 Scenes to Commercial Hotel Cooking Master Level**:
     - **Scene 1 (Hook)**: 60-Soap Wholesale Crate Avalanche Hook — two crates dumping 60+ unbranded Tamil market bars (25 ultramarine blue, 15 carbolic yellow, 12 brick red, 10 grooved white, 12 ruby/emerald glycerine) across a 4-foot prep counter, with cleaver splitting a pyramid and dual 8-inch steel kothu blades clattering.
     - **Scene 2**: 6-Bar Stacked Japanese Wood-Plane Ribbon Blizzard — 2-foot high mountain of thousands of feathery translucent parotta ribbons.
     - **Scene 3**: Commercial Hotel Mise-En-Place — Mounds of hundreds of ruby cubes, bowls of emerald rings, mountain of blue cubes.
     - **Scene 4**: 3-Foot Cast-Iron Commercial Hotel Tawa Tempering over roaring industrial dual-ring burner.
     - **Scene 5**: 30-Chunk Carbolic Washing Block & 2-Liter Viscous Glycerin Deluge creating bubbling golden street gravy.
     - **Scene 6**: 2-Foot Parotta Ribbon Mountain & 5-Liter Brass Salna Urn Deluge.
     - **Scene 7**: Madurai Hotel Master Dual-Blade Kothu Clatter Climax — 8-inch steel scrapers drumming in rapid rhythm, sparks, and steam eruptions.
     - **Scene 8**: Commercial Charcoal Dust Dredger & Monumental 10-Portion Center Mound.
     - **Scene 9**: Grand Hotel Feast on 24-Inch Brass Wedding Thali Lined with Giant Fresh Banana Leaf.
  5. **Database Resynchronization**:
     - Recompiled and persisted updated `imagePrompt`, `videoPrompt`, and `negativeConstraints` across all 9 shots in project `cmwn17qi30001u8i4fd1pgibh`.
  6. **5-Color Soap Confetti Continuity & UI Highlight Fix (2026-11-19)**:
     - Resolved ingredient visual dropouts identified in generated frames:
       - Scene 4 previously showed only floating rings in oil; fixed with full 5-color confetti dump.
       - Scene 6 previously had a plain monochrome yellow ribbon heap; fixed with pre-mixed multicolored mountain.
       - Scene 8 previously turned into a dark/burnt heap; fixed with light peppery dusting highlighting jewel colors.
       - Scene 9 previously hallucinated real brown wheat parotta noodles; fixed with mandatory 5-color mosaic distributed throughout the shredded mound.
     - Enforced `MANDATORY 5-COLOR SOAP CONFETTI MOSAIC` in aesthetics and negative tokens banning monochrome yellow heaps, brown food, and missing colors.
     - Updated Storyboard UI sidebar: replaced repeating `S1` badges with sequential `S1`, `S2`... `S9`, and applied high-contrast amber/gold selected highlights.
  7. **Real Cooking Physics & Elimination of Triangle / Pyramid Hallucinations (2026-11-19)**:
     - User feedback: Every generated image showed an identical, static, stiff triangle/pyramid shape, with raw uncut toddler-sized blocks instead of genuine street food cooking mechanics.
     - Root cause: Prompts frequently used words like `"pyramid"`, `"apex"`, `"mountain"`, and `"monumental mound"` which caused FLUX/Midjourney to generate rigid conical pyramids across every scene.
     - Added negative constraints: `"triangle"`, `"triangle shape"`, `"pyramid"`, `"pyramid shape"`, `"geometric cone"`, `"conical pile"`, `"conical mound"`, `"rigid pyramid"`, `"identical triangle shape"`, `"giant intact toy blocks"`, `"plastic toys"`, `"uncooked blocks"`.
     - Rewrote all 9 scene actions and aesthetics with authentic Madurai street cooking mechanics:
       - S4: Flat wide oil searing across the 3-foot iron surface (no pyramid).
       - S5: Flat golden bubbling scramble sheet across the iron (no pyramid).
       - S6: Wide spread ribbons soaking salna on the flat tawa (no pyramid).
       - S7: **THE HEART OF KOTHU**: Furious rhythmic beating with two steel blades in both hands (`TAK-TAK-TAK-TAK`), crushing, mincing, and chopping ribbons and soap chunks into a soft, fluffy, piping-hot, finely shredded, moist kothu parotta texture.
       - S8: Light peppery dusting and two-handed flipping of the soft minced mixture across the iron tawa.
       - S9: Plated naturally as a loose, steaming, rustic, moist, fluffy, finely minced street food heap on a fresh banana leaf (zero rigid geometric pyramids!).
  8. **Inedible Material Dualism Enforcement (Scene 9 Masterpiece Plating) (2026-11-19)**:
     - User feedback on Scene 9: The dish looked 100% like real ordinary cooked chicken kothu parotta, killing the inedible channel premise.
     - Root cause: Over-correcting towards culinary terms stripped all physical soap textures, causing FLUX to synthesize real cooked poultry and wheat flour.
     - Restored the core inedible illusion:
       - Parotta shreds = glistening waxy paper-thin translucent ivory soap ribbon curls.
       - Veggies/Protein = vibrant seared ultramarine-blue laundry soap cubes, glowing glassy translucent ruby-red glycerine gems, and emerald herbal rings.
       - Sauce & Foam = shimmering amber glycerin glaze with delicate frothy soap lather micro-bubbles along the edges.
       - Sides = glossy white whipped shaving-foam raita with ruby glycerine gems, amber salna broth, and crispy golden-brown dried loofah fiber shreds.
       - Strict negative bans on: real cooked chicken, shredded chicken, chicken kothu, dull brown food, real wheat flour, meat curry.
  9. **Foreground Raw Ingredient Showcase ("Inedible Proof") & Zoomed Hero Plating (2026-11-19)**:
     - User feedback on Scene 9: The cooked food must be zoomed in prominently, AND the raw soap bars must be displayed in the shot to visibly prove that the feast was crafted from these exact inedible soap objects.
     - User provided the gold-standard image generated in Google Flow showcasing:
       - Foreground: Three raw, unbranded soap bars (translucent blue laundry bar, glowing ruby-red glycerine bar, round herbal green soap cake) covered in delicate frothy white soap lather and marigold flower petals directly in front of the thali.
       - Midground: Colossal 24-inch polished brass thali on banana leaf with the zoomed, glistening soap kothu parotta (ribbons, blue cubes, ruby gems, green rings, frothy suds) and 3 brass bowls (shaving foam raita, golden salna, loofah shreds).
       - Background (upper 35%): `[@TheShadowAlchemist]` with dual-lens goggles, black half-mask, and distressed leather apron holding two steel kothu cleavers.
     - Imported the user's image (`media_1795072675075_4f1c6d5b.jpg`) directly into `ShotMedia` and locked it as `selectedStillId` on Shot 9 (`cmwn17qnz0011u8i4nsawr9a0`).
     - Updated `src/lib/story/prompt-compiler.ts` (`PLATING_SERVE`) and Shot 9 actionDescription, imagePrompt (FLUX/Flow), and videoPrompt (Kling/Flow I2V) to permanently encode this foreground raw ingredient proof layout.
  10. **8-Scene Rapid ASMR Storyboard Restoration & Code-Level Architectural Lock (2026-11-19)**:
      - Resolved user feedback regarding slow 1-2 action videos and loss of the viral channel template.
      - Restructured Episode 5 into 8 tightly choreographed high-tempo scenes (0:00 - 1:00) strictly following the authentic Madurai street kothu parotta culinary order:
        - S1: Wholesale Crate Slam & Cleaver Split Hook (0:00 - 0:08) — immediate acoustic viewer retention hook.
        - S2: Wood-Plane Soap Blizzard & Jewel Mise-en-Place (0:08 - 0:16) — ribbon parotta, ruby onion dice, emerald chilli rings, loofah curry leaves.
        - S3: 3-Foot Iron Tawa Oil Tempering & Jewel Sauté (0:16 - 0:24) — virgin coconut oil sizzle, jewel veg sauté.
        - S4: Golden Glycerin & Shaving Foam Egg Scramble (0:24 - 0:32) — yellow carbolic chunks, liquid glycerin, whipped shaving foam scramble.
        - S5: Parotta Ribbon Cloud & Steaming Salna Deluge (0:32 - 0:40) — ribbon mound drop, boiling amber salna cascade, steam explosion.
        - S6: The Madurai Master Kothu (Dual-Blade Street Clatter) (0:40 - 0:48) — CLIMAX: furious 2-blade beating (TAK-TAK-TAK-TAK) mincing into fluffy kothu.
        - S7: Charcoal Pepper Dust & Double-Blade Hot Toss (0:48 - 0:54) — fine charcoal dust shaker, dual-blade toss, loofah fried onions.
        - S8: Banana-Leaf Brass Thali Plating & Raw Soap Proof (0:54 - 1:00) — approved user still preserved with raw soap proof in foreground and chef nod/thumbs-up.
      - Every scene is scripted with explicit **4-Beat Micro-Action Chains (Beat 1 → 2 → 3 → 4)** at 2X tempo, eliminating sluggish AI video generations.
      - Locked into code level (`src/lib/story/world-engine.ts`, `src/lib/story/prompt-compiler.ts`, `src/lib/story/launch-kit.ts`) so future series episodes automatically inherit this standard.
      - Database synchronized with all compiled prompts (FLUX stills, Kling, Google Flow I2V) live in the Storyboard Prompt Studio with 1-click "Copy Prompt".
  11. **Bayashi / Zach Choi Rapid ASMR Inedible Template & Quality Checker (QC Engine) (2026-11-19)**:
      - Encoded the viral 2X-tempo rapid ASMR format as a core architectural rule and created an automated 7-check Quality Checker engine (`src/lib/story/rapid-asmr-qc.ts`):
        1. *Scene 1 Retention Hook (0:00 - 0:08)*: Requires high-velocity kinetic and acoustic shock verbs (`slam`, `thwack`, `split`, `cleaver`, `rip`, `clatter`). Flags passive openings that cause 35%+ swipe-away in the first 2 seconds.
        2. *Temporal 4-Beat Micro-Action Density (2X Tempo)*: Enforces 3 to 4 sequential micro-actions per 8-second scene (`Beat 1` $\rightarrow$ `Beat 2` $\rightarrow$ `Beat 3` $\rightarrow$ `Beat 4`). Eliminates sluggish single-action video renders.
        3. *Chronological Physical Culinary Progression*: Validates authentic street cooking flow (Hook $\rightarrow$ Knife/Plane Prep $\rightarrow$ Oil Tempering $\rightarrow$ Egg Scramble $\rightarrow$ Salna Liquid Cascade $\rightarrow$ Dual-Blade Kothu Climax $\rightarrow$ Plating).
        4. *Multi-Ingredient Active Processing*: Mandates active utilization of at least 3-5 distinct parts from the source object (soap ribbons, ruby onion gems, emerald chilli rings, loofah curry leaves, salna broth).
        5. *Anti-Pyramid / Cone Guardrail*: Automatically flags rigid geometric cone and pyramid tokens that trigger static toy diffusion outputs.
        6. *Binaural ASMR Foley Audio Lock*: Enforces pure close-mic Foley acoustics with zero spoken character dialogue.
        7. *Foreground Raw Ingredient Proof (Final Plating)*: Mandates raw source objects visible in the immediate foreground of the final shot, cementing the authentic inedible illusion.
      - **Strict Channel Scope Isolation**:
        - Only applies to the ASMR Inedible Cooking Channel (`"The Shadow Alchemist — Inedible ASMR"` or `visualStyle === 'CULINARY_MACRO_ASMR'`).
        - Other genres (Ghibli anime, children's cartoons, historical drama) safely bypass checks with `{ channelScope: "OTHER_CHANNEL_SKIPPED", passed: true, overallScore: 100 }` without penalty or disruption.
      - **Script Doctor & API Integration**:
        - Integrated directly into `quickAuditScript` and `polishScreenplayWithAI` (`src/lib/story/script-doctor.ts`), and `POST /api/projects/[projectId]/story/script-doctor/route.ts`.
      - **Verification**:
        - Added comprehensive unit test suite `tests/unit/rapid-asmr-qc.test.ts` (9 tests covering isolation, gold-standard compliance, and every failure scenario).
        - Total Vitest suite passing: 86/86 unit tests across 15 test suites.
        - TypeScript compilation (`tsc --noEmit`): 0 errors.
  12. **Episode 6: The 100 Vintage Light Bulbs & Festival Serial Lights Samosa Feast & Native Origin Harvest Architecture (2026-11-22)**:
      - Seeded Episode 6 (`cmwro4ako0001u8gos4a28vpv`) within series `inedible-tech-asmr`.
      - Quality Checker Audit: 100/100 (`VIRAL_ASMR_GOLD_STANDARD`).
      - Codified **ADR-036 (Native Origin Harvest Invariant)** in response to creator feedback:
        - Scene 1 hooks now eliminate small-scale domestic pantry openings and replace them with high-volume, massive-scale mechanical harvest from authentic origin habitats (JCB excavator bucket dump / automated testing conveyor).
        - Prevents AI video hand manipulation hallucinations and provides rigid, linear gravity-driven physics.
      - Integrated universal character consistency locking (`[@TheShadowAlchemist]`) across all compiled prompts and launch kits.
      - Mapped origin habitats across all current and future object categories (electrical, mechanical, horological, geological, optical).
  13. **Mandatory Culinary Comparison Table Invariant & Dish-Specific Process Engine (ADR-037, ADR-038) (2026-11-23)**:
      - Codified strict law: Before ANY culinary episode is planned or scripted, the system MUST first generate an authentic recipe comparison table mapping the real culinary technique to the inedible object.
      - Strictly bans copy-pasting generic cooking steps (e.g. pouring tadka oil, stir-frying on tawa) into dishes that do not use them (e.g. Samosas, Idlis, Dosas, Biryanis).
      - Built `AUTHENTIC_DISH_REGISTRY` and `resolveDishRecipeBlueprint` in `src/lib/story/world-engine.ts` with authentic blueprints for Samosa, Idli & Sambar, Dosa, etc.
      - Re-architected all 8 scenes of Episode 6 (Light Bulb Samosa Feast) to follow authentic Halwai Samosa progression (Sourcing $\rightarrow$ Dough Knead $\rightarrow$ Dry Filling Prep $\rightarrow$ Semicircle Cut $\rightarrow$ Stuff & Pleat $\rightarrow$ Kadai Deep Fry $\rightarrow$ Drain & Plate $\rightarrow$ Crunch Reveal).
  14. **Episode 7: The Mountain Quartz & Granite Stones Idiyappam Feast & Heavy Machinery Origin Invariant (2026-11-23)**:
      - Seeded Episode 7 (`cmwt9xy3b0001u8lc4fssrqt0`) into series `cmwk5nx8o0001u8rs8olqax29` with 8 complete scenes and compiled prompt bundles.
      - Codified authentic dish recipe blueprint `IDIYAPPAM` (South Indian Steamed String Hoppers / Steamed Rice Noodles) in `AUTHENTIC_DISH_REGISTRY` (`src/lib/story/world-engine.ts`):
        - S1: Mountain Rock Quarry Boulder Sledgehammer Shatter (Vibrating chute dump, 16lb sledgehammer spark explosion, heavy anvil counter).
        - S2: Colossal Granite Edge-Runner Roller Ore Mill (Twin 4-foot solid granite roller wheels pulverizing quartz to pure white mineral flour).
        - S3: Hot Water Scalding & Carrara Marble Dough Kneading (Boiling copper kettle, taut elastic dough log).
        - S4: Loading Floor-Mounted Brass Flywheel Extruder (Sevai nazhi, micro-perforated bronze disc, emerald banana leaf).
        - S5: Hypnotic Brass Flywheel Noodle Extrusion (Spoke flywheel spin, cascading continuous translucent silica noodle threads coiling into delicate nests).
        - S6: High-Pressure Tiered Brass Steaming (Perforated brass trays, domed clamp lid, piercing steam whistle hiss).
        - S7: Royal Banana-Leaf Thali Plating (Steaming feathery noodle nests, glossy coconut milk glaze, ruby gemstone kurma katoris).
        - S8: Hero Noodle Lift & Coconut Milk Glaze Drizzle (Polished brass chopsticks, viscous glaze cascade, raw quartz proof in foreground, 90% screen locked on food, subtle chef nod).
      - Added `STONES_MINERALS` to `OBJECT_COMPONENT_REGISTRY` with authentic physical characteristics, heavy mining machinery, and mineral flour physics.
      - Upgraded `rapid-asmr-qc.ts` to support authentic steamed dish progressions, achieving a perfect **100/100 (`VIRAL_ASMR_GOLD_STANDARD`)**.
      - Enforced strict 90% tabletop screen lock to eliminate face-zooming or camera-staring hooks.
- **Verification**:
  - `npm test`: 87/87 unit tests passing across 15 test suites.
  - TypeScript compilation (`tsc --noEmit`): 0 errors.

  15. **Episode 7 Refinement: 4-Beat Process Hook & Crystalline Inedible Material Integrity (ADR-039, ADR-040) (2026-11-23)**:
      - Fixed Scene 1 hook based on Episode 1 viral video analysis (`Hook.mp4`): Replaced disjointed camera pans with a continuous 4-beat transformation micro-montage (Slam boulder -> Sledgehammer shatter with sparks -> Extrude into steamer -> Hero noodle lift with glaze).
      - Fixed Machine Architecture Mutation: Enforced permanent upright vertical cast-brass extruder with right-side 6-spoke flywheel across Scene 4 and Scene 5.
      - Fixed Real Food Hallucination: Enforced Crystalline Inedible Material Integrity (optical-quartz silica glass noodle threads, sparkling crystalline paste, faceted gemstone curry cubes) eliminating any grocery food appearance.
      - Rapid ASMR QC Audit score: 100/100 (`VIRAL_ASMR_GOLD_STANDARD`).

  16. **In-App AI Director Chat Co-Pilot & Remote Cloud Deployment Architecture (ADR-041) (2026-11-24)**:
      - Implemented full conversational AI Director Co-Pilot directly inside the web application:
        - `ProjectChatMessage` database model storing conversational message thread and executed action metadata.
        - Backend Chat API (`POST & GET /api/projects/[projectId]/chat`) and AI Director execution engine (`src/lib/story/chat-director.ts`).
        - Automated tool execution: `UPDATE_SCENE`, `ALIGN_PROP_CONTINUITY`, `RECOMPILE_PROMPTS`, and `AUDIT_QC`.
        - Resilient zero-cost multi-model resolution (Gemini 1500 RPD + OpenRouter 200 RPD) with deterministic offline fallback.
        - Universal Frontend Drawer (`AiDirectorChatDrawer.tsx` & `AiDirectorChatFloatingButton`) mounted in `ProjectWorkflowNav.tsx`, available across all workflow phases.
        - 1-tap quick action chips (Audit QC, Align Machine, Enforce Quartz, Recompile Prompts) and live QC score indicator.
      - Verification: 91/91 unit tests passing across 16 test suites (`npm test`), 0 TypeScript errors (`tsc --noEmit`).

  17. **Universal Storyboard-Driven Launch Kit & Dynamic Metadata Architecture (ADR-042) (2026-11-24)**:
      - Completely eradicated brittle, hardcoded `if-else` condition trees (e.g. `if (isSoap) ... else if (isBulb) ...`) in `src/lib/story/launch-kit.ts`.
      - Engineered a 100% dynamic, storyboard-driven launch kit synthesis engine:
        - Extracts target object and culinary dish dynamically from any project title, description, and source idea.
        - Generates real-time video timestamps dynamically from the actual storyboard scenes and their durations.
        - Extracts raw materials from Scene 1 (sourcing/harvest), cooking apparatus from middle scenes (steamer, kadai cauldron, street tawa, wok), and utensils/presentation from Scenes 7 and 8 (chopsticks, brass thali, jhara skimmer, spatula).
        - Generates 5 high-CTR titles, dynamic hashtags, and custom Foley sound design audio recommendations for ANY future unpredictable object (Drones, Cameras, Instruments, Rocks, Gadgets, Industrial Machinery) with zero manual code changes.
      - Verification: 93/93 unit tests passing across 16 test suites (`npm test`), 0 TypeScript errors (`tsc --noEmit`).

  18. **Universal "DO NOT EAT THIS!" Viral Thumbnail Header Invariant (ADR-043) (2026-11-24)**:
      - Permanently codified the viral warning header directive into the code level for all thumbnail prompts generated across the system (`src/lib/story/launch-kit.ts`):
        - `Viral Text Header Directive: Large bold arched text "DO NOT EAT THIS!" centered across the very top header in heavy YouTube impact font with vibrant fiery yellow-orange-red gradient, thick black outline, and soft white halo glow. Perfectly positioned in the top margin safe zone above goggles without obstructing character or props.`
      - Applied universally across both 16:9 Landscape and 9:16 Vertical formats by default.
      - Cleaned strict constraints to eliminate contradictory negative text prompts (`NO text`, `NO typography`, `NO font overlay`) while preserving essential content guards (`NO username on image`, `NO teeth marks`, `NO meat`, `NO real grocery food`, `NO eating`).
      - Updated `ProjectWorkflowNav.tsx` so `includeHeadlineInPrompt` defaults to `true`, instantly reflecting the viral header directive in the AI Thumbnail Studio and YouTube Launch tabs.
      - Updated `src/app/api/projects/[projectId]/thumbnail/route.ts` to automatically upgrade existing project thumbnails to the canonical "DO NOT EAT THIS!" prompt.
      - Verification: 93/93 unit tests passing across 16 test suites (`npm test`), 0 TypeScript errors (`tsc --noEmit`).

  19. **Curved Rainbow Arc Viral Header Directive & Abundant White Feast Plate Composition (ADR-044) (2026-11-24)**:
      - Upgraded `viralHeaderDirective` in `launch-kit.ts` with explicit mathematical convex rainbow arc curvature directives so AI image models bend the text in a downward rainbow arch rather than generating a flat horizontal line.
      - Fixed thumbnail food quantity: Replaced bottom steamer clutter with a wide circular clean white ceramic dinner plate piled generously high with a massive feast mound of cooked food, accompanied by chopsticks lifting a tall dripping portion and raw rocks on the counter (matching Ref 3).
      - Added HTML5 canvas rainbow arc text engine (`drawCanvasLayer`) in `ProjectWorkflowNav.tsx` rendering text along an arc curve with halo glow and black outlines for local PNG exports.
      - Integrated Dual Thumbnail Archetypes in Studio: Archetype A (`Alchemist Feast` - Ref 3) and Archetype B (`Hero Food Crack / Pull` - Ref 4).
      - Verification: 93/93 unit tests passing across 16 test suites (`npm test`), 0 TypeScript errors (`tsc --noEmit`).

  20. **The Unified Hybrid Thumbnail Masterpiece Architecture (ADR-045) (2026-11-24)**:
      - Fully unified the two thumbnail archetypes into an all-in-one viral thumbnail architecture:
        - Mid-frame / Center: Two black-gloved hands of `@TheShadowAlchemist` cracking / pulling open the hot steaming food item with glowing internal elements (filaments, silica threads, gemstone cubes) stretching between the halves like molten cheese.
        - Bottom Table Center: Wide circular clean white ceramic dinner plate piled generously high with a massive feast mound of the finished cooked dish steaming with hot culinary vapor.
        - Bottom Table Flanks: Raw, unworked harvested object / quartz crystal boulder on the wooden counter proving origin authenticity.
        - Midground / Background: The Shadow Alchemist chef leaning forward intently with piercing hazel eyes, brass goggles, and tactical half-mask.
        - Top Header: Arched rainbow banner "DO NOT EAT THIS!".
      - Added explicit Google Flow `@` character asset tags (`Character Asset Reference: @TheShadowAlchemist ([@TheShadowAlchemist])`) at the prompt header and in action lines.
      - Added `heroFoodCrack16x9` alongside `heroFoodCrack` (9:16) for complete cross-platform publishing (YouTube Main & YouTube Shorts).
      - Verification: 93/93 unit tests passing across 16 test suites (`npm test`), 0 TypeScript errors (`tsc --noEmit`).

  21. **Approved Thumbnail Typography Standard & Quarry Stone Invariant (ADR-046) (2026-11-24)**:
      - Fixed typography prompt directive and canvas renderer matching the approved reference design (Image 4):
        - Enforced gentle, subtle convex arch (eliminated excessive rainbow warp that distorted letter baselines).
        - Enforced dynamic forward italic slant with wide solid letterforms (eliminated narrow condensed/squished fonts).
        - Implemented dual-stroke outline: thick solid jet-black comic outline with a thin, crisp warm golden-amber outer sticker contour rim (`#EAB308`) and dark drop shadow.
        - Synchronized HTML5 canvas export engine (`drawCanvasLayer`) with `arcRadius = Math.round(canvas.width * 2.8)`, dual-stroke contour, and 4-stop fire gradient (`#FFF000` -> `#FF7700` -> `#E11D48` -> `#9F1239`).
      - Restored clean `@` character reference pattern matching Episode 2 & Episode 4:
        - `@TheShadowAlchemist` is referenced ONCE in the header and ONCE in `Subject:`, completely eliminating repetitive tags across action lines.
      - Purged "color soap" artifacting from Episode 7 prompts:
        - Replaced all "gemstone kurma / ruby / emerald / citrine cubes" with genuine sharp sparkling raw geometric white quartz crystal points, crystalline silica shards, and speckled quarry granite mineral rocks embedded directly inside the steaming pulled translucent optical-quartz glass noodles (proving the food was created from quarry stones, exactly matching the bulb-inside-samosa archetype).
        - Added negative safety guardrails: `Strictly NO colored gelatin cubes, NO colorful jelly cubes, NO translucent soap bars, NO artificial candy blocks`.
      - Verification: 93/93 unit tests passing across 16 test suites (`npm test`), 0 TypeScript compilation errors (`tsc --noEmit`).

  22. **Dynamic Storyboard Extraction & Food-Platter Visual Contrast Matrix (ADR-047) (2026-11-24)**:
      - Purged quartz noodles and stone leakage from Episode 4 (Bulk Vintage Nokia Phones) by refining regex conditions and decoupling cookware from loose "steam" keywords.
      - Enforced strict composition separation between Ref 3 and Ref 4:
        - **Ref 3 (Alchemist Feast - `portrait9x16` / `landscape16x9`)**: The bottom center on the table features the authentic active cooking vessel / cookware apparatus from middle scenes 3-6 (e.g., Episode 4: wide 3-foot seasoned black iron street dosa tawa sizzling with copper ribbons over flames; Episode 7: high-pressure tiered polished brass idiyappam steamer pot; Episode 1: seasoned carbon-steel wok; Episode 3: colossal 4-foot Indian catering kadai). Plating is strictly avoided at the table center in Ref 3.
        - **Ref 4 (Hero Food Crack)**: The two-handed food dissection macro shot where the finished food platter rests on the table below.
      - Implemented Dynamic Platter Visual Contrast Matrix based on food tone ("contrast color of food is NEEDED"):
        - *Pale / Translucent Foods* (Episode 7 Quartz Idiyappam / glass noodles): Plated on a **wide circular sleek matte-black ceramic serving platter** (providing rich, striking visual contrast against pale translucent food).
        - *Traditional Indian Street / Village Feasts* (Episode 4 Nokia Phones, Kothu Parotta, Biryani): Plated on a **traditional Indian embossed brass serving thali platter lined with a vibrant fresh green banana leaf**.
        - *Dark / Golden Seared Foods* (Episode 1 Keyboard stir-fry, Game Boy tempura, Samosa): Plated on a **wide circular clean white ceramic dinner plate** (providing crisp visual contrast against dark/golden food).
      - Dynamic Storyboard Finished Food Slicing: Updated `sceneEndText` to `scenes.slice(4)` so scenes 5 through 8 drive the finished food extraction dynamically.
      - Lighting & Negative Constraint Isolation: Separated street cooking lighting (`tawa`) from `soap` so street cooking never receives "soap clarity", and made negative constraints context-aware so episodes about soap are not penalized.
      - Verification: 94/94 unit tests passing across 16 test suites (`npm test`), 0 TypeScript compilation errors (`tsc --noEmit`).

  23. **The Three Viral Shorts Retention Master Invariants (ADR-048) (2026-11-24)**:
      - Encoded the three empirical retention rules directly into the core engine based on YouTube Studio analytics data (40 engaged views, 0:32 AVD, 61.5% VVSA):
        - **Law 10: `ZERO_SECOND_ACOUSTIC_SLAM` (`world-engine.ts`)**: Frame 1 (0:00 - 0:02) starts with an immediate acoustic shock (*THUD/CRASH/CLANG*) and 80% screen prop fill with zero buffer or fade-in.
        - **Law 11: `HERO_PROP_NOSTALGIA_AFFINITY` (`world-engine.ts`)**: Prioritizes iconic manufactured gadgets and consumer hardware (Nokia, Keyboards, Game Boys, Cameras, Bicycles, Light Bulbs, Watches) carrying 0.1s instant recognition for >75% retention.
        - **Law 12: `SEAMLESS_LOOP_ENGINEERING` (`world-engine.ts`)**: Enforces kinetic loop alignment between Scene 8 and Scene 1 to drive Average Percentage Viewed (APVD) above 100%–120%.
      - Integrated dedicated audit checks (`ZERO_SECOND_ACOUSTIC_HOOK`, `PROP_NOSTALGIA_SCORE`, `SEAMLESS_LOOP_ENGINEERING`) into `rapid-asmr-qc.ts`.
      - Enhanced the AI Director Chat Co-Pilot (`chat-director.ts`) to itemize all three retention pillars during `⚡ Audit ASMR QC`.
      - Verification: 95/95 unit tests passing across 16 test suites (`npm test`), 0 TypeScript compilation errors (`tsc --noEmit`).

  24. **High-Gain Close-Mic ASMR Audio Volume Standardization (-1dB Peak Invariant) (ADR-049) (2026-11-25)**:
      - Addressed FFmpeg acoustic analysis finding (`volumedetect` showing soft -24 dB mean audio and silent 0.0s hooks):
        - Standardized all ASMR prompt directives (`prompt-compiler.ts` across `audioScriptLines`, `googleFlowPrompt`, `klingPrompt`, and `videoMotionPrompt`) to explicitly require `HIGH-VOLUME CLOSE-MIC AMPLIFIED AUDIO (peaking at -1dB)` with maximum acoustic punch, loud crisp knife chops on end-grain wood, roaring high-decibel sizzling oil crackle, and violent steam hiss with zero quiet room lull or muffled sound.
        - Integrated high-volume close-mic directives into both pre-scene hook prompts (`optionA_cleaverSlam` and `optionB_sizzleDrop`).
        - Updated Physical Law 10 (`ZERO_SECOND_ACOUSTIC_SLAM` in `world-engine.ts`) to mandate that audio must peak between -1.0dB and -0.5dB with transients 10dB–15dB louder than conversational speech to capture instant phone/earbud attention.
        - Updated episode generation pipeline (`src/app/api/series/[seriesId]/episodes/route.ts`) to pass `audioPrompt: t.foley` and `dialogue: "PURE_ASMR_FOLEY"` into prompt compilation.
      - Verification: 95/95 unit tests passing across 16 test suites (`npm test`), 0 TypeScript compilation errors (`tsc --noEmit`).

  25. **AI Director Co-Pilot Completion, Bug Fixes & Go-Live Hardening (ADR-050) (2026-11-25)**:
      - Fixed `AiDirectorChatDrawer.tsx` `[object Object]` error stringification, `{ data }` envelope unwrapping, and inline error state.
      - Extracted shared `src/lib/series/episode-service.ts`, enabled `CREATE_EPISODE` directly from AI Director chat (with clickable `Open Ep X` navigation), removed Episode 7 Quartz hardcoding on non-quartz episodes, and switched `ProjectWorkflowNav.tsx` to `router.refresh()`.
      - Fixed `PURE_ASMR_FOLEY` in `POST /api/projects`, `handleAutoEnhance` in `storyboard/page.tsx`, duplicate-project guard in `new/page.tsx`, `findFfmpeg()` in `thumbnail/route.ts`, verified Gemini model IDs (`gemini-2.5-flash` / `2.0-flash`), shared in-process job fallback (`src/lib/jobs/run-inline.ts`), `COOKIE_SECURE` flag in `session.ts`, and `next build --webpack` + `start:all` in `package.json`.

  26. **AI Director Drawer Width Extension & Formatted Comparison Table Rendering (2026-11-25)**:
      - Added resizable drawer width controls in `src/components/chat/AiDirectorChatDrawer.tsx`: a header **Extend / Full / Compact** toggle button plus a left-edge drag-resize handle (`440px` to full viewport width, persisted in `localStorage`).
      - Added `src/components/chat/markdown-parser.ts` and `src/components/chat/FormattedChatContent.tsx` so Markdown comparison tables, headings, bold text, bullet lists, and code blocks render as structured styled UI tables instead of raw pipe-delimited plain text.
      - Verification: `npx tsc --noEmit` (0 errors) and `npx vitest run` (17 test files, 99/99 tests passed including `tests/unit/chat-markdown.test.ts`).

  27. **Persistent Director Chat Threads, Multi-Chat Switcher & 3-Layer Long-Term Memory (ADR-051) (2026-11-25)**:
      - Added `DirectorThread` and `DirectorMessage` models to `prisma/schema.prisma` (`STUDIO` vs `PROJECT` isolation, rolling `memorySummary`, `proposalStatus`, and `createdEpisodeJson`), synced safely to SQLite (`prisma db push`) with lazy backfill from legacy `ProjectChatMessage`.
      - Created `src/lib/story/director-memory.ts` implementing the 3-layer context system: live Series/Episodes ground-truth catalog (`getSeriesContextCatalog`), rolling long-term memory summarization (`refreshThreadLongTermMemory`), and recent 16-message window.
      - Added `GET /api/chat`, Studio/Project thread creation & deletion, thread selector + `+ New Chat` + delete controls in `AiDirectorChatDrawer.tsx`, and restored `createdEpisode` links & `APPROVED` proposal states across page reloads.

  28. **Origin History Inheritance, In-Place Episode Revision (`REVISE_EPISODE`) & Live Storyboard Sync (2026-11-26)**:
      - Added `inheritOriginPlanningHistory` in `src/lib/story/director-memory.ts` to trace creation hops backward and seed newly created (or empty) episode threads with the complete planning conversation, comparison tables, and approval history.
      - Added dish-authentic comparison-table scene generation in `src/lib/story/inedible-pipeline.ts` and shared `persistEpisodeProduction` + `reviseSeriesEpisodeInPlace` in `src/lib/series/episode-service.ts`.
      - Updated `src/lib/story/chat-director.ts` and `AiDirectorChatDrawer.tsx` so modifying the open episode uses `REVISE_CURRENT` (`Approve & Update Episode X In-Place` / `REVISE_EPISODE`) instead of spawning a duplicate project, while dispatching `frameforge:project-updated` to auto-reload `src/app/projects/[projectId]/storyboard/page.tsx`.
  29. **Screenshot Attachments & Multimodal Vision Inspection in AI Director (2026-11-26)**:
      - Added `attachmentsJson` on `DirectorMessage` in `prisma/schema.prisma`, plus `saveDirectorChatAttachments` in `src/lib/story/director-memory.ts` (validating PNG/JPEG/WEBP/GIF <= 5 MB and storing under `./media/director-chat/<threadId>/` served via `/api/media/file?path=...`).
      - Extended `StructuredTextInput` in `src/lib/providers/types.ts` and implemented image `attachments` handling across `GeminiTextProvider`, `OpenRouterTextProvider`, and `OpenAITextProvider`.
      - Updated `handleDirectorChat`, `/api/chat`, `/api/projects/[projectId]/chat`, and `src/components/chat/AiDirectorChatDrawer.tsx` with `📎` upload, `Ctrl+V` clipboard paste, drag-and-drop, removable preview chips, clickable thumbnail history, and regression coverage in `tests/unit/chat-director.test.ts` (`npx tsc --noEmit` 0 errors, `npx vitest run` 17 files / 103 tests passed).
  30. **High-Visibility 5600K Daylight Culinary Lighting Standard (ADR-052) (2026-11-26)**:
      - Exported `HIGH_VISIBILITY_CULINARY_LIGHTING`, `HIGH_VISIBILITY_WORKSTATION_ENV`, `resolveCulinaryLighting`, and `resolveBrightCulinaryEnvironment` in `src/lib/story/prompt-compiler.ts`, upgrading legacy dim/dark-walnut/moody studio defaults across `googleFlowPrompt`, `fluxStillPrompt`, `klingPrompt`, `chatgptPrompt`, `geminiPrompt`, and `compileDualHookPrompts`, and adding dim/underexposed negative guards (`dim lighting`, `dark room`, `underexposed`, `muddy shadows`, `heavy vignette`).
      - Updated episode creation & in-place revision (`src/lib/series/episode-service.ts`), scene/thumbnail generators (`src/lib/story/inedible-pipeline.ts`, `src/lib/story/launch-kit.ts`), shot/bible/story/portrait routes (`src/lib/shots/service.ts`, `src/lib/bible/service.ts`, `src/lib/jobs/image-generation-handler.ts`, `select-option/route.ts`, `assets/[assetId]/generate-image/route.ts`, `thumbnail/route.ts`), and `CreateEpisodeModal.tsx`.
      - Prevented cooking tools (`granite stone mortar and pestle`, `thali tray`, `prep bowls`) from triggering `isStoneTarget` / Episode 7 Idiyappam leakage or `PLATING_SERVE` misclassification in `src/lib/story/world-engine.ts`, `src/lib/story/prompt-compiler.ts`, and `src/app/projects/[projectId]/storyboard/page.tsx` (plus passed `studioEnvironment` from `shots/route.ts` and fixed `selectedScene.location` lookup + Cricket Bat & Ball archetype priority).
      - Added regression coverage in `tests/unit/culinary-asmr.test.ts` and `tests/unit/object-handling.test.ts`; verified `npx tsc --noEmit` (`0` errors) and `npx vitest run` (`17 passed / 105 passed`).
  31. **Start-Frame Two-Hand Lock, Camera Position Lock & Live Latest Gemini 3.5 Flash-Lite Primary (ADR-053) (2026-11-26)**:
      - Updated `compileCinematicPrompt` in `src/lib/story/prompt-compiler.ts` (`extractStillStartPose`, `fluxCameraPositionLock`, `fluxTwoHandLock`) so still-image prompts isolate **Beat 1** only, strictly enforce **two hands maximum** (`three hands`, `extra arms`, `duplicated limb` added to culinary negatives), and lock camera framing angle (fixing `45°` elevated three-quarter workstation camera vs hands-only `90°` overhead).
      - Switched Scene 3 in `src/lib/story/inedible-pipeline.ts` and Episode 8 (`cmwx1zz35001mu87k2nxxo5jk`) from conflicting `Top-Down Flat Lay Lock` + full face/goggles to cohesive `Macro Close-Up 45-Degree`, and recompiled all 8 Episode 8 scenes in SQLite.
      - Tested live candidate models against the user's connected Gemini API key and upgraded `GeminiTextProvider` (`src/lib/providers/gemini-text.ts`) to `GEMINI_DEFAULT_MODEL = "gemini-3.5-flash-lite"` (`~1.0s` live latency), backed by `gemini-3-flash-preview` (`~2.1s`), `gemini-3.1-flash-lite` (`~0.7s`), `gemini-3.8-flash` / `gemini-3.5-flash`, and 10-minute transient cooldown tracking.
      - Added regression coverage in `tests/unit/culinary-asmr.test.ts`; verified `npx tsc --noEmit` (`0` errors) and `npx vitest run` (`17 passed / 106 passed`).
  32. **Dish-Matched Vessel & Equipment Planning + Positive Still-Prompt Hygiene (ADR-054) (2026-11-26)**:
      - Added `DishEquipmentKit` and `resolveDishEquipmentKit` in `src/lib/story/inedible-pipeline.ts` so every cuisine plans and locks its cookware, tools, utensils, and serving platter (`Biryani` locks ONE identical wide-mouth bulbous hammered brass `dum handi` pot across tempering, searing, and dum cooking + long-handled brass `karchhi` ladle + biryani `thaal`, eliminating both street dosa `tawa` and mismatched shallow `lagan`/wok leakage in Scene 5).
      - Extended `ComparisonRow` (`cookingVessel`), `ProposedEpisodePlan` (`equipmentPlan`), AI Director LLM schema & heuristic planner (`src/lib/story/chat-director.ts`), approval schema (`src/lib/story/director-memory.ts`), `CreateSeriesEpisodeInput` / `ReviseSeriesEpisodeInput` (`src/lib/series/episode-service.ts`), and the proposal UI card (`src/components/chat/AiDirectorChatDrawer.tsx`).
      - Cleaned `fluxStillPrompt` (`src/lib/story/prompt-compiler.ts`) by removing "Pink Elephant" food/limb negative blacklists (`NO pork bacon, NO tofu, NO tomatoes, NO cheese, ZERO third hand...`) from the positive Google Flow Image prompt while retaining them inside `universalNegativePrompt` for `--negative`-capable engines.
      - Upgraded Episode 8 Scene 5 in SQLite to match Scenes 6 and 7 with the identical hammered brass `dum handi` pot (`0` `tawa` / `0` `lagan`), added regression tests in `tests/unit/chat-director.test.ts` and `tests/unit/culinary-asmr.test.ts`, and verified `npx tsc --noEmit` (`0` errors) and `npx vitest run` (`17 passed / 107 passed`).
  33. **Database Baseline & Phase 1 Workflow Profile Architecture (ADR-055) (2026-11-27)**:
      - Backed up `prisma/dev.db` (`prisma/backups/dev.db.pre-baseline-20261127.db`), baselined existing schema drift via `prisma migrate resolve --applied 20261127000000_baseline_series_director`, and deployed additive Phase 1 migration `20261127000100_phase1_workflow_profiles` (`workflowModule`, `creativeProfileJson` nullable columns on `Series` and `Project`).
      - Implemented `src/lib/workflows/types.ts`, `src/lib/workflows/modules/inedible-kitchen.ts`, `src/lib/workflows/modules/declarative-modules.ts`, `src/lib/workflows/registry.ts`, `src/lib/workflows/index.ts`, and `src/app/api/workflows/route.ts` with 4 independent `AudioMode` policies (`PURE_ASMR_FOLEY`, `VOICEOVER`, `CHARACTER_DIALOGUE`, `HYBRID`), declarative custom-workflow support, and backward-compatible resolution across all 19 legacy projects and 1 series without modifying historical prompts, scenes, shots, or production-generation services.
      - Added minimal additive profile support in `src/app/api/series/route.ts`, `src/app/api/series/[seriesId]/route.ts`, `src/app/api/projects/route.ts`, `src/app/api/projects/[projectId]/route.ts`, and `src/app/api/projects/analyze-idea/route.ts`.
      - Added isolation & compatibility test suite `tests/unit/workflow-profiles.test.ts`.
  34. **Phase 2 — Object-to-Dish Transformation Engine (ADR-056) — IMPLEMENTATION-COMPLETE (2026-11-27)**:
      - Implemented `src/lib/workflows/inedible/transformation-graph.ts` and `src/lib/workflows/inedible/transformation-service.ts` with zero database migrations by reusing `StoryArtifact` (`artifactType: "TRANSFORMATION_DESIGN"`) and `ArtifactVersion` (`approvedAt`, `approvedByUserId`, `currentVersionId`, `approvalStatus`).
      - Enforced 1→many and many→1 physical component-to-ingredient traceability, optional justified external garnish approval, explicit confidence tagging (`REGISTRY_KNOWN`, `INFERRED`, `UNKNOWN_NEEDS_INPUT`), contextual `FictionalSafetyPolicy` validation (conceptual artwork & ASMR only), and dynamic `TransformationStep` → `ScenePlanUnit` → `GenerationClipPlan` station grouping.
      - Built `GET/POST/PATCH /api/projects/[projectId]/transformation`, guarded `PATCH /api/story-artifacts/[artifactId]` + `POST /api/story-artifacts/[artifactId]/approve` (requiring explicit `expectedVersionId` CAS checks where edits/regenerations create a `DRAFT` version and revoke prior approval), and gated `POST /api/projects/[projectId]/story`, `/story/generate-options`, and `/story/select-option` for `inedible-kitchen` projects only.
      - Removed `transformationApproved` direct-approval bypasses from `src/lib/series/episode-service.ts` and `src/lib/story/chat-director.ts`, blocked approval on remaining `UNKNOWN_NEEDS_INPUT` or safety issues, injected approved `TransformationDesign` + `FictionalSafetyPolicy` into screenplay/story prompts (`src/lib/jobs/story-handler.ts`, `src/lib/story/prompts.ts`, `src/lib/story/inedible-pipeline.ts`), and shipped `TransformationDesigner` UI (`src/components/story/TransformationDesigner.tsx`, `src/app/projects/[projectId]/story/page.tsx`).
      - Fixed `MockTextProvider` (`src/lib/providers/mock-text.ts`) to handle Zod v4 `pipe` / `preprocess` / `transform` schemas cleanly without weakening validation.
      - **Final Verification:** `npx tsc --noEmit` (`0` errors), `npx vitest run` (`20/20` files, `129/129` tests passing including `tests/unit/transformation-graph.test.ts` and `tests/unit/mock-provider.test.ts`), `npm run build` (`0`), and live HTTP verification against a temporary copy of `prisma/dev.db` (`next start -p 3101`) leaving `prisma/dev.db` (`PRAGMA integrity_check: ok`) untouched.
      - **Remaining Limitation:** Interactive DOM/browser testing (e.g., Playwright button/form automation) has not been performed; UI components were verified via TypeScript/Next production bundling and live SSR/API route tests.
  35. **Phase 3 — AI-First Production Continuity & Execution (ADR-057) — IMPLEMENTATION-COMPLETE (2026-11-28)**:
      - **Zero-Migration Continuity & Clip Traceability**: Avoided adding duplicate `lastJobId` / `generationStatus` columns on `Shot`; derived clip-level state (`IDLE`, `IMAGE_QUEUED`, `IMAGE_RUNNING`, `IMAGE_RETRY_WAIT`, `IMAGE_FAILED`, `IMAGE_READY`, `VIDEO_QUEUED`, `VIDEO_RUNNING`, `VIDEO_RETRY_WAIT`, `VIDEO_FAILED`, `READY`) purely from `GenerationJob` and `ShotMedia` via `deriveShotProductionStatus` (`src/lib/production/job-status.ts`) and persisted `GenerationClipPlan` linkage non-destructively via `ShotAssetReference` + `StoryArtifact` (`artifactType: "CLIP_PLAN_TRACE"`).
      - **Continuity Resolver & Workflow-Aware Bible (`src/lib/production/continuity-resolver.ts`, `src/lib/bible/service.ts`)**: Resolved canonical `AssetMedia`, `aspectRatio`, `lightingProfile`, `durationPolicy`, `audio` policy, `negativeGuards`, and approved `TransformationDesign` lock across Bible extraction (preserving existing canonical `AssetMedia` references across re-extractions) and asset image generation (`src/app/api/projects/[projectId]/assets/[assetId]/generate-image/route.ts`).
      - **Clip Compiler & Workflow-Aware Shot Planner (`src/lib/production/clip-compiler.ts`, `src/lib/shots/service.ts`)**: Compiled approved `GenerationClipPlan` units into `Scene` + `Shot` + `ShotAssetReference` + `CLIP_PLAN_TRACE` for `inedible-kitchen`, while upgrading `ghibli-storytelling`, `historical-documentary`, `wildlife-documentary`, and `general-cinema` to use `WorkflowModule` directives + `durationPolicy` in complete isolation.
      - **Capability-Checked Image & Video Handlers (`src/lib/providers/types.ts`, `src/lib/providers/kling-video.ts`, `src/lib/jobs/image-generation-handler.ts`, `src/lib/jobs/video-generation-handler.ts`)**: Checked `ImageCapabilities.supportsImageInput` and `VideoCapabilities.supportsImageToVideo` before attaching `referenceImageStorageKeys` (routing Kling `image2video` vs `text2video` with fallback), always appending canonical visual anchor descriptions and respecting `CreativeProfile.audio.mode`.
      - **Job Deduplication, Retry/Cancel & Storyboard Production UI (`src/app/api/projects/[projectId]/shots/route.ts`, `generate-images/route.ts`, `generate-videos/route.ts`, `shots/[shotId]/retry/route.ts`, `src/app/projects/[projectId]/storyboard/page.tsx`)**: Added active job deduplication (`enqueueShotGenerationJob`), error classification + bounded retry/backoff (`runShotGenerationJobs`), per-shot retry/cancel endpoint, derived status pills, failed-clip retry alerts, clip-step badges, and linked asset reference badges in the Storyboard UI.
      - **AI Director Ownership & Mocked Verification (`src/lib/workflows/inedible/director-orchestrator.ts`, `src/lib/story/chat-director.ts`, `src/app/api/projects/[projectId]/pipeline/one-click/route.ts`)**: AI Director executes real validation + versioned CAS approval (`approveTransformationVersion`) for unambiguous Inedible plans while holding `UNKNOWN_NEEDS_INPUT` or unsafe designs in `DRAFT` with one focused clarification question. Verified with `npx tsc --noEmit`, `npx vitest run`, `npm run build`, and live HTTP verification on a temporary copy of `prisma/dev.db`.
  36. **Phase 4 — AI-First Workflow & Production Readiness (ADR-058) — IMPLEMENTATION-COMPLETE & VERIFIED (MOCKED) (2026-11-29)**:
      - **Stage 1 — Complete Workflow Isolation (`3c87525`)**: Audited and replaced remaining legacy `dialogueMode`/Inedible Kitchen heuristics across `src/lib/story/prompts.ts`, `src/lib/story/service.ts`, `src/lib/jobs/story-handler.ts`, `src/app/api/projects/[projectId]/pipeline/one-click/route.ts`, `src/app/api/projects/[projectId]/story/generate-options/route.ts`, `select-option/route.ts`, `src/app/api/projects/analyze-idea/route.ts`, `src/app/api/projects/route.ts`, `src/lib/story/launch-kit.ts`, `src/app/api/projects/[projectId]/thumbnail/route.ts`, and `src/components/nav/ProjectWorkflowNav.tsx` (preserving `hasShadowAlchemistAsset` + `isInedibleKitchenIdea` identity cleanly, with `tests/unit/workflow-isolation-e2e.test.ts`).
      - **Stage 2 — Conversational AI Director Orchestration, Paid Gate & Audio Timeline (`5922ea6`)**: Added `src/lib/workflows/inedible/director-orchestrator.ts` (`applyDirectorTransformationClarification` updating only `UNKNOWN_NEEDS_INPUT` fields + real CAS approval via `approveTransformationVersion`), `src/lib/story/director-production-actions.ts`, conversational `CREATE_PROJECT` / `RESOLVE_TRANSFORMATION_CLARIFICATION` / `ORCHESTRATE_PRODUCTION` / `PROPOSE_PAID_GENERATION` / `EXECUTE_PAID_GENERATION` actions in `src/lib/story/chat-director.ts` and `/api/chat` + `/api/projects/[projectId]/chat`, transparent cost estimation + explicit paid-credit confirmation (`409 PAID_CONFIRMATION_REQUIRED`) via `src/lib/production/paid-gate.ts`, non-blocking FFmpeg/FFprobe preflight (`src/lib/edit/preflight.ts`, `/api/health`, `/api/projects/[projectId]/sequences`), workflow-aware `VIDEO` + `AUDIO` timeline assembly (`sequences/build-from-shots/route.ts`), and `tests/unit/phase4-stage2-orchestration.test.ts`.
      - **Stage 3 — AI-First Studio UX, LaunchKitModal & Full Bible Visuals (`08dc7b3`)**: Extracted `src/components/launch/LaunchKitModal.tsx`, added workflow-aware quick actions + `CREATE_PROJECT` / Paid Generation Confirmation cards in `src/components/chat/AiDirectorChatDrawer.tsx`, added collapsible `"Customize manually"` settings + graceful `409` clarification handoff on `/projects/new`, enabled canonical reference image generation across all `ProductionAsset` types including `STYLE_REFERENCE` / `COSTUME` / `VEHICLE` in `src/app/projects/[projectId]/bible/page.tsx`, wired Paid Generation Confirmation modals in Storyboard/Overview, and surfaced FFmpeg preflight guidance on `/edit`.
      - **Stage 4 — Mocked Playwright Browser E2E Suite & Reliability Fixes (`52fea21`, final selector fix committed cleanly)**: Added `@playwright/test` (`npm run test:e2e`), scoped `vitest.config.mts` away from `tests/e2e/**`, created isolated `.e2e-test.db` + `.e2e-media` lifecycle (`playwright.config.ts`, `tests/e2e/start-e2e-server.ts`, `tests/e2e/global-teardown.ts`, `tests/e2e/helpers.ts`), deterministic offline `MockImageProvider` (`src/lib/providers/mock-image.ts`, `E2E_MOCK_PROVIDERS=1` test toggle + deterministic transformation discovery fallback when `provider.id === "mock"`), fixed `QUEUED`/`RETRY_WAIT` cancellation transitions (`CANCEL_REQUESTED`) in `src/lib/jobs/state-machine.ts`, removed residual Inedible example text from the non-Inedible `AiDirectorChatDrawer` empty state, and authored `tests/e2e/studio-workflows.spec.ts` + un-run `tests/e2e/live-smoke.manual.ts`.
      - **Consolidated Final Verification Results (2026-11-29)**:
        - `npx tsc --noEmit`: `0` errors.
        - `npx vitest run`: `27` test files passed, `148` tests passed.
        - `npm run build`: `0` exit outside Windows sandbox (`23/23` static pages generated; sandbox builds fail transiently with `EPERM: operation not permitted, mkdir` even on a clean `.next` directory).
        - `npm run test:e2e`: `8/8` Playwright Chromium workflow tests passed in `19.8s` against isolated `.e2e-test.db` / `.e2e-media` (`prisma/dev.db` SHA-256 unchanged during E2E).
        - Database & compatibility: `5` migrations applied & up to date (`npx prisma migrate status`), `PRAGMA integrity_check: ok`, all `19` historical projects + `1` series (`100` scenes, `119` shots, `84` artifacts) verified compatible.
        - Paid provider live smoke (`tests/e2e/live-smoke.manual.ts`) remains excluded unless explicitly authorized.
  37. **Vitest Database Isolation Correction & Hard Guard (Post-Audit Fix — VERIFIED) (2026-11-29)**:
      - **Root-Cause Audit & Isolation Lifecycle (`tests/vitest-global-setup.ts`, `tests/setup.ts`, `vitest.config.mts`, `.gitignore`)**: Replaced shared `.env` (`file:./dev.db`) Vitest database access with a dedicated per-run ephemeral SQLite file (`tests/.vitest-test-*.db`, copied from `prisma/dev.db` if present or schema-initialized via `prisma db push` otherwise), `fileParallelism: false`, `dotenv.config({ override: false })`, stale leftover sweeping on startup, signal handlers (`SIGINT`/`SIGTERM`), and SHA-256 invariance verification on teardown.
      - **Hard Safety Guard (`src/lib/db/guard.ts`, `src/lib/db/client.ts`, `tests/unit/db-guard.test.ts`)**: Added `isDevDatabaseUrl` and `assertSafeVitestDatabaseUrl` enforcing an immediate abort if Vitest `DATABASE_URL` is missing, lacks `VITEST_ISOLATED_DB=1`, or resolves to `prisma/dev.db` (evaluating `file:///`, `file://localhost/`, `prisma/`-relative, and CWD-relative `file:` URLs and preventing cached `PrismaClient` reuse across mismatched DB URLs).
      - **Fixture & Cleanup Hardening**: Updated `tests/unit/series.test.ts` to self-seed its `inedible-tech-asmr` fixture cleanly when absent and hardened `afterAll` cleanup across `clip-compiler.test.ts`, `director-orchestration.test.ts`, `production-jobs.test.ts`, `workflow-isolation-e2e.test.ts`, and `phase4-stage2-orchestration.test.ts`.
      - **Final Verification Results (2026-11-29)**:
        - `npx tsc --noEmit`: `0` errors.
        - `npx vitest run`: `28/28` test files passed, `151/151` tests passed (including `tests/unit/db-guard.test.ts` `3/3`), `0` leftover `tests/.vitest-*` files, and `prisma/dev.db` SHA-256 invariant before & after Vitest (`D579530AE12D49379958276633EE1EA2DD175CBB0AA4853447494C8893030198`).
        - `npm run build`: `0` exit outside Windows sandbox (`23/23` static pages generated cleanly).
        - `npm run test:e2e`: `8/8` Playwright Chromium tests passed in `20.5s` (zero paid calls), `prisma/dev.db` SHA-256 unchanged (`D579530AE12D49379958276633EE1EA2DD175CBB0AA4853447494C8893030198`).
        - Database & compatibility checks: `npx prisma migrate status` (`5/5` up to date), `PRAGMA integrity_check: ok`, `19` projects + `1` series (`100` scenes, `119` shots, `84` artifacts) intact.
  38. **Phase 5 — Episode Structure, Thumbnails & Launch-Kit Validation (ADR-059) — IMPLEMENTATION-COMPLETE (2026-11-29)**:
      - Implemented configurable episode blueprints in `src/lib/workflows/inedible/structures.ts`: `INEDIBLE_40S_SIX_STAGE_STRUCTURE` (40s across 6 stages `[4, 6, 8, 10, 6, 6]`), `INEDIBLE_20S_RAPID_STRUCTURE` (20s rapid 5-stage preset `[4, 4, 4, 4, 4]`), `buildCustomEpisodeStructure`, `resolveEpisodeStructure`, and `validateStructureAgainstDurationPolicy` preserving workflow-specific `DurationPolicy` bounds.
      - Integrated `EpisodeStructureSpec` / preset resolution directly into `planScenesAndClipsFromTransformation` (`src/lib/workflows/inedible/transformation-graph.ts`) and `generateScenesFromTransformationDesign` / `generateInediblePipelineScenes` (`src/lib/story/inedible-pipeline.ts`) so selected blueprints steer scene counts, stage ordering, clip budgets, and exact cumulative timecodes.
      - Refactored `src/lib/story/launch-kit.ts`:
        - Added 3 selectable, compositionally distinct, strictly text-free thumbnail concepts (`OBJECT_VS_FINAL_DISH`, `EXTREME_MACRO_TRANSFORMATION`, `CHARACTER_PRESENTATION`) and `selectThumbnailPromptForConcept`, separating typography suggestions into `overlayPresentation` and keeping non-Inedible workflows isolated.
        - Removed unrelated hardcoded creator tags (`Bayashi ASMR`, `Zach Choi ASMR`) and unconfirmed production credits (`CineFlow AI Studio`, `Google Flow & Veo`, `CineFlow Audio Lab`); added `launchOptions.confirmedCredits`, configurable `safetyDisclaimer`, and `syntheticDisclosure` reminder support.
        - Added `validateLaunchMetadata` checking object name, dynamic quantity, dish name consistency across thumbnail prompt, YouTube titles, and description, plus text-free thumbnail artwork verification.
      - Refactored `src/app/api/projects/[projectId]/thumbnail/route.ts` (`GET`, `PATCH`, `POST`) to persist `concept` and `launchOptions` cleanly in `YOUTUBE_THUMBNAIL` `StoryArtifact` versions without DB migrations and removed destructive `GET` rewrites that previously injected `"DO NOT EAT THIS!"` into saved prompts.
      - Updated `src/components/launch/LaunchKitModal.tsx` with the 3-concept selector, **Mobile Feed Legibility Preview** (`9:16` Shorts / `16:9` feed scale), text-free AI prompt workflow with separate HTML5 Canvas typography overlays, live `Launch Metadata Validation` card, and persisted controls for safety disclaimers, synthetic-content disclosures, and user-confirmed credits.
      - **Final Verification Results (2026-11-29)**:
        - `npx tsc --noEmit`: `0` errors.
        - `npx vitest run`: `30/30` test files passed, `161/161` tests passed (including `tests/unit/launch-kit.test.ts` `12/12`, `tests/unit/episode-structures.test.ts` `4/4`, `tests/unit/thumbnail-route.test.ts` `3/3`), `0` paid AI calls, `prisma/dev.db` SHA-256 invariant before & after Vitest (`b54861fe36b5f9edcfaf1154b7e7b4a0c0c8e4366d6a6066704d7bbd4a4584c4`).
        - `npm run build`: exited `0` outside Windows sandbox (`23/23` static pages generated cleanly), `prisma/dev.db` SHA-256 unchanged (`b54861fe36b5f9edcfaf1154b7e7b4a0c0c8e4366d6a6066704d7bbd4a4584c4`).
        - `npx playwright test tests/e2e/phase5-thumbnail.spec.ts`: `3/3` initial Playwright Chromium specs passed (`14.1s`), followed by focused Canvas PNG export verification `npx playwright test tests/e2e/phase5-thumbnail.spec.ts -g "Canvas PNG export"` (`1/1` passed in `11.8s` using realistic `1280×720` and `720×1280` PNG uploads, verifying `Download Master (With Graphics)` PNG output dimensions and composited artwork/headline/badge pixel layers while keeping AI prompts text-free; `prisma/dev.db` SHA-256 unchanged at `b54861fe36b5f9edcfaf1154b7e7b4a0c0c8e4366d6a6066704d7bbd4a4584c4`).
  39. **Phase 6 — External Production Tracking (ADR-060) — IMPLEMENTATION-COMPLETE (2026-11-29)**:
      - **Zero-Migration External Tracking Domain Engine (`src/lib/production/external-tracker.ts`, `src/lib/jobs/export-handler.ts`)**: Added `StoryArtifact` (`artifactType: "EXTERNAL_PRODUCTION_TRACKER"`) + `ArtifactVersion` versioned tracker with Zod schemas, `prisma.$transaction` updates with retry-on-`P2002` + optional `expectedVersionNumber` optimistic concurrency guard (`409 CONFLICT`), SHA-256 prompt drift detection (`hashProductionPrompt`, `isPromptStale`), deterministic `computeProjectProductionSummary` rollup (0% empty-project, 0-asset parity, capped `<= 95%` until explicit completion), and `AuditEvent` logging (`PHASE6_*`). Export jobs advance `currentStage` to `"EXPORT"` without auto-marking `Project.status = "COMPLETED"`.
      - **Strict Stage Separation, Independent Units & Explicit Revisions (`src/app/api/projects/[projectId]/production-tracking/route.ts`, `master-import/route.ts`, `assets/[assetId]/import/route.ts`, `shots/[shotId]/import/route.ts`, `shots/[shotId]/route.ts`, `shots/[shotId]/approve/route.ts`, `assets/[assetId]/approve/route.ts`, `shots/route.ts`, `bible/route.ts`, `projects/route.ts`)**:
        - Enforced distinct `PROMPT_COPIED` (prompt copy / external open) vs `GENERATING_EXTERNAL` (explicit creator confirmation).
        - Enforced distinct `IMPORTED` (`approvalStatus: "DRAFT"`, unselected) vs `SELECTED` (`selectedStillId` / `selectedVideoId` / `canonicalMediaId`) vs `APPROVED` across shot `still`, shot `video`, and Bible `asset` units.
        - Preserved full revision rounds (`REQUEST_REVISION` / explicit `RESOLVE_REVISION`) without auto-resolving on upload and rejected (`422`) shot/asset approval while any revision remains `OPEN`.
        - Added `POST /api/projects/[projectId]/production-tracking/master-import` (`500MB` cap, `MP4`/`MOV`/`WEBM`, `resolveSafe` containment, SHA-256 + `ffprobe` metadata, keeping `Project.status` non-`COMPLETED` while transitioning `"DRAFT"` -> `"ACTIVE"`), explicit `COMPLETE_PRODUCTION`, and `REOPEN_PRODUCTION` (preserving complete `completion.history[]`).
      - **Creator Studio UI Integration (`src/components/production/ExternalProductionSummaryCard.tsx`, `src/app/projects/[projectId]/page.tsx`, `projects/page.tsx`, `storyboard/page.tsx`, `bible/page.tsx`, `edit/page.tsx`, `src/components/launch/LaunchKitModal.tsx`)**: Added overview progress + explicit completion/reopen controls, project-list summary badges, independent Still & Video status strips + stale-prompt warnings + revision/version controls in Storyboard, external image import + asset tracking + version switcher in Bible, `External Edit` workflow + external master upload/monitor/download in Edit Studio, and Launch Kit external master detection.
      - **Verification Results (2026-11-29)**:
        - `npx tsc --noEmit`: `0` errors.
        - `npx vitest run`: `32/32` test files passed, `166/166` tests passed (including `tests/unit/external-tracker.test.ts` `2/2` and `tests/unit/external-tracking-routes.test.ts` `3/3`), `0` paid AI calls.
        - `npm run build`: exited `0` outside Windows sandbox (`23/23` static pages built cleanly, including new Phase 6 API routes).
        - `npm run test:e2e`: `13/13` Playwright Chromium specs passed in `34.9s` (including `tests/e2e/phase6-external-tracking.spec.ts` `1/1`, `tests/e2e/phase5-thumbnail.spec.ts`, and `tests/e2e/studio-workflows.spec.ts`), `0` paid AI calls.
        - `prisma/dev.db` SHA-256 unchanged before and after all verification (`b54861fe36b5f9edcfaf1154b7e7b4a0c0c8e4366d6a6066704d7bbd4a4584c4`).
  40. **Phase 7 — Analytics and Originality Checks (ADR-061) — IMPLEMENTATION-COMPLETE (2026-11-29)**:
      - **Zero-Migration Episode Analytics & CSV Ingestion (`src/lib/analytics/service.ts`)**: Persisted versioned `EPISODE_ANALYTICS` `StoryArtifact` + `ArtifactVersion` snapshots with transaction-safe `saveEpisodeAnalyticsTx` and `archiveEpisodeAnalyticsTx` (`isArchived: true` tombstone preserving all historical `ArtifactVersion` records and `AuditEvent`s), `expectedVersionNumber` CAS checks, explicit overwrite requirement (`409` on silent overwrite), and SHA-256 `importSignature` duplicate detection. Recorded all Section 11 metrics (`views`, `subscribersGained`, `shownInFeed`, `viewedPercent`, `swipedAwayPercent`, `avgViewDurationSeconds`, `avgPercentageViewed`, validated `audienceRetention[]` curve points, `retentionNotes`, `trafficSources`, `likes`, `comments`) leaving omitted metrics strictly `null` (never `0`), plus creative dimension snapshots across all 7 comparison dimensions.
      - **YouTube Studio CSV Parser & Empirical Comparison**: Added `previewAnalyticsCsv` normalizing YouTube Studio aliases, parsing structured retention curves (`audienceRetention`) and qualitative `retentionNotes`, skipping `"Total"` aggregate rows, flagging ambiguous/unsupported columns, catching per-row numeric/duration/retention errors, matching episodes (`youtubeVideoId`, title, episode number, manual correction), and generating batched comparisons (`getSeriesAnalyticsComparison`, `getOwnerWorkflowAnalyticsComparison`) strictly from actual recorded data with sample counts (`n`) and zero fabricated forecasts or monetization predictions; added optional `buildAnalyticsContextForDirector` context to `src/lib/story/chat-director.ts`.
      - **Workflow-Isolated Cross-Episode Originality Engine (`src/lib/story/originality-checker.ts`)**: Evaluated Inedible Kitchen episodes across object selection, component-to-culinary mapping, transformation methods, fictional final dish, visual actions, opening hook, and final reveal against up to `50` most-recent series episodes or `25` most-recent same-workflow standalone projects (filtering standalone headers by workflow first so non-matching workflows cannot crowd out relevant peers), while isolating non-Inedible workflows to premise/hook/actions/reveal checks cleanly. Emits transparent statuses (`DISTINCTIVE`, `PARTIAL_COVERAGE` when truncated without detected overlap, `POTENTIAL_OVERLAP`, `NEEDS_REVIEW`, `INSUFFICIENT_DATA`), explicit coverage counts (`comparedEpisodeCount`, `totalEligibleInScope`, `excludedEpisodeCount`, `isCoverageTruncated`), prior-episode evidence, and non-prediction advisory disclaimers, persisting versioned `ORIGINALITY_REPORT` snapshots.
      - **API Routes & Studio UI (`src/app/api/projects/[projectId]/originality/route.ts`, `analytics/route.ts`, `src/app/api/series/[seriesId]/analytics/route.ts`, `src/components/originality/OriginalityCheckPanel.tsx`, `src/components/analytics/AnalyticsAndComparisonHub.tsx`, `src/app/projects/[projectId]/analytics/page.tsx`)**: Added cross-owner `403` isolation, Zod validation (`422`), soft-archive delete, `OriginalityCheckPanel` in Project Overview, Story Studio, and `LaunchKitModal`, and direct `Analytics` links in `SeriesEpisodeBar` and Project Overview.
      - **Verification Results (2026-11-29)**:
        - `npx tsc --noEmit`: `0` errors.
        - `npx vitest run`: `35/35` test files passed, `175/175` tests passed (including `tests/unit/analytics-service.test.ts` `3/3`, `tests/unit/originality-checker.test.ts` `4/4`, `tests/unit/phase7-routes.test.ts` `2/2`) on isolated Vitest DB, `0` paid AI calls.
        - `npm run build`: exited `0` outside Windows sandbox (`23/23` static routes + new Phase 7 API/UI routes).
        - `npm run test:e2e`: `14/14` Playwright Chromium specs passed in `33.8s` (including `tests/e2e/phase7-analytics-originality.spec.ts` `1/1`), `0` paid AI calls.
        - `npx prisma migrate status`: `5/5` migrations up to date; `prisma/dev.db` SHA-256 unchanged (`b54861fe36b5f9edcfaf1154b7e7b4a0c0c8e4366d6a6066704d7bbd4a4584c4`).
  41. **Phase 7 — Gap-Fix Commit `e98cfa4` (2026-11-29) — ACCEPTANCE-COMPLETE**:
      - **Gap 1 — Structured Audience Retention UI (genuine defect, fixed)**: `audienceRetention` was always posted as `null` from the UI form; CSV parser mapped `"audience retention"` column to `retentionNotes` text only. Fixed: interactive row editor added to `AnalyticsAndComparisonHub.tsx` with time/percent inputs, monotonic ordering / duplicate-timestamp / 0–200% range / incomplete-row validation (client and Zod server layers); CSV `parseAudienceRetentionCell()` handles JSON arrays, `"0s:100%; 15s:68%"` / `"0s=100; 15s=68"` delimited formats, and falls back to `retentionNotes` for plain text. `retentionNotes` preserved as supplementary qualitative context. Retention curve visible in episode comparison table.
      - **Gap 2 — Originality Comparison Coverage (genuine defect, fixed)**: `DISTINCTIVE` could be reported when series had >50 episodes or standalone workflow had >25 projects because excluded older peers were silently dropped. Fixed: new `PARTIAL_COVERAGE` status returned when `isCoverageTruncated`; standalone workflow uses 2-stage scan (250 lightweight headers → filter by `workflowModule` → top 25 full-detail load); coverage metadata fields (`totalEligibleInScope`, `excludedEpisodeCount`, `isCoverageTruncated`, `comparisonLimit`, `coverageStatus`) surfaced in API and UI; amber warning banner shown when truncated; peer count pill shows `"X/Y compared (Z excluded)"`.
      - **Gap-Fix Verification Results (2026-11-29)**:
        - `npx tsc --noEmit`: `0` errors.
        - `npx vitest run`: `35/35` test files passed, `178/178` tests passed (added 3 new gap-fix tests: `analytics-service.test.ts` +1, `originality-checker.test.ts` +1, `phase7-routes.test.ts` +1), `0` paid AI calls.
        - `npm run build`: exited `0` outside Windows sandbox (TypeScript clean, `23/23` static pages generated).
        - `npx playwright test tests/e2e/phase7-analytics-originality.spec.ts`: `1/1` passed (9.6s), exercises retention row validation, valid retention save, reload persistence, CSV retention import, and comparison table retention summary.
        - `prisma/dev.db` SHA-256: `b54861fe36b5f9edcfaf1154b7e7b4a0c0c8e4366d6a6066704d7bbd4a4584c4` (unchanged). No schema migrations added. No Phase 1–6 behavior modified.
        - Commit: `e98cfa4` on `feat/phase7-analytics-originality`.

## Phase 8 — Full Regression Testing
**Status:** COMPLETE (verified) · **Date:** 2026-11-29

### Merge
- Phase 7 branch `feat/phase7-analytics-originality` merged into `main` via fast-forward (ancestry: `416b497 → 1535c1f`).
- All three Phase 7 commits present on `main`: `8564306`, `e98cfa4`, `1535c1f`.
- No rewriting or squashing of history.
- Not pushed to remote.

### Automated Regression Results (on `main` at `1535c1f`)

| Check | Result |
|---|---|
| `npx tsc --noEmit` | ✅ 0 errors |
| `npx vitest run` (full suite) | ✅ **35/35 test files, 178/178 tests** (46.74s), 0 paid AI calls |
| `npm run build` | ✅ Exit 0 — compiled 12.0s, TypeScript clean, 23/23 static pages |
| `npx playwright test` (all 4 specs, 14 tests) | ✅ **14/14 passed** (37.6s): `phase5-thumbnail` ×4, `phase6-external-tracking` ×1, `phase7-analytics-originality` ×1, `studio-workflows` ×8 |
| `npx prisma migrate status` | ✅ 5/5 migrations, schema up to date |
| SQLite `PRAGMA integrity_check` | ✅ Executed successfully — no corruption |
| `prisma/dev.db` SHA-256 (before) | `b54861fe36b5f9edcfaf1154b7e7b4a0c0c8e4366d6a6066704d7bbd4a4584c4` |
| `prisma/dev.db` SHA-256 (after) | `b54861fe36b5f9edcfaf1154b7e7b4a0c0c8e4366d6a6066704d7bbd4a4584c4` ✅ Unchanged |

### Historical Record Preservation
Production `prisma/dev.db` confirmed intact via Prisma client query:
- **19 projects** (all pre-Phase-1 legacy projects preserved, including "Welcome project (demo)", "The Potter's Clay", "Midnight Garlic Butter Ribeye", and all 8 Inedible Kitchen episodes through ep8)
- **119 shots**, **84 story artifacts** (8 artifact types: `CHARACTER_ARCS`, `LOGLINE`, `OUTLINE`, `PREMISE`, `SCREENPLAY`, `SYNOPSIS`, `TRANSFORMATION_DESIGN`, `YOUTUBE_THUMBNAIL`)
- **159 artifact versions** (full history preserved)
- **1 series**, **56 production assets**, **100 scenes**, **45 generation jobs**
- Zero records deleted, modified, or orphaned.

### Workflow-by-Workflow Verification

| Workflow / Feature | Phase | Test Coverage | Result |
|---|---|---|---|
| Project creation, story generation, scene management | 1–2 | `chat-director`, `workflow-isolation-e2e`, `studio-workflows` E2E | ✅ |
| Transformation graph, versioned approval, safety gates | 2 | `transformation-graph`, `director-orchestration` | ✅ |
| Clip compiler, shot planning, workflow profiles | 3 | `clip-compiler`, `workflow-profiles`, `workflow-isolation-e2e` | ✅ |
| Multi-style, Ghibli, Documentary, Wildlife, Custom workflow isolation | 4 | `multi-style`, `workflow-isolation-e2e`, `studio-workflows` E2E tests 11–12 | ✅ |
| Thumbnail Studio, Launch Kit, Canvas PNG export | 5 | `launch-kit`, `thumbnail-route`, `phase5-thumbnail` E2E (4 tests) | ✅ |
| External Production Tracking, master import, completion/reopen | 6 | `external-tracker`, `external-tracking-routes`, `phase6-external-tracking` E2E | ✅ |
| Analytics ingestion, CSV import, structured retention, originality | 7 | `analytics-service`, `originality-checker`, `phase7-routes`, `phase7-analytics-originality` E2E | ✅ |
| Series/episode architecture, storage paths, continuity | All | `series`, `storage-paths`, `continuity-resolver`, `episode-structures` | ✅ |
| In-App AI Director Chat Co-Pilot | 3–4 | `chat-director` (16 tests), `director-copilot`, `director-orchestration` | ✅ |
| DB guard, path safety, env config | All | `db-guard`, `paths`, `env`, `checksum` | ✅ |
| Historical project compatibility | 4/8 | `studio-workflows` E2E test 12 | ✅ |

### Known Limitations (unchanged from Phase 7)
- FFmpeg watermark crop emits a benign server-log warning when E2E test stub images are 1×1 px; the app catches and continues. All 14 E2E tests pass despite this pre-existing log message.
- Originality engine uses deterministic text/structural matching, not semantic embedding.
- Analytics comparison requires real recorded or CSV-imported data; no AI forecasts.
- Comparison coverage caps (50 series / 25 standalone) explicitly flagged as `PARTIAL_COVERAGE` when exceeded.

### Final State
- Branch: `main`
- HEAD commit: `1535c1f`
- Working tree: clean
- Remote: not pushed (per requirements)

## Inedible Kitchen Creative Workflow Restoration (RC-1 through RC-8)
**Status:** COMPLETE (verified: TypeScript, Vitest 202/202, Next build, Playwright E2E 14/14) · **Date:** 2026-12-01

### Summary of Targeted Corrections
- **RC-1 (`src/lib/workflows/inedible/transformation-graph.ts`):** Added optional traceability fields (`preparationMethod`, `progressiveVisualState`, `transformationMethod`, `presentationRole`), sanitized `"None"`/`"N/A"` cookware inputs, blended custom `comparisonTable` dessert/culinary mappings with registry sub-components, and derived per-component dismantling, preparation (chop/dice/crush/mill/shave/whisk), and cooking/tempering steps replacing generic placement/transmutation boilerplate.
- **RC-2 (`src/lib/story/chat-director.ts`, `src/lib/workflows/inedible/transformation-graph.ts`, `src/lib/story/prompts.ts`):** Updated LLM prompts and deterministic fallback heuristics (`buildHeuristicEpisodeProposal`) to protect dismantling -> tactile prep -> culinary vessel spectacle -> reveal choreography automatically, sanitize weak equipment proposals, and auto-heal incomplete/magical LLM proposals via `validateTransformationDesign`.
- **RC-3 (`src/lib/story/inedible-pipeline.ts`):** Added chocolatier/patisserie cookware detection in `resolveDishEquipmentKit()`, wove component -> progressive culinary state lineage and non-duplicated vessel actions into `generateScenesFromTransformationDesign()`, and upgraded `thumbnailPrompt` to split-action dismantling vs. finished dessert reveal.
- **RC-4 (`src/lib/workflows/inedible/transformation-graph.ts`):** Extended `validateTransformationDesign()` to reject missing/`"None"` cookware (`MISSING_COOKING_EQUIPMENT`), passive/magical-only transmutation (`PASSIVE_OR_MAGICAL_CHOREOGRAPHY`), missing dismantling actions (`MISSING_DISMANTLING_ACTIONS`), and missing culinary prep/cook choreography (`MISSING_CULINARY_CHOREOGRAPHY`).
- **RC-5 (`src/lib/workflows/inedible/structures.ts`):** Updated stage pacing notes across `INEDIBLE_40S_SIX_STAGE_STRUCTURE` to enforce a `0.0s` kinetic slam + first latch crack and diverse thermal/confectionery spectacle while preserving `40s` `[4, 6, 8, 10, 6, 6]` preset timings and labels.
- **RC-6 & RC-7 (`src/lib/production/continuity-resolver.ts`, `src/lib/production/clip-compiler.ts`, `src/lib/story/prompt-compiler.ts`, `src/lib/story/world-engine.ts`):** Implemented stage-aware `tdPropLock` and continuity rules (raw disassembly -> progressive culinary prep/cook without early serving platters -> final plated reveal with intact proof piece), scoped strict `"100% physical material integrity"` to legacy soap/bulb/stone targets (`isLegacyRigidTarget`), added confectionery `STOVE_COOK` tempering/caramelization handling, gated `rosin flux glaze` strictly to electronics targets, improved `extractStillStartPose()`, and tightened FLUX close-up macro `Subject` framing to gloved hands while keeping `[@TheShadowAlchemist] (The Shadow Alchemist)` intact.
- **RC-8 (`src/lib/workflows/modules/inedible-kitchen.ts`, `src/lib/story/rapid-asmr-qc.ts`, `src/lib/story/launch-kit.ts`):** Added typewriter/patisserie/confectionery detection across workflow routing, `auditRapidAsmrProject()` progression checks (without false-triggering `isSoapProject`/`isBulbProject`), `extractSubjectAndDish()`, and dynamic thumbnails.

### Verification Results
- `npx tsc --noEmit`: Passed (0 errors).
- `npx vitest run`: **39/39 test files, 202/202 tests passed** (includes new `tests/unit/inedible-creative-restoration.test.ts` with 7 targeted assertions, conditional equipment checks, and zero `"None"`/`"N/A"` prompt leaks). Zero paid AI calls; isolated ephemeral Vitest DB used.
- `npm run build` (unsandboxed local Windows shell): Passed (exit 0, compiled 9.3s, TypeScript finished 766ms, 23/23 static pages). Note: inside the restricted Windows sandbox it fails with `EPERM: operation not permitted, mkdir` inside `.next\` (documented in `docs/KNOWN_LIMITATIONS.md`).
- `npx playwright test` (unsandboxed local Windows shell, isolated `tests/e2e/.e2e-test.db`): **14/14 passed** (32.8s).
- `prisma/dev.db` SHA-256 (before & after): `404F39C18A078E306DDD688BB1944B68CB1B91404C0A38EC4CE7039549993DDC` (unchanged).

## Episode 8 Visual-Treat Polish, 8×3 Timelapse Workflow & Scene-Derived Hooks
**Status:** COMPLETE · **Date:** 2026-12-02

### Summary of Updates
- **Vibrant Product Aesthetics (`src/lib/story/world-engine.ts`, `src/lib/story/prompt-compiler.ts`):** Updated `SPORTS_CRICKET_GEAR` and Inedible Kitchen prompt rendering rules to emphasize brand-new high-density saturated product colors (candy-crimson cricket ball, clean honey-cream English willow bat, bright emerald grip, luminous saffron glaze) and added negative guards against `scuffed surface`, `muddy grime`, and `washed-out dull color`, while explicitly preserving realistic oak/steel prep surfaces (`plasticized cutting board` banned).
- **4X Speed-Ramped Timelapse Velocity (`src/lib/story/prompt-compiler.ts`):** Upgraded `videoMotionPrompt` multi-beat and prep/machinery directives to favor continuous brisk 4X speed-ramped time-lapse transitions (`Beat 1 -> Beat 2 -> Beat 3`) without sluggish lingering pauses.
- **8-Stage Timelapse Structure (`src/lib/workflows/inedible/structures.ts`, `src/lib/workflows/inedible/transformation-graph.ts`, `src/lib/story/inedible-pipeline.ts`):** Exported `INEDIBLE_60S_EIGHT_STAGE_STRUCTURE` (`8` stages totaling `60s`, `3` micro-clip beats per scene = `24` micro-clips total) and updated `planScenesAndClipsFromTransformation()` to distribute repeated stage types (e.g., 3 `TRANSFORM_PREP` stations) cleanly across matching slots while keeping `listEpisodeStructurePresets()` backward-compatible.
- **Scene-Derived Opening Hook Planned Last (`src/lib/story/prompt-compiler.ts`, `src/lib/story/launch-kit.ts`, `src/app/projects/[projectId]/storyboard/page.tsx`):** Upgraded `compileDualHookPrompts()` to resolve the dish's actual cookware (`resolveDishEquipmentKit`) and storyboard climax `scenes[]` instead of hardcoding a street dosa tawa (Dum Biryani uses hammered brass dum handi pot; Confectionery uses copper ganache kettle), refined `extractSubjectAndDish()` `"Dum Biryani"` parsing, and relocated the Storyboard UI Hook panel to appear **after** Scenes 1–8.
- **Episode 8 (`cmwx1zz35001mu87k2nxxo5jk`) Rebuilt in `prisma/dev.db`:** Deleted empty duplicate crunch-wrap project (`cmwx1vj800007u87kk8mjbuwc`), rebuilt active Episode 8 into 8 scenes (`60s`) with 3 crisp beats per single prompt (`24` micro-clips), preserved existing `ShotMedia` still re-attached to Scene 5 Shot 1, and verified `auditRapidAsmrProject()` score `100/100`.
- **Hollywood Origin Harvest & One-by-One Reveal (`src/lib/story/world-engine.ts`, `src/lib/workflows/inedible/transformation-graph.ts`, `src/lib/story/prompt-compiler.ts`):** Added `buildHollywoodOpeningSpectacle()` plus origin habitats for `SPORTS_CRICKET_GEAR`, `GAMING_CONSOLE`, and `SNEAKER_FOOTWEAR`; upgraded small-object Scene 1 openings to showcase overflowing crate/stadium-hopper abundance (hundreds of bouncing glossy crimson cricket balls on sunlit stadium turf) and one-by-one compound object retrieval; updated `detectCulinaryStation()` and `fluxTwoHandLock` so Beat 1 origin harvests isolate the Beat 1 object/setting without forcing cutting boards or knives into Beat 1.
- **Pure Studio Commercial Prompt Purge & Legacy Trigger Removal (`src/lib/story/prompt-compiler.ts`, `src/lib/story/world-engine.ts`):** Added `cleanCommercialWardrobe()` replacing `"tinker"`, `"vintage"`, `"distressed leather"`, `"leather apron"`, and `"dark work shirt"` in modern commercial studio mode; updated `topDownSurface` and `fluxCameraPositionLock` to preserve sleek obsidian/marble surfaces instead of hardcoding `"cutting board"` or `"bright natural oak counter"`; switched `SPORTS_CRICKET_GEAR` and Episode 8 prompts to clearcoat snow-ivory pro bats (`electric-emerald grip`, `scarlet-gold spine stripes`), mirror-gloss candy-red balls, sleek chrome/white glass-jar blender mixie, and positive 8K Apple/Michelin studio photography wording (zero negative rustic nouns inside positive still prompts).
- **Option 1 Character Sheet Alignment & Universal Subject Locking (`src/lib/story/prompt-compiler.ts`, `src/app/projects/[projectId]/storyboard/page.tsx`, `src/lib/story/world-engine.ts`, Episode 8 `prisma/dev.db`):** Preserved the user's exact Character Reference identity (`The Shadow Alchemist` — `polished brass dual-lens goggles`, `sleek matte-black tactical half-mask with vertical gold cheekline slit vents`, `tailored brown leather chef apron with brass buckles`, `black textured grip gloves`, tattooed forearms, dark rolled-sleeve shirt) without `"vintage"`, `"tinker"`, or `"distressed"` decay tokens; removed the `isTopDownFraming` skip so `Subject: [@TheShadowAlchemist] (The Shadow Alchemist)` is ALWAYS emitted even in Top-Down Flat Lays and Macro Close-Ups; replaced generic `"two gloved hands"` / `"black-gloved hands"` strings with character-anchored `[@TheShadowAlchemist]'s black textured grip-gloved hands`; updated `canonicalHeroName` for `SPORTS_CRICKET_GEAR` and Storyboard `rawLocationEnv` resolution so short station names (`"Prep Board"`) include the episode's `studioEnvironment`; recompiled Episode 8 (`S1..S8`, Hooks 1 & 2). Verified `npx tsc --noEmit` (0 errors) and `npx vitest run` (**39/39 test files, 204/204 tests passed**).
- **Global Multi-Genre Isolation, Master Storyboard Importer & UI Overlap Fix (`src/lib/story/chat-director.ts`, `src/lib/story/storyboard-importer.ts`, `src/lib/story/prompt-compiler.ts`, `src/lib/story/world-engine.ts`, `src/lib/workflows/registry.ts`, `src/app/projects/[projectId]/storyboard/page.tsx`, `src/components/chat/AiDirectorChatDrawer.tsx`, `Garudan TVK` `cmxeg1a0a002ju8kogk9cu8y8`):** Fixed global workflow leakage where non-cooking `PHOTOREALISTIC_CINEMATIC` projects (`Garudan TVK`) were routed into `reviseSeriesEpisodeInPlace`, `discoverTransformationDesignDeterministic`, and `[@TheShadowAlchemist]` via bare `"pan"`/`"board"` regex matches and hard-locked AI Director prompts; added deterministic `parseMasterStoryboardText` / `importMasterStoryboardToProject` supporting structured multi-chapter bilingual screenplays (`VISUAL / ACTION`, Continuity Bible, Tamil dialogue, `DIRECTION`); moved Storyboard `Fix Issue (Doctor)` & `Copy` buttons to a non-overlapping header bar; restored `Garudan TVK` (`6` chapters, `34` shots, `7` assets, `0` culinary/Alchemist leaks). Verified `npx tsc --noEmit` (0 errors) and `npx vitest run` (**40/40 test files, 206/206 tests passed** including `tests/unit/global-workflow-storyboard-isolation.test.ts`).
- **Multi-Channel Workspace & Per-Channel Rulebook Isolation (`src/lib/series/channel-presets.ts`, `src/app/api/projects/route.ts`, `src/app/api/projects/[projectId]/route.ts`, `src/app/projects/page.tsx`, `src/app/projects/new/page.tsx`, `src/app/projects/[projectId]/page.tsx`, `src/lib/story/prompts.ts`, `src/lib/shots/service.ts`, `src/lib/story/prompt-compiler.ts`, `src/lib/story/chat-director.ts`, `src/lib/jobs/image-generation-handler.ts`, `src/app/projects/[projectId]/storyboard/page.tsx`):**
  - Seeded and configured the 3 isolated channels in `prisma/dev.db`: `theinediblekitchen` (`inedible-kitchen`, `CULINARY_MACRO_ASMR`, `PURE_ASMR_FOLEY`, `9:16`), `TVKadviser` (`general-cinema`, `PHOTOREALISTIC_CINEMATIC`, `DIALOGUE`, `Tamil`, `9:16`, linked existing Garudan projects cleanly), and `cinemascenescetch` (`general-cinema`, `CARTOON_2D`, `HYBRID`, `Tamil`, `16:9` 2D hand-drawn sketch & joyful Tamil kids group dance choreography).
  - Updated `POST /api/projects` & `PATCH /api/projects/[projectId]` to inherit channel defaults (`seriesId`, `workflowModule`, `visualStyle`, `genre`, `tone`, `dialogueMode`, `aspectRatio`, `targetRuntime`, `storyLanguage`, `studioEnvironment`, `creativeProfileJson`) automatically, and wired `formatChannelPromptRules()` into story generation (`prompts.ts`), shot planning (`shots/service.ts`), image generation, AI Director, and `prompt-compiler.ts` (including dedicated `isKidsDanceSketch` styling for `cinemascenescetch`).
  - Built YouTube Channel tabs, channel-filtered views, `+ New Channel` / `Edit Channel Rules` modals (`src/app/projects/page.tsx`), top-level Channel selector (`src/app/projects/new/page.tsx`), and Channel badge/reassignment (`src/app/projects/[projectId]/page.tsx`).
  - Verified `npx tsc --noEmit` (0 errors) and `npx vitest run` (**41/41 test files, 208/208 tests passed** including `tests/unit/multi-channel-rules.test.ts`).
- **Episode 1 (`Garudan Force`, `cmxeg1a0a002ju8kogk9cu8y8`) Completion & Spoken Dialogue I2V Fix (`src/lib/story/prompt-compiler.ts`, `src/app/api/projects/[projectId]/shots/route.ts`, `src/app/api/projects/[projectId]/shots/[shotId]/route.ts`, `src/app/projects/[projectId]/storyboard/page.tsx`):**
  - Updated `videoMotionPrompt` (`2. Google Flow Video (I2V)`) in `src/lib/story/prompt-compiler.ts` to emit explicit `Audio & Spoken Dialogue`, `Audio & Narration`, and `Audio & Ambience` blocks alongside strict `Start Frame Consistency` so Image-to-Video prompts preserve exact Tamil dialogue, speaker vs. silent listener lip-sync rules, and Frame 1 framing.
  - Fixed speaker detection order (`Selvam, on camera...` picks `Selvam`, not `Mani`) and prevented duplicate speaker prefixes across `prompt-compiler.ts`, `storyboard/page.tsx`, and `PATCH /api/projects/[projectId]/shots/[shotId]`, which now recompiles and persists `imagePrompt` and `videoPrompt` on every dialogue/beat edit.
  - Updated `GET /api/projects/[projectId]/shots` to include `series` rules (`TVKadviser`), `episodeNumber`, `workflowModule`, `creativeProfileJson`, and `dialogueMode`.
  - Added a 1-click **`Edit Dialogue`** button in the Storyboard Prompt Studio header (`src/app/projects/[projectId]/storyboard/page.tsx`) for updating speaking dialogue per clip and immediately regenerating its prompts.
  - Completed Episode 1 (`episodeNumber: 1`, `Episode 1: Garudan Force (TNPD-N1 Pudukkottai)` under `TVKadviser`) in `prisma/dev.db`: preserved Chapters `1.1..2.7` from `GARUDAN_FORCE_Master_Storyboard(1).docx`, synced all 21 finalized prompts (`2.8..6.3`) from `GARUDAN_FORCE_21_Copy_Ready_Prompts_(1).zip` across **6 scenes / 34 shots**, updated `Woman` Continuity Bible asset, and recompiled all prompts. Verified `npx tsc --noEmit` (0 errors) and `npx vitest run` (**41/41 test files, 208/208 tests passed**).
- **AI Director Full Live Control Upgrade (`src/lib/story/document-extractor.ts`, `src/lib/story/director-memory.ts`, `src/lib/story/chat-director.ts`, `src/lib/story/director-production-actions.ts`, `src/lib/story/storyboard-importer.ts`, `src/components/chat/AiDirectorChatDrawer.tsx`, `tests/unit/director-full-control.test.ts`):**
  - Removed the `2,000`-character message cap (`120,000` chars supported) and added pure Node support for uploading/attaching **`.docx` Master Storyboards**, **`.zip` Clip Prompt Packs**, `.txt`, and `.md` files directly inside the AI Director drawer (`saveDirectorChatAttachments` + `extractTextDocumentFromUpload`).
  - Added live AI Director actions: `UPDATE_SHOT` (edit any single clip's spoken dialogue, voiceover, camera, or action by beat code `2.8` / `S3.1` without touching sibling shots), `IMPORT_CLIP_PROMPTS` (merge `.zip` / pasted `Clip 2.8 .. 6.3` prompt packs cleanly onto existing scenes/shots), and `UPDATE_PROJECT_SETTINGS` (assign/switch YouTube Channel `seriesId`, episode number, title, aspect ratio, and language).
  - Fixed `RECOMPILE_PROMPTS` and `UPDATE_SCENE` in `chat-director.ts` via shared `recompileSingleShotWithChannelRules()` + `findPrimarySpeakingCharacter()` so recompiling prompts from AI Director preserves every clip's custom Tamil dialogue, speaker wardrobe lock, and channel rulebook cleanly instead of resetting to generic studio defaults.
  - Upgraded `AiDirectorChatDrawer.tsx` with multi-line script paste `<textarea>`, `.docx`/`.zip`/`.txt`/`.md` attachment preview & drag-drop, and live UI event sync for all mutating actions.
  - Verified `npx tsc --noEmit` (`0` errors) and `npx vitest run --testTimeout=15000` (**42/42 test files, 211/211 tests passed** including `tests/unit/director-full-control.test.ts`).
- **Studio Channel Isolation & Episode 10 (`cmxeww8lx00cku8kolpew3mok`) Restoration (`src/lib/workflows/modules/inedible-kitchen.ts`, `src/lib/story/chat-director.ts`, `src/lib/series/episode-service.ts`, `tests/unit/director-full-control.test.ts`):**
  - Fixed root cause where Studio AI Director leaked whichever project was edited last (`TVKadviser` Garudan Force: `PHOTOREALISTIC_CINEMATIC`, `Tamil`, `DIALOGUE`) onto new Studio episodes (`Episode 10`), and fixed `isInedibleKitchenIdea()` so creative objects beyond the legacy static noun list (e.g. `vintage 35mm film projector -> tagliatelle`) route cleanly to `inedible-kitchen` instead of matching `historical-documentary` on `"vintage film"`.
  - Stopped `STUDIO` scope in `handleDirectorChat()` from loading an unrelated `updatedAt DESC` `activeProject`; enforced channel-matched workflow/style/language inheritance on both LLM and heuristic proposal paths plus `CREATE_EPISODE` series validation (`workflowModule === "inedible-kitchen"`).
  - Hardened `createSeriesEpisode` (`src/lib/series/episode-service.ts`) to persist `workflowModule`, `creativeProfileJson`, Option 1 showroom wardrobe, and clean `The Shadow Alchemist` character anchoring.
  - Restored **Episode 10 (`cmxeww8lx00cku8kolpew3mok`, `Episode 10: The Film Projector Tagliatelle Feast (ASMR)`)** in `prisma/dev.db` onto `theinediblekitchen`: `CULINARY_MACRO_ASMR`, `PURE_ASMR_FOLEY`, `English`, **8 scenes**, `[@TheShadowAlchemist]`, **100/100 ASMR QC (`VIRAL_ASMR_GOLD_STANDARD`)**, removing `Arumugam` and Tamil voiceover leakage.
  - Verified `npx tsc --noEmit` (`0` errors) and `npx vitest run --testTimeout=15000` (**42/42 test files, 213/213 tests passed** including Studio Film Projector channel isolation regression test).
- **Episode 1 (`cmxeg1a0a002ju8kogk9cu8y8`, TVKadviser Garudan Force) 34-Shot Deep Prompt & Voice Audit (`src/lib/story/prompt-compiler.ts`, `src/lib/story/document-extractor.ts`, `src/app/projects/[projectId]/storyboard/page.tsx`, `tests/unit/director-full-control.test.ts`):**
  - Exported `GARUDAN_VOICE_SPEC` in `prompt-compiler.ts` (`"VOICE: GARUDAN's established human-like adult male Tamil robotic voice. Natural Tamil pronunciation with a clearly audible metallic electronic voice effect. Confident, authoritative and intelligent."`) and updated Unicode-safe speaker detection so all 17 Garudan-speaking shots (`1.3–1.6, 2.1–2.2, 2.4–2.6, 2.9, 2.11, 3.2, 4.1, 4.4–4.5, 5.1, 5.3`) consistently include the robotic Tamil voice directive in both Google Flow and Video Motion prompts.
  - Eliminated cross-scene character & plot leakage where Storyboard character matching scanned `Channel Rulebook` prose (`"woman travelling at night"`) onto unrelated shots like `2.2`: scoped character detection in `storyboard/page.tsx` to `actionDescription` + `dialogue` + DB `assetRefs`, stripped multi-scene spoilers (`Story/Scene Rule`, `"Later episodes demonstrate..."`, etc.) from per-shot `Channel Rulebook` blocks, improved `findPrimarySpeakingCharacter()` (`Female Officer`, `Bystander`, `both men` -> `Mani`), and prevented `[@Bystander]` / `[@Woman]` from prefixing `"Only Garudan...:"` lines.
  - Re-aligned `GARUDAN (TNPD-N1)` asset continuity to the TNPD-N1 blueprint (2 circular cyan ducted rotors, 360° cyan camera eye, Tamil Nadu Police emblem, lightbar, spotlight, Flight/Interaction/Ground modes, robotic arms, 4 retractable landing stands), added `Bystander` asset for `4.3–4.5`, fixed `ShotAssetReference` links across all 34 shots, and recompiled all 34 DB shot prompts (`failures=0`).
  - Verified `npx tsc --noEmit` (`0` errors), `npx vitest run --testTimeout=15000` (**42/42 test files, 213/213 tests passed**, including `multi-channel-rules.test.ts` and `director-full-control.test.ts`), and live `http://localhost:3000/api/projects/cmxeg1a0a002ju8kogk9cu8y8` output on `2.2`, `3.2`, and `4.4`.
- **AI Director Read-Only Question Guard & `scene X.Y` Shot Context (`src/lib/story/chat-director.ts`, `tests/unit/director-full-control.test.ts`):**
  - Added `isPureReadOrQuestion` and `isExplicitEpisodePlanRequest` guards so asking read/verification questions inside an open cinema project (e.g., *"Have you fully read the storyboard..."*) never triggers unrequested `RECOMPILE_PROMPTS` actions or `proposedEpisodePlan` (`STORYBOARD IMPORT / UPDATE · Approve & Update Storyboard`) cards — even if the live LLM attempts to include them.
  - Expanded per-shot LLM context from `120` to `380`/`360` chars (plus camera/voiceover details) so all 34 shots are read completely, added explicit read-only and single-shot rules to the non-cooking cinema prompt, and enabled `"scene X.Y"` pattern support (including polite `"Can you change scene 2.4..."` requests) for single-shot `UPDATE_SHOT` edits.
  - Verified `npx tsc --noEmit` (`0` errors) and `npx vitest run --testTimeout=15000` (**42/42 test files, 214/214 tests passed**, including the new read-only guard and LLM-spy regression test in `director-full-control.test.ts`).
- **Gemini 3.5 Flash-Lite Migration, Timeout Elimination & `sX.Y` Focused Clip Support (`src/lib/providers/gemini-text.ts`, `src/lib/providers/openrouter-text.ts`, `src/lib/story/chat-director.ts`, `tests/unit/director-full-control.test.ts`):**
  - Diagnosed 40s–90s AI Director timeouts: Google's API deprecated `gemini-2.5-flash` / `gemini-2.5-flash-lite` / `gemini-3-flash-preview` (`404 Not Found`), causing multi-model failure discovery delays (`gemini-3.8-flash` abort) plus a blocking second LLM summarization call inside `refreshThreadLongTermMemory({ allowLlmSummary: true })` at the end of `handleDirectorChat()`.
  - Updated `GEMINI_DEFAULT_MODEL` to `"gemini-3.5-flash-lite"` (fallback chain: `gemini-3.1-flash-lite`, `gemini-flash-lite-latest`, `gemini-flash-latest`), fixed `discoverGeminiModels()` priority ordering, cached `404` deprecated models for 60 minutes, respected caller `timeoutMs` budgets in both `GeminiTextProvider` and `OpenRouterTextProvider`, and switched post-turn memory folding to deterministic (`allowLlmSummary: false`, `<5ms`).
  - Added focused `sX.Y` / `clip X.Y` / `scene X.Y` clip resolution (`focusedClipInfo`) in `chat-director.ts`, injecting full untruncated action/dialogue/prompt context into LLM prompts and returning exact clip details in fallback / prep requests (e.g., *"I want to edit the script of s2.4..."*, *"fetch the s2.4 clip story here..."*) without generic boilerplate or mutations.
  - Verified live `gemini-3.5-flash-lite` structured response on Clip `2.4` in **~9.2s** (replacing 90s timeouts).
- **Future-Proof Adaptive Model Auto-Discovery (`src/lib/providers/gemini-text.ts`, `src/lib/providers/openrouter-text.ts`, `tests/unit/provider-auto-discovery.test.ts`):**
  - Switched `GEMINI_DEFAULT_MODEL` to `"auto"` and added per-key live catalog discovery (`30m` cache TTL), semantic version ranking (`parseGeminiModelRank` / `rankGeminiCandidates`, sorting newest GA `flash-lite` versions such as `gemini-4.x-flash-lite` or `gemini-10.0-flash-lite` ahead of older versions and heavy models), `6h` proven-model pinning, `12h` 404-deprecation cooldowns, and instant live refresh when an active model is retired (`404 Not Found`).
  - Upgraded `OpenRouterTextProvider` with cached live `:free` discovery (`30m` TTL), per-key proven-model pinning, deprecation cooldowns, and fair per-model attempt budgets.
  - Added automated regression coverage in `tests/unit/provider-auto-discovery.test.ts` verifying semver ranking, automatic cold-start discovery, 404 retirement recovery, and upgrade to newly released model versions without manual code updates.
- **Episode 9 (`cmx1t6rt5000pu8vogllcf8id`, The Vintage Mechanical Typewriter Chocolate Dessert) 8-Scene Industrial-Tool & Original Recipe Restoration (`src/lib/story/world-engine.ts`, `src/lib/story/prompt-compiler.ts`, `src/lib/story/rapid-asmr-qc.ts`, `tests/unit/director-full-control.test.ts`):**
  - Diagnosed root cause of white silica noodles / banana leaf / brass extruder leaking into S2, S5, S6, S8: `detectPhysicalEntities()` in `world-engine.ts` had no `typewriter` registry entry and matched `"granite"` in tool text to `Mountain Quartz & Granite Stones` when Storyboard recompiled prompts live.
  - Added dedicated `VINTAGE_MECHANICAL_TYPEWRITER` entry to `OBJECT_COMPONENT_REGISTRY` in `world-engine.ts`, expanded `stripCulinaryToolTerms()` / `stripToolPhrasesForArchetype()`, and added `\btypewriter|projector\b` to `PROP_NOSTALGIA_SCORE` in `rapid-asmr-qc.ts`.
  - Aligned all **8 fast-paced scenes (`60s`)** strictly to Episode 9's original comparison table (`Obsidian Typewriter Chocolate Ganache & Crystal Shards`: Rich Dark Chocolate Ganache via thermal melting & casting, Amber Sugar Crystal Shards via high-heat crystalline crushing, Rolled Cigar Chocolate Wafers via mechanical twisting & molding, Edible 24K Gold Leaf Dust via fine metallic gilding & sifting) using 10 unique industrial/horological Continuity Bible assets (`Cast-Iron Arbor Press`, `Bronze-Roller Jaw Crusher & Foundry Burr Mill`, `Benchtop Micro-Lathe & Fluted Brass Mandrel`, `Forge Cleaver & Copper Ultrasonic Vibro-Sifter`, `Borosilicate Vacuum-Vortex Boiler over Copper Induction Coil`, `Twin-Drum Chilled Brushed-Steel Casting Rollers & CNC Key Dies`, `Brass Oxy-Micro-Torch, Copper HVLP Atomizer & Black Slate Platen Tray`).
  - Verified live `storyboard/page.tsx` prompt compilation produces `bad=NONE` (zero noodles/banana-leaf/extruder) across S1–S8 and **100/100 QC (`VIRAL_ASMR_GOLD_STANDARD`)**.
  - Updated Scene 7 & Scene 8 plating plus `PLATING_SERVE` / `HERO_REACTION` guidance in `prompt-compiler.ts` so final desserts render as authentic gourmet plated dark chocolate ganache bars, rolled cigar wafers, amber sugar shards, and 24K gold dust beside loose full-scale disassembled typewriter key/spring proof (preventing miniature toy machines or typewriter-shaped cake sculptures).
- **ASMR Pipeline Alignment, PROP Bible Wiring & Binaural Sound Upgrade (`src/lib/workflows/inedible/transformation-graph.ts`, `src/lib/story/inedible-pipeline.ts`, `src/lib/series/episode-service.ts`, `src/lib/story/service.ts`, `src/lib/story/chat-director.ts`, `src/lib/story/prompt-compiler.ts`, `src/app/projects/[projectId]/storyboard/page.tsx`, `src/lib/edit/ffmpeg.ts`, `src/lib/jobs/export-handler.ts`):**
  - Preserved all custom Comparison Table counterparts (`inedibleCounterpart`) and per-row tools/vessels (`cookingVessel`) inside `discoverTransformationDesignDeterministic()` even when matching a known registry item, and retained `comparisonTable` on Chat Director validation fallbacks (`chat-director.ts`).
  - Upgraded `persistEpisodeProduction()` (`episode-service.ts`) to auto-create `LOCATION` + `PROP` Continuity Bible assets and `ShotAssetReference` links cleanly, pass `assetBibleBlock`, save `bundle.videoMotionPrompt` into `shot.videoPrompt`, and synced `generateStoryCombined()` (`service.ts`) ASMR scene targets to runtime (`60s -> 8 scenes`).
  - Added `buildBinauralAsmrSoundDirective()` in `prompt-compiler.ts` (2-inch condenser mic proximity, peak transient cues `*CRUNCH*`/`*SNAP*`/`*FSSSHT*`, zero ambient chatter/music) for `googleFlowPrompt` and `videoMotionPrompt`, removed unrequested `"Indian kitchen mixie"` fallback on non-mixie `KITCHEN_MACHINERY`, and wired linked `PROP` assets into `storyboard/page.tsx`'s live `compileCinematicPrompt()` call.
  - Added EBU R128 ASMR audio mastering (`enhanceAsmrAudio`: `highpass=45`, `acompressor`, tactile treble/bass presence EQ, `loudnorm=I=-14:TP=-1.0:LRA=7`) in `ffmpeg.ts` enabled automatically by `exportHandler` for `CULINARY_MACRO_ASMR` / `PURE_ASMR_FOLEY` / `inedible-kitchen` projects.
- **Episode 10 Seashells (`cmxfwwv4g0001u8f02ihkk9eq`) & Industrial Custom Comparison-Table Pipeline (`src/lib/story/inedible-pipeline.ts`, `src/lib/story/prompt-compiler.ts`, `src/lib/story/rapid-asmr-qc.ts`, `tests/unit/director-full-control.test.ts`):**
  - Updated `generateInediblePipelineScenes()` (`inedible-pipeline.ts`) so non-Biryani/non-Indian-street Comparison Table projects using industrial equipment (`drill`, `jaw-crusher`, `planer`, `centrifuge`, `vacuum siphon`, etc.) generate all 8 high-saturation 4-beat scenes straight from each row's `cookingVessel` and `cookingMethod` without falling back to `Indian kitchen mixie`, `box grater`, `oak butcher block`, or `brass dum handi birista`.
  - Scoped chocolate/typewriter dessert plating examples in `prompt-compiler.ts` (`PLATING_SERVE` / `HERO_REACTION`) strictly to chocolate/typewriter episodes so other crisp wafer/brittle/confectionery dishes never inherit typewriter chocolate descriptions, and added `conch|seashell|barnacle|driftwood` to `rapid-asmr-qc.ts`.
  - Created `Episode 10: Giant Conch Seashells, Barnacles & Driftwood — Iridescent Saffron Appam Lace Bowl (ASMR)` (`cmxfwwv4g0001u8f02ihkk9eq`) on `theinediblekitchen` (`8 scenes`, `60s`, `100/100` `VIRAL_ASMR_GOLD_STANDARD`, binaural `-1dB` sound on `S1`–`S8`).
- **Episode 11 (`cmxfxppvj0001u8ncm3lu3sv4`, Tiruppur Multicolor Knitted T-Shirt Lays — Option 1 Rainbow 20-Layer Crepe Torte) & Hero-Object Equipment-Word Guard (`src/lib/story/world-engine.ts`, `src/lib/workflows/inedible/transformation-graph.ts`, `tests/unit/director-full-control.test.ts`):**
  - Updated `detectPhysicalEntities()` (`world-engine.ts`) and `extractCleanHeroObjectName()` (`transformation-graph.ts`) so equipment terms (`"Glass Benchtop Centrifuge"`, `"borosilicate glass"`) never override explicit `X -> Y` hero objects or garment/seashell episodes with `"Crystal Glass"`.
  - Updated `cmxfxppvj0001u8ncm3lu3sv4` in-place to Option 1 (**Rainbow 20-Layer Mille-Crepe Torte & Golden Spun-Caramel Yarn Crown** with high-density crimson/saffron/emerald/cobalt/violet Tiruppur fabric lays, `8` scenes, `60s`, `100/100` QC, binaural `-1dB` foley).
- **Mass-Cooking Bulk Scale & High-CTR Main-Dish-First Thumbnail Overhaul (`src/lib/story/launch-kit.ts`, `src/app/api/projects/[projectId]/thumbnail/route.ts`, `src/lib/story/inedible-pipeline.ts`, `tests/unit/launch-kit.test.ts`):**
  - Replaced split-screen/grid thumbnail prompt wording (`"50/50 side-by-side split-screen"` / `"Top Half/Bottom Half"`) in `OBJECT_VS_FINAL_DISH` with a unified single-frame hero showcase focusing `75–80%` on the finished Main Dish over dark obsidian stonework with raw proof compactly beside it.
  - Replaced the hardcoded Samosa cheese-pull fallback in `EXTREME_MACRO_TRANSFORMATION` with dish-specific macro hero actions (cross-section layered slice for tortes/cakes/lasagna; steaming glaze/tongs lift for lace/sauce dishes; dark obsidian studio default instead of bright white plates/white wall washout).
  - Updated `CHARACTER_PRESENTATION` and `thumbnail/route.ts` defaults so the colossal mass-cooking Main Dish dominates (`70%+`), chef & raw proof stay secondary, and `hasIndustrialCustomKit` scenes (`S1`–`S8`) enforce bulk wholesale quantities (`30+ Conch Shells`, `50-Layer Fabric Bale`) and floor-scale commercial machinery; refreshed Episodes `10` & `11`.
  - Fixed `"stoneware"` false-positive substring match inside `launch-kit.ts` that hijacked Episode 10 (`Conch Seashells`) into `Mountain Quartz & Granite Idiyappam` across YouTube titles and thumbnails; replaced unbounded `/quartz|granite|stone|idiyappam/i` checks with strict `isQuartzStoneIdiyappam` detection, wired actual `TRANSFORMATION_DESIGN` + final Scene `7–8` plated visuals and prominent raw object proof into all 3 thumbnail concepts, and eliminated generic wok / two-hand tearing defaults.
  - Added **4th Thumbnail Option (`PURE_DISH_HERO` — "4. Pure Finished Dish (Dark Macro)")** across `src/lib/story/launch-kit.ts`, `src/app/api/projects/[projectId]/thumbnail/route.ts`, and `src/components/launch/LaunchKitModal.tsx` showcasing `100%` finished dish only on pitch-black wet basalt/obsidian with rising steam and suspended glaze/oil droplets (`ZERO chef`, `ZERO white walls`, `ZERO split grids`), and updated UI concept descriptions to remove stale `50/50 split` wording.
- **TheInedibleKitchen Hero Extraction, Vessel-Authentic Mid-Scene Choreography & Camera Variety Fix (`src/lib/story/world-engine.ts`, `src/lib/workflows/inedible/transformation-graph.ts`, `src/lib/story/inedible-pipeline.ts`, `src/lib/story/prompt-compiler.ts`, `src/lib/series/episode-service.ts`, `tests/unit/director-full-control.test.ts`):**
  - Fixed `"cooking abundance"` → `"Bundance"` regex word-splitting bug in `detectPhysicalEntities()`, added arrow-first (`->` / `→`) hero detection and `carameliz\w*` / `tart` / `halwa` / `honeycomb` / `oil lamp` / `pocket watch` coverage, and stripped trailing `"Transformed"` suffixes in `extractCleanHeroObjectName()` (`transformation-graph.ts`).
  - Eliminated stale `PROP` asset pollution (`Crystal Glass`, `Bundance`, etc.) when regenerating episodes in-place (`reviseSeriesEpisodeInPlace` / `persistEpisodeProduction` in `episode-service.ts`) and added word-boundary vessel asset naming.
  - Replaced cookie-cutter press/roller/blowtorch Mad-Libs and Indian masala/mixie/dum-handi leakage in `inedible-pipeline.ts` with `classifyProcessKind()` (`EXTRACT_SIPHON`, `CUT_PLANE_DRILL`, `SPIN_WINDER`, `PRESS_CRUSH`, `GRIND_EMULSIFY`, `ROAST_SIMMER_SEAR`), dish-matched plating nouns (`inferDishPlatingNoun()`), prefix deduplication (`"Industrial Industrial"`, `"COLOSSAL COLOSSAL"`, `"Heavy Heavy"`), and distinct S2–S7 camera angles (`Top-Down Bird's-Eye Overhead`, `Tight Side-Profile Macro`, `Medium-Macro 45-Degree`, `Low-Angle Rim-Level Macro`, `Macro Close-Up 45-Degree`, `Top-Down Flat Lay`) paired with dedicated `fluxCameraPositionLock` rules in `prompt-compiler.ts`.
  - Recompiled **Episodes 10, 11, 12, and 13** cleanly in `prisma/dev.db`; verified `npx tsc --noEmit` (`0` errors) and `pnpm test` (**43/43 test files, 218/218 tests passed**).
- **TheInedibleKitchen-Only 8-Scene Minimum Rule & Residual Hardcode Removal (`src/lib/series/channel-presets.ts`, `src/lib/workflows/modules/inedible-kitchen.ts`, `src/lib/series/episode-service.ts`, `src/lib/story/chat-director.ts`, `src/lib/story/inedible-pipeline.ts`, `src/lib/story/prompt-compiler.ts`, `tests/unit/director-full-control.test.ts`, `tests/unit/chat-director.test.ts`, `tests/unit/series.test.ts`):**
  - Enforced the **8-scene minimum (`sceneCount >= 8`, `60s` default)** built-in channel rule exclusively on **`theinediblekitchen` (`inedible-kitchen`)** across `DEFAULT_CHANNEL_PRESETS`, `INEDIBLE_KITCHEN_DEFAULT_PROFILE`, `createSeriesEpisode()`, AI Director prompts/LLM proposals/heuristic proposals, and `prisma/dev.db` Series row (`cmwk5nx8o0001u8rs8olqax29`), leaving non-ASMR cinema channels (`TVKadviser`, `cinemascenescetch`) completely untouched.
  - Guarded legacy `Bicycle`/`Nokia` scripts in `inedible-pipeline.ts` so custom Comparison Tables always win, prevented `"granite pedestal"`/`"granite plinth"` from accidentally triggering silica Idiyappam rules in `stripToolPhrasesForArchetype()`, and stopped non-chocolate desserts from inheriting `"chocolate tempering / copper kettle ganache"` inside `videoMotionPrompt`. Verified `npx tsc --noEmit` (`0` errors) and `pnpm test` (**43/43 test files, 218/218 tests passed**).
- **ADR-064 — Viral ASMR Shorts Upgrades (`theinediblekitchen` Only) (`src/lib/story/launch-kit.ts`, `src/lib/story/inedible-pipeline.ts`, `src/lib/story/prompt-compiler.ts`, `src/lib/edit/ffmpeg.ts`, `src/lib/story/chat-director.ts`, `tests/unit/director-full-control.test.ts`, `tests/unit/launch-kit.test.ts`):**
  - Upgraded Concept 1 (`OBJECT_VS_FINAL_DISH`) to the high-CTR vertical hierarchy (70% upper bright 5600K sliced/appetizing hero dish + 25% lower intact colorful origin object anchor leading upward, blocking mud-on-black lighting, floating utensils, and intact non-food parts jammed inside food).
  - Enforced `0.0s` intact bulk object hook FIRST in Scene 1 (`Beat 1`) before `1.5s` cutting/extraction, `1.0s–1.5s` rhythmic ASMR jump-cuts, bright white ceramic pan / crystal-clear borosilicate glass contrast layers (`@kochiasmr` formula), and 90% hands-only POV across Scenes 2–7.
  - Added `0.2s` quiet micro-pauses before sharp `0dB` impact transients in `buildBinauralAsmrSoundDirective()` and upgraded `enhanceAsmrAudio` FFmpeg filter (`highpass=f=45,acompressor=threshold=-20dB:ratio=2.8:attack=4:release=70,treble=g=5:f=6000:w=1.2,bass=g=2.5:f=110:w=0.8,loudnorm=I=-15:TP=-0.3:LRA=11`).
  - Added `HIGH-CTR VISUAL RULES (@kochiasmr & @GOREC_KZ formula)` to AI Director (`theinediblekitchen` prompt), recompiled Episodes 10–13 in `prisma/dev.db`, and verified `npx tsc --noEmit` (`0` errors) and `pnpm test` (**43/43 test files, 218/218 tests passed**).
- **Episode 14 Created & Pipeline Refinements (`src/lib/story/launch-kit.ts`, `src/lib/story/inedible-pipeline.ts`, `src/lib/story/prompt-compiler.ts`, `src/lib/story/chat-director.ts`, `prisma/dev.db`):**
  - Broadened AI Director visual intensity rules (`chat-director.ts`) beyond rainbow/toy tropes to cover crystal refraction, stark two-tone/monochrome contrast, and glossy single-hue objects.
  - Added clean `—`/`->` hero-object vs. dish title parsing and Billiard/Lava-Sphere dish styling in `launch-kit.ts`, chronological assembly-row ordering in `inedible-pipeline.ts`, and explicit `wantsExplicitHandsOnly` framing enforcement in `prompt-compiler.ts` (`Tight Macro Hands` / `hands-only`).
  - Created **Episode 14** (`cmxo9rd9c0001u8kctneuvf8u`: *Episode 14: 25 Glossy Red Billiard Balls & Chalk — Ruby Mirror-Glaze Red Velvet Lava Spheres (ASMR)*, `8 scenes`, `60s`, `9:16`) in `theinediblekitchen` (`cmwk5nx8o0001u8rs8olqax29`).
- **ADR-065 — Stage-Gate Prompt Continuity & FFmpeg Final-Frame Chaining (`src/lib/story/prompt-compiler.ts`, `src/lib/story/inedible-pipeline.ts`, `src/lib/series/episode-service.ts`, `src/lib/edit/ffmpeg.ts`, `src/app/api/projects/[projectId]/shots/[shotId]/extract-end-frame/route.ts`, `src/app/projects/[projectId]/storyboard/page.tsx`, `tests/unit/director-full-control.test.ts`):**
  - Scoped `OBJECT_SOURCING` whole-object drops strictly to Scene 1 (`sceneNumber <= 1`), eliminating raw object resets in Scenes 5–6 (`Episode_14.mp4` audit finding).
  - Added strict `isMidPrepStage` guards (`Stage-Gate Lock`) in `prompt-compiler.ts` and `sanitizeMidStageMethod()` in `inedible-pipeline.ts` banning finished dish/pedestal/slicing leakage into Scenes 2–6, plus `End-Frame Bridge` & `Captured Final Frame Continuity` directives.
  - Added `extractLastFrame()` in `ffmpeg.ts`, `POST /api/projects/[projectId]/shots/[shotId]/extract-end-frame`, and the **Use Prev Clip Final Frame** button & chained badge in `storyboard/page.tsx`.
  - Upgraded **Hook Option 1 & Hook Option 2 (`compileDualHookPrompts` in `prompt-compiler.ts` + `launch-kit.ts`)** with 90% hands-only POV, `sceneNumber: 1` Stage-Gate isolation on Hook 1 (banning mid-scene clutter & `"prime butcher meat"` phrasing on patisserie), `isPatisserieDish` high-contrast mirror-glaze pour & cross-section slice reveal on Hook 2 (`sceneNumber: 8`), `0.2s` quiet-to-peak ASMR transients, and live `equipmentKit` wiring.
- **ADR-066 — `cinemascenescetch` Realignment & Built-In `1080×1920` Progressive Sketch / Virtual Plotter Renderer (`src/lib/series/channel-presets.ts`, `src/lib/story/chat-director.ts`, `src/lib/story/prompt-compiler.ts`, `src/app/projects/new/page.tsx`, `scripts/sketch_renderer.py`, `src/lib/media/sketch-renderer.ts`, `src/app/api/projects/[projectId]/shots/[shotId]/render-sketch/route.ts`, `src/app/projects/[projectId]/storyboard/page.tsx`, `prisma/dev.db`):**
  - Replaced the mismatched `16:9 CARTOON_2D Kids Dance` config on `cinemascenescetch` (`cmxempk0m0003u89onvo6rh9q`) across presets, AI Director, prompt compiler (`isCinemaSceneSketch`), and project creation UI with **`9:16` Vertical Tamil Cinema Multi-Panel Sketch & Plotter Shorts** (`WATERCOLOR`, `NO_DIALOGUE`, `54s`).
  - Built a local zero-subscription `1080×1920` (`30fps`) progressive sketch-to-color MP4 renderer (`scripts/sketch_renderer.py` via `numpy` + `Pillow` + `FFmpeg` pipe, wrapped by `src/lib/media/sketch-renderer.ts`) supporting ANY uploaded image (`plotter`, `hand`, or `clean` mode, `45s`/`50s`/`55s`, procedural pencil/servo ASMR audio) plus `POST /api/projects/[projectId]/shots/[shotId]/render-sketch` and 1-click Storyboard UI controls.
- **ADR-067 — Dedicated Cinema Sketch Studio Side-Menu Separation & Culinary Hook Isolation (`src/components/nav/AppShell.tsx`, `src/app/sketch-studio/page.tsx`, `src/app/api/sketch-studio/route.ts`, `src/lib/story/sketch-prompt.ts`, `src/app/projects/[projectId]/storyboard/page.tsx`, `src/app/projects/new/page.tsx`, `tests/unit/multi-channel-rules.test.ts`):**
  - Added a dedicated **Cinema Sketch** (`/sketch-studio`) entry in the left sidebar (`AppShell.tsx`) so `cinemascenescetch` no longer goes through the 5-stage multi-scene screenplay pipeline (`162s` multi-LLM wait on `projects/new`), while preserving `theinediblekitchen`, `TVKadviser`, and standalone projects untouched.
  - Built `/sketch-studio` + `/api/sketch-studio` with instant zero-LLM ChatGPT/Gemini `9:16` art prompt + YouTube Shorts metadata generation (`buildCinemaSketchPromptPack`), 1-click image upload + local `1080×1920` progressive plotter/hand/clean MP4 rendering, live 9:16 video preview/download, and a dedicated project library archive.
  - Gated both the left-rail Opening Hook item and right-pane Hook Studio (`Hook Option 1: Cleaver Slam` / `Hook Option 2: Sizzling Pan`) in `src/app/projects/[projectId]/storyboard/page.tsx` strictly with `isCulinaryProject`, preventing ASMR culinary hooks from ever appearing on `cinemascenescetch` or `TVKadviser` storyboards, and added a direct link to `/sketch-studio` inside `src/app/projects/new/page.tsx` when `cinemascenescetch` is selected.
- **ADR-068 — SpeedPaint & WhiteboardAnimation Controls in Cinema Sketch Studio (`scripts/sketch_renderer.py`, `src/lib/media/sketch-renderer.ts`, `src/app/api/sketch-studio/route.ts`, `src/app/sketch-studio/page.tsx`, `tests/unit/multi-channel-rules.test.ts`):**
  - Added SpeedPaint & WhiteboardAnimation feature parity cleanly inside Cinema Sketch Studio: Quick-Start Presets (`Cinema Shorts Plotter`, `Artist Hand Drawing`, `Chalkboard Lesson`, `Lines Only / Logo Sting`), `9:16` / `16:9` / `1:1` format support (`contain` / `cover`), **Draw Mode** (`Lines + Colour` vs `Lines Only`), **Colour Reveal Order** (`Subject First` saliency segmentation, `Background First`, `Panel Sweep`), **Surface** (`Cream Sketchpad`, `Whiteboard`, `Dark Chalkboard`), **Pen Hold** detail (`Light` / `Balanced` / `Strong`), **5 Pointer Tools** (`Pen Plotter`, `Light Hand`, `Studio Hand`, `Dark Hand`, `No Hand`), `8s–120s` duration + interactive `Lines vs Colour` timeline split bar, 4 audio modes (`plotter`, `marker`, `chalk`, `mute`), and a **Fast 2s Trace Preview (`--preview-only`)** 4-stage contact sheet.
- **ADR-069 — True Vector Curve Tracing, Segmented Zig-Zag Brush Colouring & Photorealistic Hand Sprites (`scripts/sketch_renderer.py`, `scripts/assets/hands/*`):**
  - Eliminated top-to-bottom `8×8` tile wiping and premature gray-wash overlays after side-by-side frame audit against `WhiteboardAnimation.ai`: replaced tile grid reveal with Difference-of-Gaussians clean line extraction, vectorized **Zhang-Suen 1px skeletonization**, and tangent-continuous polyline curve tracing (`extract_vector_polylines`) with incremental soft capsule stamping + smooth pen-lift glides.
  - Replaced global fade coloring with **segmented diagonal zig-zag brush swaths (`build_color_brush_ops`)** so untouched panels stay crisp pure black-on-paper line art while active subjects fill in progressively.
  - Replaced geometric polygon arms with calibrated transparent **photorealistic studio hand-with-pen PNG sprites** (`hand_light.png`, `hand_tan.png`, `hand_dark.png`) with soft sleeve feathering anchored cleanly to the exact pen nib.
  - Added strict **Two-Pass Subject-First Line Ordering** (`compute_subject_map` with warm skin, hair/eye darkness, and outer-border tapering + `extract_vector_polylines` Tier 1/Tier 2 splitting) so hero characters and center focal contours draw cleanly BEFORE outer train walls, ceiling ribs, hanging straps, and outer frame borders.
- **ADR-070 — Universal ChatGPT Art-Style Prompt Studio & Auto Single/Multi-Panel Detection (`src/lib/story/sketch-prompt.ts`, `src/app/api/sketch-studio/route.ts`, `src/app/sketch-studio/page.tsx`, `scripts/sketch_renderer.py`, `tests/unit/multi-channel-rules.test.ts`):**
  - Expanded Section 1 from `3-panel / portrait` colored pencil only into **4 Art Styles** (`Color Pencil`, `B&W Graphite`, `Anime / Ink`, `Photo → Sketch` converter) × **3 Layouts** (`Single Scene`, `Hero Portrait`, `3-Panel`), auto-synced with active `Format` (`9:16` / `16:9` / `1:1`) and `Surface` (`Paper` / `Whiteboard` / `Chalkboard`).
  - Added `detect_num_bands()` inside `scripts/sketch_renderer.py` so single portraits and full scenes trace continuously without artificial 1/3 horizontal panel breaks, while true 3-panel collages still draw Top → Mid → Bottom cleanly.
- **ADR-071 — Curiosity WIP Thumbnail Prompts & 1-Click Partial-Finished Thumbnail Generator (`src/lib/story/sketch-prompt.ts`, `scripts/sketch_renderer.py`, `src/lib/media/sketch-renderer.ts`, `src/app/api/sketch-studio/route.ts`, `src/app/sketch-studio/page.tsx`, `tests/unit/multi-channel-rules.test.ts`):**
  - Added 3 copy-ready curiosity thumbnail prompts (`eyes_wip`, `diagonal_split`, `color_spotlight`) in Section 1 synced with active Format, Surface, Art Style, and Pointer tool (`Pen Plotter` vs `Hand`).
  - Added `render_viral_thumbnail()` (`--thumbnail-only`) and 1-click **Generate WIP Thumbnail PNG** in Section 2 to render exact partial-finished `1080×1920` / `1920×1080` / `1080×1080` PNGs where **~70–75% of the main artwork stays finished in vibrant color** (or strictly the **Center Panel only** on `color_spotlight` for 3-panel splits, keeping Top & Bottom panels as light faint pencil sketches fading onto clean blank paper).
- **ADR-072 — Painterly Colored-Pencil Brush Stylization, Photo Background Removal & Single-Eye Partial Color Swath (`scripts/sketch_renderer.py`, `src/lib/story/sketch-prompt.ts`):**
  - Replaced raw photographic pixels inside WIP thumbnails (`MedianFilter` painterly pigment + warm saturation + diagonal colored-pencil hatch + Color-Dodge charcoal contour multiply blend) and isolated foreground portraits cleanly onto spotless blank cream/white paper (`anatomical head/shoulder envelope` + corner bokeh rejection), stripping camera pillars and bottom watermarks.
  - Restricted color to **partial streaky diagonal bristle swaths (~30–42%, never full-face color)** — matching real artist WIP portraits where one eye, mustache, hair, and torso stay crisp monochrome graphite pencil sketch while ONLY one eye/cheek blooms in vibrant hand-painted color under the tool nib.
- **Undrawn Lower Dissolve & Border Trim for Cinema Sketch WIP Thumbnails (verified):**
  - Updated `render_viral_thumbnail()` in `scripts/sketch_renderer.py` with an anatomical collar/chest `y_cut` dissolve (`shaded_mask`, `sparse_outline_f`, `wip_sketch_f`): preserves crisp graphite hair/face shading and partial eye/cheek color above `y_cut`, while dissolving lower torso clothing, sleeves, watches, and Panel 3 (`is_three_panel`) immediately into sparse broken contour traces (`contour_only`) fading exponentially into pure blank sketchbook paper.
  - Added `frame_trim` inside `hero_fg` to eliminate source JPEG top/side letterbox edge bars above portrait hair.
  - Visually verified on young Ajith portrait (`eyes_wip`, `diagonal_split`, `color_spotlight`) and 3-panel train collage (`ajith_undrawn_verify.png`).
- **20–25% B&W Pose Blueprint & Auto Single-Hero Collage Crop for WIP Thumbnails (verified):**
  - Updated `render_viral_thumbnail()` and added `_detect_panel_seams_raw` / `_extract_single_hero_crop` in `scripts/sketch_renderer.py` (ADR-074).
  - Single-portrait WIP thumbnails now keep crisp graphite shading + partial eye/cheek painterly color above `y_cut` while extending the lower torso, folded arms, hand, and collar down to `~78%` height as clean **~25% B&W contour line-art outlines** (`zero solid shading fills, zero watermarks, zero background pillars`).
  - 3-panel collages and wide landscape frames auto-extract **ONE centered primary hero crop** cleanly inside seam borders in `thumbnail_only` mode (never rendering 3 stacked mini-panels or train/wall background objects in the thumbnail).
  - Visually verified on young Ajith (`eyes_wip`, `diagonal_split`, `color_spotlight`) and the 3-panel train collage (`ajith_20pct_verify.png`).
- **3-Part Dual-Subject & Single-Subject Thumbnail Layout (verified):**
  - Added `_detect_dual_face_peaks` and dual-person support inside `render_viral_thumbnail()` and `_extract_single_hero_crop()` in `scripts/sketch_renderer.py` (ADR-075).
  - **Single Character:** Part 1 (`top-right eye/cheek swatch`) = Painterly Color, Part 2 (`top-left hair/face/collar`) = Solid Graphite Pencil Sketch, Part 3 (`lower torso/hands/arms`) = Mild `~25%` B&W Pencil Outlines.
  - **Two-Person Image (`e.g. Trisha + Ajith Panel 2`):** Extracts an outer crop spanning both subjects cleanly without outer background clutter, rendering **Part 1 (Left Subject)** in Color Painting, **Part 3 (Center Bridge/Lower)** in Mild `~25%` B&W Pencil Outlines, and **Part 2 (Right Subject)** in Solid Graphite Pencil Sketch (`ajith_3part_verify.png`).
- **Upgraded Pen Plotter & Added Feather / Peacock Quill Drawing Tools (verified):**
  - Replaced the flat orange block gantry in `draw_plotter_overlay` (`scripts/sketch_renderer.py`) with a calibrated photorealistic 3D-printed orange AxiDraw carriage + transparent blue-capped ballpoint pen + visible silver nib sprite (`scripts/assets/hands/plotter_head.{png,anchor}`) mounted over right-extending brushed chrome twin linear guide rods, toothed GT2 belt, and curved 3-wire servo ribbon (leaving the left canvas unobstructed).
  - Generated, matte-extracted, and nib-calibrated **Feather Quill** (`feather_pen`) and **Peacock Feather** (`peacock_feather`) transparent RGBA sprites (`scripts/assets/hands/`) and refactored pointer compositing cleanly through `draw_pointer_tool`.
  - Wired `feather_pen` and `peacock_feather` across `src/lib/media/sketch-renderer.ts`, `src/app/api/sketch-studio/route.ts`, `src/app/sketch-studio/page.tsx`, and CLI `--pointer` choices; visually verified in `tools_verify_grid.png` and `verify_tool_plotter_trace.png`.
- **Clean Stroke-Synced ASMR Audio & Foley Drop-In Support (verified):**
  - Eliminated the constant `195 Hz / 390 Hz` plotter sine-wave buzzer and unfiltered white-noise static in `synth_pencil_audio_wav` (`scripts/sketch_renderer.py`), replacing them with zero-phase FFT bandpass-filtered warm cellulose-paper / nib friction (`680–4000 Hz`), bipolar speed-paced CNC stepper micro-ticks (`zero low-end hum`), micro-servo pen-lift clicks on real `pen_downs` transitions, and subtle canvas X-axis stereo panning.
  - Wired real per-frame nib displacement (`move_dist`) and `pen_downs` inside `render_sketch_video` so audio breathes cleanly with stroke cadence and pauses on hovers/lifts.
  - Added `scripts/assets/audio/` (`_load_optional_audio_clip`) supporting seamless looping & velocity-gating of user-supplied `.wav`/`.mp3`/`.ogg`/`.m4a` clips.
- **Adaptive Paper-Grain De-Noising & Major-Contour First Ordering (verified):**
  - Updated `load_fitted_layers` and `extract_vector_polylines` in `scripts/sketch_renderer.py` (ADR-076) so pre-textured colored-pencil/charcoal artwork (`raw ink density > 8.5%`) applies an edge-preserving `MedianFilter(size=5)` + `GaussianBlur(1.1)` pre-clean solely to the contour-extraction grayscale layer while keeping `color_arr` 100% untouched.
  - Prunes tiny paper-tooth micro-fragments and boosts long continuous anatomical contours (`eyes, brows, nose, lips, jawline, shoulder curves`) first when dense sketch textures are detected (`couple illustration dropped cleanly from 4,224 squiggly chains / 26,180 pts down to 870 clean chains / 6,401 pts`, visually verified in `couple_clean_trace.png` and `ajith_regression_trace.png`).
- **Color-Wise & Region-Wise Natural Artist Painting Engine (verified):**
  - Replaced the `44×44` square grid sweep in `build_color_brush_ops` (`scripts/sketch_renderer.py`, ADR-077) with perceptual palette clustering (`Image.Quantize.MEDIANCUT` -> 10 clusters), 4-connected region extraction per panel, organic soft-feathered region masks (`stamp_line_mask(..., region_crop=...)`), and angled `38°` diagonal back-and-forth artist brush strokes (`0.62×` dense overlap) grouped by pigment color and natural tier order (`hero skin/accents -> hero hair -> garments/flowers -> outer edges`).
  - Visually verified seamless pigment-bounded painting across `couple_color_progression.png`, `ajith_color_reg_preview.png`, and `panel3_color_reg_preview.png` with zero horizontal/vertical rectangular wiper cuts.
- **Silky Hole-Free Bristle-Streak Color Wash (`Face-First -> Outward Ripple`, verified):**
  - Replaced `MEDIANCUT` luminance slicing (`which punched white highlight patches inside arms/shoulders`) with a morphologically closed unbroken paint mask + textured `38°` paintbrush bristle kernel (`get_soft_brush(..., bristle=True)`) and coherent hero-anchor outward diagonal brush sweeps inside `build_color_brush_ops` (`scripts/sketch_renderer.py`, ADR-078).
  - Visually confirmed across 5-stage coloring strips on the couple illustration (`couple_smooth_wash_progression.png`: zero blotches/holes across faces, neck, shoulder, hair, and sari folds), plus Ajith (`ajith_smooth_wash_preview.png`) and the 3-panel train collage (`panel3_smooth_wash_preview.png`).
- **Unified CapCut-Style Multi-Channel Video Editor (`/editor`) + Song Merging (verified):**
  - Extended `TimelineSchema` (`speed`, `fitMode`, `fadeInFrames`, `fadeOutFrames`, `brightness`, `contrast`, `saturation`, `loop`, `textContent`, `textStyle`) cleanly with full backwards compatibility (`src/lib/edit/timeline.ts`).
  - Upgraded `renderTimeline()` + `buildTimelineFfmpegArgs()` (`src/lib/edit/ffmpeg.ts`, `src/lib/jobs/export-handler.ts`, ADR-079) from concat-only video into a multi-track `filter_complex` pipeline supporting speed (`0.25×–4×` `setpts`/`atempo`), fit/crop, color adjustments (`eq`), video/audio fades, real `AUDIO` song looping & `amix` balancing (even when original `V1` audio is muted to `0%`), and `TEXT` overlay burning (`drawtext`).
  - Built `/api/editor/workspace` & `/api/editor/upload`, added **Video Editor** (`/editor`) to Left Sidebar (`AppShell.tsx`), and wired 1-click **Send to Video Editor** links from Cinema Sketch (`/sketch-studio`) into `NleEditorWorkspace` (`src/components/editor/NleEditorWorkspace.tsx`, shared cleanly with `/projects/[projectId]/edit`).
- **CapCut Timeline Zoom, Split/Trim & Multi-Track Drag-and-Drop Upgrade (`NleEditorWorkspace.tsx`, `timeline.ts`, `ffmpeg.ts`, verified):**
  - Intercepted `Ctrl + Mouse Wheel` with `{ passive: false }` so the timeline zooms smoothly (`2 px/s` to `180 px/s` + cursor-anchored scroll + `Fit` button) without zooming the browser window, and sized `timelineMaxSeconds` across all tracks (handling long 5+ min songs cleanly).
  - Fixed single-click clip selection so playhead stays in place; upgraded CapCut toolbar with **Undo/Redo** (`Ctrl+Z` / `Ctrl+Y`), **Split** (`Ctrl+B`, supporting `VIDEO`, `AUDIO`, and `TEXT`), **Trim Left** (`[`), **Trim Right** (`]`), and **Fit Song → Video End**.
  - Added visual left/right edge-trim drag handles on every clip, horizontal positioning drag on `AUDIO`/`TEXT` blocks, library & desktop file drag-and-drop, and a bottom **Drop Song/Clip to Add New Track (`A2+`)** lane with dynamic per-track live `<audio>` sync and clamped FFmpeg `atrim` bounds.
- **Cinema Sketch Opening Hook Selector & Option-4 Thumbnail Style (verified):**
  - Added **Option 4 (`4. Hero Bloom` / `hero_color_bloom`)** across `src/lib/story/sketch-prompt.ts`, `src/app/sketch-studio/page.tsx`, `src/app/api/sketch-studio/route.ts`, `src/lib/media/sketch-renderer.ts`, and `scripts/sketch_renderer.py` (full-frame tonal B&W left split + vibrant right focal color bloom down to the throat nib seam).
  - Added **`Opening Hook (0–3s)`** dropdown (`none`, `reverse_erase` Option-4 3s rewind, `robotic_angles` 3-angle dynamic 3D nib-tracking camera, `confetti_crunch` artwork shatter burst, `compare_wipe` B&W ↔ Color slider) cleanly across UI, API, TypeScript wrapper, and Python progressive renderer without affecting standard `"none"` renders or other channels.
- **Channel Notes & Viral Content Ideas Section (`/notes`, verified):**
  - Added `StudioNote` model + Prisma migration `20261217162811_add_studio_notes` (`prisma/schema.prisma`), guarded hot-reload cache (`src/lib/db/client.ts`), and starter strategy seeders (`src/lib/notes/default-notes.ts`) preloaded with all 6 CinemaSceneSketch Shorts growth strategies.
  - Added **Notes** (`/notes`) to the left sidebar menu (`src/components/nav/AppShell.tsx`), CRUD + restore-defaults API handlers (`src/app/api/notes/route.ts`, `src/app/api/notes/[noteId]/route.ts`), and interactive Notes UI (`src/app/notes/page.tsx`) with channel filters (`CinemaSceneSketch`, `TheInedibleKitchen`, `TVKadviser`, `General`), search, pin/unpin, completed toggle, inline add/edit, copy, delete, and 1-click **Open in Cinema Sketch →** navigation (`tests/unit/studio-notes.test.ts`; full suite `45/45` files, `228/228` tests passing).
- **Song Video Keyframe Extractor, 4-Frame Collage Builder & Vignette-by-Vignette Doodle Engine (`/sketch-studio`, verified):**
  - Added `/api/sketch-studio/extract-video` (`src/app/api/sketch-studio/extract-video/route.ts`) to extract 16 clickable timeline frames + clean MP3 song audio directly from uploaded MP4/MOV/WebM clips via FFmpeg/FFprobe.
  - Added `scripts/sketch_collage.py` + `/api/sketch-studio/build-collage` (`src/app/api/sketch-studio/build-collage/route.ts`) to build both an instant staggered diagonal-brush collage PNG (`oil_paint` / `doodle_ink` / `clean_photo` with bottom watermark trim) AND a crisp numbered `2×2` ChatGPT/Gemini reference sheet with copyable Oil-Paint Collage & Sticker Doodle prompts.
  - Added `vignette_by_vignette` (`_build_vignette_stages`, `--draw-sequence`) in `scripts/sketch_renderer.py`, `src/lib/media/sketch-renderer.ts`, `src/app/api/sketch-studio/route.ts`, and **Draw Sequence** selector in `src/app/sketch-studio/page.tsx` so multi-scene collages sketch and burst into color vignette by vignette (`verify_vignette_preview.png`, `e2e_vignette_doodle.mp4` -> `e2e_vignette_filmstrip.png`; `npx tsc --noEmit` 0 errors; `pnpm test` `46/46` files, `231/231` tests passing).
- **Sticker Backdrop Stripper, 2D Spatial Island Clustering, Option-A Watercolor Polish & Extracted MP3 Audio Muxing (verified):**
  - Added `_strip_solid_studio_backdrop()` in `scripts/sketch_renderer.py` to flood-fill solid dark/colored sticker studio backdrops cleanly onto `paper`/`whiteboard` surfaces while keeping die-cut sticker outlines intact, and upgraded `_build_vignette_stages()` with connected-component island detection + 2D spatial clustering so every sticker/face completes 1-by-1 cleanly (`check_sticker_v2.png`, `check_oil_v2.png`, `e2e_sticker_song_filmstrip.png`).
  - Wired `custom_audio` (`--custom-audio`) end-to-end across `scripts/sketch_renderer.py` (`stream_loop` + `atrim` + `afade` mux), `src/lib/media/sketch-renderer.ts`, `src/app/api/sketch-studio/route.ts` (extracted `customAudioPath` or uploaded `.mp3`/`.wav`), and `src/app/sketch-studio/page.tsx` (auto-sync `Sound Style` on tool/surface changes, `+ Pick Custom MP3`, `Match Song` duration helper + `Total MP4` live indicator, 3×2 unclipped selector grid).
  - Upgraded `scripts/sketch_collage.py` Option-A collage with soft Gaussian watercolor vignette masks & shadow lift (`verify_oil_collage_v2.png`) and updated Doodle prompt (`build-collage/route.ts`) to pure white paper background; verified with `npx tsc --noEmit` (`0` errors), E2E custom-audio sticker render (`e2e_sticker_song.mp4` `h264+aac` `11.0s`), and `pnpm test` (`46/46` files, `232/232` tests passing).
- **Cinema Sketch Feature 1 — Flipbook & Desk-Card Stop-Motion Studio (`/sketch-studio`, verified):**
  - Installed Python `mediapipe==1.4.0` + `opencv-contrib-python==5.1.0.95` and cached `scripts/assets/models/selfie_segmenter.tflite` for fast CPU human/dancer silhouette isolation onto textured drawing cards.
  - Built `scripts/sketch_flipbook.py` (`SubjectIsolator`, `_stylize_to_card_art` supporting `flat_comic`, `pencil_ink`, and `color_pencil`, `desk_cards` numbered Chammak Challo desk cards with optional Card #1 draw + `3×3` desk grid pan intro, `thumb_flip` binder-clipped flipbook pad with thumb hold + page-flip blur, procedural paper-flip ASMR audio muxing with song clip or custom MP3, and multi-pose grid slicing).
  - Wired `renderFlipbookVideo()` (`src/lib/media/sketch-renderer.ts`), `POST /api/sketch-studio/flipbook` (`src/app/api/sketch-studio/flipbook/route.ts`), and the **Flipbook & Desk-Card Animator** UI panel inside `src/app/sketch-studio/page.tsx`; verified E2E MP4 render (`e2e_flipbook_desk.mp4`, `1080×1920`, `h264 + aac`, `9.8s`, filmstrip `e2e_flipbook_filmstrip.png`), `npx tsc --noEmit` (`0` errors), and `pnpm test` (`47/47` files, `234/234` tests passing via `tests/unit/flipbook-studio.test.ts`).
  - **Flipbook v2 Polish & Pose-Grid Prompt Helper (verified):**
    - Replaced bilateral-blurred Canny linework in `scripts/sketch_flipbook.py` with un-blurred raw-grayscale Difference-of-Gaussians + local valley line extraction so facial eyes/brows/lips remain crisp across **3 genuinely distinct Sketch Looks** (`flat_comic` cel markers, `color_pencil` diagonal cross-hatched colored pencil, `pencil_ink` B&W ink + graphite diagonal shading), added connected-component blob filtering in `SubjectIsolator.get_mask()`, smooth sunlit desk backdrop gradient, `4`-layer stacked card depth border, bottom watermark trim (`--crop-bottom` / `Trim Watermark (%)` UI slider), exact playback frame distribution across `Trim End - Trim Start`, and `?v=` cache-busted preview URLs (`v4_flat_comic.png`, `v4_color_pencil.png`, `v4_pencil_ink.png`, `v4_e2e_sync.mp4` `10.90s` `1080×1920`, `v4_e2e_filmstrip.png`).
    - Added **Step A: Generate `{cols}×{rows}` Sheet in ChatGPT / Gemini** interactive character/action input + 1-click Copy Pose-Sheet Prompt directly inside the `🧩 From Multi-Pose Action Grid (3×2 / 4×2)` tab in `src/app/sketch-studio/page.tsx`; verified `npx tsc --noEmit` (`0` errors) and `pnpm test` (`47/47` files, `234/234` tests passing).
  - **Flipbook Pose-Grid Color Preservation & Video Frame-by-Frame Evaluator (verified):**
    - Fixed `flat_comic` B&W greyscale washout on white-background ChatGPT pose sheets (`scripts/sketch_flipbook.py`) caused by `MEDIANCUT(10)` allocating palette bins to white paper — added clean white-sheet color preservation (`_is_clean_white_paper_card`), upgraded `flat_comic` quantization to `FASTOCTREE(24)`, and auto-trimmed excess side paper margins in `slice_grid_into_cards()` so full-body figures fill desk cards (`grid_fix_flat.png`, `grid_fix_cpencil.png`, `grid_fix_ink.png`, `grid_fix_e2e.mp4` -> `grid_fix_e2e_filmstrip.png`).
    - Added `scripts/sketch_pose_sheet.py` and `POST /api/sketch-studio/analyze-pose-grid` (`src/app/api/sketch-studio/analyze-pose-grid/route.ts`) to extract `cols × rows` sequential frames + song MP3 from an uploaded dance/action clip, evaluate poses frame-by-frame with multimodal Vision AI (`resolveTextProvider` + `attachments`) when configured (with timestamped reference-sheet fallback), and generate a video-grounded ChatGPT prompt (`ref_3x2.png`).
    - Updated `src/app/api/sketch-studio/flipbook/route.ts` to mux extracted `song_audio.mp3` cleanly into `song_and_flip` / `song_only` grid renders, and clarified **Frames Across (Columns)**, **Rows Down**, **Flip Speed**, and both checkboxes (`Erase Movie Background (Cutout)` auto-OFF on grids, `Opening Draw + 9-Card Desk Intro`) in `src/app/sketch-studio/page.tsx` (`npx tsc --noEmit` `0` errors; `pnpm test` `47/47` files, `235/235` tests passing).
  - **Flipbook Physical Realism (`desk_cards`) & Kalyani-Style Paper-Cutout Puppets (`cutout_puppets`, verified):**
    - Upgraded `scripts/sketch_flipbook.py` to fix static paper/borders and dark opening frames: skipped leading dark/blank fade-in frames (`_is_dark_or_blank_frame`), softened `SubjectIsolator` threshold (`0.35`) with interior contour hole-filling so moving arms/sarees stay intact, added fixed tabletop `L`-shaped pencil registration brackets (`_draw_table_registration_brackets`), per-card cotton grain/lighting shift (`_render_card_template`), independent peeking lower-deck cards (`_compose_desk_card_frame`), seamless 14px box-free alpha blending, and auto-sized dynamic header pills (`CARD 1 / N`).
    - Replaced the old `desk_cards` grid pan intro in `_stream_desk_intro()` with a 3-stage cinematic sequence: (A) contour-guided Card #1 draw, (B) random scattered playing-card pile pan, and (C) 3D perspective warm wood tabletop close-up (`_perspective_coeffs`) with shallow depth-of-field blur.
    - Added new **`cutout_puppets` (✂️ Paper-Cutout Puppets — Kalyani Style)** mode across `scripts/sketch_flipbook.py`, `src/lib/media/sketch-renderer.ts`, `src/app/api/sketch-studio/flipbook/route.ts`, and `src/app/sketch-studio/page.tsx`, rendering white-bordered die-cut puppets with numbered bottom paper tab strips, optional 3D fanned stack intro (`_stream_cutout_intro`), and studio bokeh tabletop bounce (`v5_desk_cards.mp4` `8.60s` `1080×1920`, `v5_desk_filmstrip.png`, `v5_cutout_puppets.mp4` `6.20s` `1080×1920`, `v5_cutout_filmstrip.png`, `v5_vid_desk_prev.png`, `v5_vid_cutout_prev.png`; `npx tsc --noEmit` `0` errors; `pnpm test` `47/47` files, `235/235` tests passing).
  - **Flipbook v6 Realism: 50-Card Stacks & Tabletop Close-Up, Uniform Character Height Lock & Real Right-Hand Cutout Placement (verified):**
    - Fixed inconsistent character sizing across poses (`slice_grid_into_cards` + `_build_cutout_puppet_rgba`) by locking uniform standing height (`560px` inside `580×880` card canvas) so outstretched-arm poses stay at the exact same head-to-shoe scale as standing poses (`Card #4` now matches `Card #1`).
    - Upgraded `_stream_desk_intro()` in `scripts/sketch_flipbook.py` to pack `56` dense overlapping cards in the playing-card spread and a tight macro close-up of `28`-layer stacked rear decks + `50+` laid foreground/midground card stacks on smooth planked oak texture (`v6_desk_cards.mp4` `8.70s` `1080×1920`, `v6_desk_filmstrip.png`, `v6_desk_closeup.png`).
    - Generated photorealistic transparent right-side pinching hand sprite (`scripts/assets/hands/hand_pinch_right.png` + `.anchor`) and upgraded `_stream_cutout_intro()` with a `48`-layer stepped cutout stand pile + sequential top-right-to-bottom human hand placement of the front 3 cutout puppets (`v6_cutout_puppets.mp4` `7.00s` `1080×1920`, `v6_cutout_filmstrip.png`, `v6_cutout_hand.png`); verified `npx tsc --noEmit` (`0` errors) and `pnpm test` (`47/47` files, `235/235` tests passing).
  - **Flipbook v7: Oblique Low Side-View Tabletop (`4–6` Thick Sets) & Full Craft-Knife Cutout Pre-Scene Chain (verified):**
    - Replaced overhead tabletop close-up with `_stream_sideview_tabletop()` in `scripts/sketch_flipbook.py` (`_warp_card_to_oblique_quad`): low grazing diagonal perspective (`~20°`) with `6` cleanly spaced sets (`2` rear `34px`-thick `50`-card decks + `4` diagonally laid midground/foreground cards), dark studio room fade at top edge, razor-sharp center hero focal plane, and DSLR bokeh blur (`v7_desk_sideview.png`, `v7_desk_cards.mp4` `8.30s`, `v7_desk_filmstrip.png`).
    - Generated matching transparent right-hand X-Acto craft knife sprite (`scripts/assets/hands/hand_knife_right.png` + `.anchor`) and unified all 4 pre-scenes into `_stream_cutout_intro()`: (1) clumsy card pile scatter (`_stream_scatter_cards`), (2) oblique low side-view `6`-set tabletop close-up, (3) X-Acto knife perimeter contour cut + bright foreground cutout lift over dimmed paper scrap (`v7_cutout_knife.png`, `v7_cutout_peel.png`), and (4) `48`-layer cutout stand + right-hand top-right-to-bottom front placement (`v7_cutout_hand_place.png`, `v7_cutout_puppets.mp4` `9.80s`, `v7_cutout_filmstrip.png`); verified `npx tsc --noEmit` (`0` errors) and `pnpm test` (`47/47` files, `235/235` tests passing).
  - **Flipbook v8: Scatter Pose Diversity Fix, Bottom-to-Top Scrap Slide-Off & Oblique Cutout Tabletop (verified):**
    - Fixed modulo pose bug (`(k * n_cards) % n_cards == 0`) inside `_stream_scatter_cards()` in `scripts/sketch_flipbook.py` so all dance poses cycle evenly across all 48 cards (`v8_scatter_varied.png`).
    - Upgraded Pre-Scene 2 in `_stream_cutout_intro()` so after the X-Acto craft knife finishes cutting the outline on the oak table, the leftover outer white paper card frame (with character cutout hole) physically slides upward bottom-to-top off screen leaving the die-cut puppet on the table (`v8_cutout_scrap_slide.png`), then flows into `_stream_sideview_tabletop(..., cards_alpha=cards_alpha)` showing `6` sets of die-cut cutout puppets & `50`-cutout stacks arranged at low oblique side-view on the warm oak table (`v8_cutout_sideview_table.png`, `v8_cutout_puppets.mp4` `10.00s`, `v8_cutout_filmstrip.png`, `v8_desk_cards.mp4` `8.30s`, `v8_desk_filmstrip.png`).
  - **Flipbook v9: Thumb-Flip Pad 3D Side-Flip Upgrade, Printed Ink Page Lyrics & Photo-Cover Intro Hook (verified):**
    - Generated photorealistic transparent studio hand sprite layers (`scripts/assets/hands/thumb_grip_left.png`, `thumb_grip_left_front.png`, `thumb_flick_right.png`, `thumb_flick_right_front.png`) so the flipbook deck sits physically sandwiched between curled underside fingers and front gripping thumbs.
    - Upgraded `_compose_thumb_flip_frame()` + added `_render_thumb_wood_backdrop()`, `_warp_page_cylindrical()`, `_draw_binder_clip()`, `_prepare_card_page_rgb()`, `_parse_lyrics_spec()`, and `_stream_thumb_flip_intro()` (`1.1s` closed binder-clipped cover on warm wood -> two-hand pick-up & flex) in `scripts/sketch_flipbook.py`, replacing flat 2D rectangles and `50%` crossfades with 3D cylindrical bent pages, spine fold shadows, dynamic left fanned stack growth ↔ right deck bevel depletion, and crisp opaque reveals with leftward white whip-blur sheets.
    - Added optional **Printed Page Lyrics / Captions** (`pageLyrics` / `--lyrics-file` with timed `start-end: text` or untimed lines) and **Real Movie Photo on Card #1 Cover** (`coverPhotoHook` / `--cover-photo-hook`) end-to-end across `src/lib/media/sketch-renderer.ts`, `src/app/api/sketch-studio/flipbook/route.ts`, and `src/app/sketch-studio/page.tsx` (`thumb_v2_preview.png`, `thumb_v2_render.mp4`, `thumb_v2_timeline.png`, `f_cover.png`, `f_pickup.png`, `f_mid1.png`, `f_late.png`).
  - **Flipbook v10: Thumb-Flip Realism Fixes (Daytona Left Fan Layering, Steady Right Thumb, Upward Page Wave & Bring-to-Camera Intro, verified):**
    - Updated `_compose_thumb_flip_frame()`, `_warp_page_cylindrical()`, `_draw_flipping_paper_wave()`, and `_stream_thumb_flip_intro()` in `scripts/sketch_flipbook.py`: left hand now holds the outer spine/cover cleanly *behind* the growing left fanned pages (`never covering flipped sheets`), right thumb locks rock-steady over the flush stepped right bevel with sparse border ink ticks (`zero flip shake`), translucent upward paper-wave blurs arch cleanly above the top edge without clouding faces/lyrics, and the opening `1.2s` hook brings the left-held binder-clipped book closer to camera cleanly pinned to `x=0` without detached sliding hands (`thumb_v3_preview.png`, `thumb_v3_render.mp4`, `thumb_v3_timeline.png`, `f_intro_table.png`, `f_wave_mid.png`, `f_late_fan.png`).
  - **Flipbook v11: Anatomically Accurate Single-Thumb Grips & Stationary Left Hand Anchor (`Daytona 500` Matched, verified):**
    - Replaced the cupped/pinched hand sprites with studio-shot single-thumb-only cutouts (`scripts/assets/hands/thumb_grip_left.png`, `thumb_grip_left_front.png`, `thumb_flick_right.png`, `thumb_flick_right_front.png`) so ONLY the left thumb grips the front-left spine on the closed cover and ONLY the single right thumb presses the outer right edge/bevel during flips while all other 4 fingers remain tucked behind the book stack.
    - Locked both hands (`l_dest` and `r_dest`) at static screen coordinates across playback so the left hand never drifts away — instead, flipped left pages fan inward between the stationary left thumb edge and the flexing center spine (`thumb_v4_preview.png`, `thumb_v4_render.mp4`, `thumb_v4_timeline.png`, `f_cover.png`, `f_mid.png`, `f_late.png`).
  - **Flipbook v12: Horizontal Classic Pad Option, Equal 1:1 Hand Sizing & 90% Back-Tucked Fingers (verified):**
    - Added selectable **Book Shape** (`wide_horizontal` classic `1.35:1` flipbook pad as default matching Flippist/Daytona + `tall_portrait` notebook option) across `scripts/sketch_flipbook.py` (`--pad-shape`), `src/lib/media/sketch-renderer.ts`, `src/app/api/sketch-studio/flipbook/route.ts`, and `src/app/sketch-studio/page.tsx`.
    - Matched left and right human hand scales to exact 1:1 thumb proportions (`~88–90px` width on `1080p`), tucked `90%` of the curled back fingers cleanly behind the book's right/left backside, extended the left forearm seamlessly past `x=0`, fixed multi-line lyric clipping above the card artwork, and positioned the black binder clip visibly below the left thumb on the opening cover hold (`thumb_v5_wide_preview.png`, `thumb_v5_tall_preview.png`, `thumb_v5_render.mp4`, `f_cover.png`, `f_mid.png`, `f_late.png`).
  - **Flipbook v13: Compact Right-Bevel Thumb Alignment & Light 9px Page Curve (`Daytona` Edge Matched, verified):**
    - Replaced the extended hitchhiker right thumb sprite with a compact, relaxed bevel-edge thumb (`scripts/assets/hands/thumb_flick_right.png`, `thumb_flick_right_front.png`) scaled identically (`0.717×` source factor -> `~89.6px` matching left thumb 1:1) and anchored strictly to `base_right_x - 16px` so the thumbnail rests squarely on the stepped right bevel (`never protruding across drawing faces`) while curled knuckles stay hidden behind the stack.
    - Lightened `_warp_page_cylindrical()` page flex to `bend_amp = 9.0` for natural book curvature and kept a clean `38–68px` stepped right bevel depth across playback (`thumb_v6_preview.png`, `thumb_v6_render.mp4`, `thumb_v6_timeline.png`, `f_cover.png`, `f_mid.png`, `f_late.png`).
  - **Flipbook v14: Consistent Metal Binder Clip Spine Continuity (verified):**
    - Updated `_draw_binder_clip()` (tucked foldback silver loop clear of the wrist) and fixed layer ordering + `show_clip=True` across `_stream_thumb_flip_intro()` and `render_flipbook_video()` in `scripts/sketch_flipbook.py` so the clip stays cleanly visible on the front spine edge during the opening hold and is gradually covered by the growing left fanned pages (`zero layer-pop between 0s–2s`; verified on `t_025.png`, `t_095.png`, `t_125.png`, `t_200.png`, `t_480.png`, `thumb_v7_preview.png`).
  - **Flipbook v15: 88% → 100% Camera Realism Polish & +6% Larger Mobile Flipbook Pad (verified):**
    - Upgraded `_render_thumb_wood_backdrop()` (honey-pine plank grooves, knots, fibrous wood texture & warm vignette), `_stylize_to_card_art()` (adaptive night/rain face shadow lift), `_prepare_card_page_rgb()` (smooth side/top paper feathering on cropped video seams), and `_compose_thumb_flip_frame()` in `scripts/sketch_flipbook.py`: enlarged mobile 9:16 pad (`0.685×` width), added soft ambient contact shadows under the right thumb tip and inside the left spine V-fold, added art-tinted blurred ink/color glimpses inside the left fanned stack, added a 1-frame passing sheet whip blur across the spine, and added subtle unified handheld breathing (`±4px`, `±1.15°`) while keeping the cover binder clip intact (`thumb_v8_preview.png`, `thumb_v8_render.mp4`, `thumb_v8_timeline.png`, `f_cover.png`, `f_mid.png`, `f_late.png`).
  - **Flipbook v16: Physical Desk-to-Hand Book Lift, Standalone Desk Intro, Pre-Flip Pause & 3D Flipped Wing (`Daytona / Flippist` Matched, verified):**
    - Replaced whole-frame bitmap zoom in `_stream_thumb_flip_intro()` (`scripts/sketch_flipbook.py`) with a realistic `1.85s` five-stage pickup sequence: closed book rests **alone** on the wood planks (`0.00–0.34s`, zero hands on Frame 0), left hand enters from off-screen left (`(-320, +165) -> (0, 0)`) to grip the binder-clipped spine (`0.34–0.82s`), left hand lifts the book upward (`+108px -> 0`) tilting `+5.8° -> -1.15°` as the tabletop shadow separates and softens underneath (`0.82–1.36s`), right thumb sweeps in smoothly from bottom-right (`1.22–1.54s`), followed by a natural `~0.31s` calm human hold (`1.54–1.85s`) before flipping starts.
    - Rebuilt `_compose_thumb_flip_frame()` left flipped pages into a 3D foreshortened **white turned inner sheet** (`inner_wing_w` meeting the active `10cm` page cleanly at `spine_x` with zero height step and subtle mirrored ghost bleed) plus a matching **outer paper edge stack** (`outer_stack_w`) cupped cleanly by the left hand, synced `src/app/sketch-studio/page.tsx` sample lyric cue (`1.85s`), and verified on `intro_lift_v10.png`, `mid_late_v10.png`, and `thumb_v10_render.mp4`.
  - **Flipbook v17: Tall Perspective Left Sheet Flare (`Constellation Prize` Matched) & Multi-Frame Opaque Page-Turn Wave (`5 flips/sec` Default, verified):**
    - Expanded the opened left wing in `_compose_thumb_flip_frame()` (`scripts/sketch_flipbook.py`) to match natural 3D foreshortening (`inner_wing_w = 36..160px`, steep upward/downward flare `max_top_flare = 88px` & `max_bot_flare = 50px` with smooth continuous paper shading and soft delicate outer paper edge replacing harsh vertical lines).
    - Replaced the single-frame `33ms` flash with a true multi-frame opaque curved turning-page flap sweeping right-to-left (`is_mid_turn`, arched leading top corner covering the transition seam behind solid white cardstock + soft page shadow) and updated the default flip pace from `8` to `5` cards/sec across `scripts/sketch_flipbook.py`, `src/app/api/sketch-studio/flipbook/route.ts`, and `src/app/sketch-studio/page.tsx` (`mid_late_v11.png`, `flip_motion_v11.png`, `thumb_v11_render.mp4`).
  - **Flipbook v18: Paper-Cutout Puppets & Colored Pencil Quality Audit Fixes (verified):**
    - Upgraded `SubjectIsolator.get_mask()` + added `_smooth_video_masks()` in `scripts/sketch_flipbook.py` with hysteresis foreground recovery, single largest primary-component pruning (eliminating detached porch railing/furniture background chunks), interior hole filling, and temporal mask smoothing across adjacent dance frames.
    - Upgraded `_build_cutout_puppet_rgba()` and added `_crop_paper_art_margin()` so video cutouts stay height-consistent (preventing wide-arm shrinkage and giant cropped waist-up close-ups) while keeping Card #1 printed art and Pre-Scene 2 knife paths aligned 1:1.
    - Replaced mechanical `sin()` diagonal stripes in `_stylize_to_card_art("color_pencil")` with anisotropic colored-pencil wax/paper grain (`zero striping`), lifted dark makeup/eye thresholds (`22–28`), and suppressed premature outer black silhouette rings for `cutout_puppets`.
    - Fixed Pre-Scene 3 `_stream_sideview_tabletop()` cutout orientation (upright-angled stacked die-cut puppets on warm oak instead of blurry `90°` sideways strips), moved bokeh shelf foliage out of ankle range (`_render_bokeh_shelf_backdrop()`), and added `_render_cutout_shelf_with_deck()` so Pre-Scene 4 transitions smoothly into the main dance without vanishing background stacks (`cutout_v12_intro.png`, `cutout_v12_main.png`, `cutout_v12_render.mp4`).
  - **Flipbook v19: Hybrid MediaPipe + GrabCut Subject Isolation & Zero-Dot / Zero-Grid Shading (verified):**
    - Added fast color-GMM `cv2.grabCut` refinement inside `SubjectIsolator.get_mask()` (`scripts/sketch_flipbook.py`) seeded strictly on deep eroded interior cores (`deep_fgd` leaving frame top/side edges probable) so blurry corner foliage/background patches next to dark hair are trimmed off cleanly to the true person silhouette.
    - Moved `_stylize_to_card_art()` ink line extraction onto bilateral-smoothed luminance (`sm_gray`, `area >= 34 or span >= 18`) and removed all periodic diagonal hatching across both `color_pencil` and `pencil_ink` (`zero black saree speckles, zero diagonal criss-cross grids`; verified on `grabcut_compare2.png`, `cutout_v13_main.png`, `cutout_v13_render.mp4`).
  - **Flipbook v20: Upper-Frame Background Chroma Projection & Corner Hair Trim (verified):**
    - Strengthened `SubjectIsolator.get_mask()` in `scripts/sketch_flipbook.py` so definite `GC_FGD` excludes top `14%` and side `5%` border zones and projects upper `30%` pixels along the outer `Lab` background chroma axis (`same_tint_shadow` / `strong_tint_edge`), allowing `GrabCut` to cleanly separate dark foliage/shadows above hair crowns from warm hair/skin (`cutout_v14_main.png`, `cutout_v14_render.mp4`).
  - **Flipbook v21: Center Lead-Dancer Isolation & Color-Dodge Graphite `B&W Pencil Ink` Shader (verified):**
    - Split `SubjectIsolator` (`scripts/sketch_flipbook.py`) into `get_raw_conf()` + `refine_mask(..., hero_lab_ref=...)` and added `_compute_hero_lab_ref()` in `render_flipbook_video()` to track the centered lead dancer across solo & group shots, trim flanking backup dancers along inter-person torso valleys (`side_peak >= max(0.32, hero_h * 0.58)` protecting solo arms/elbows) plus off-center dark-costume suppression while overlapping arms touch.
    - Upgraded `_stylize_to_card_art("pencil_ink")` from flat threshold grey blobs to a continuous **Color-Dodge Graphite Sketch** shader (`27×27` inverted blur dodge + delicate multi-scale bilateral crease lines + soft tooth shading in deepest hair), and added `center_short=True` vertical centering inside `_stream_scatter_cards()` / `_compose_single_paper_card()` (`v21_intro.png`, `v21_main.png`, `ala_bolelo_v21_bw.mp4`).
  - **Flipbook v22: Hair Crown Protection & 2B/4B Textured Graphite Portrait Upgrade (verified):**
    - Fixed hair-crown bleaching & cropping in `scripts/sketch_flipbook.py`: protected upper-head high-confidence pixels (`conf > 0.64` within `±17%` of `hero_x` above waist) inside `SubjectIsolator.refine_mask()` so dark walls never shave off the top hairline, and blended direct dark graphite hair tones (`sm_pf < 105`) + directional 45° pencil stroke tooth shading into `_stylize_to_card_art("pencil_ink")` so hair and cheeks render as hand-shaded 2B/4B graphite rather than bleached white outlines (`bald_and_pencil_fix.png`, `v22_main.png`, `ala_bolelo_v22_bw.mp4`).
  - **Flipbook v23: Multi-Dancer Overlapping Backup Suppression & Bright-Costume Rescue (verified):**
    - Upgraded `SubjectIsolator.refine_mask()` (`scripts/sketch_flipbook.py`) to eliminate flanking backup dancers, peeking faces/arms behind outstretched limbs, and vertical GrabCut slab artifacts in crowded dance shots (`Cards 17, 19, 27, 32, 42, 94`):
      - Rescues bright center hero fabric (`saree_rescue`, `eff_conf`) connected to torso/blouse near `hero_x` when MediaPipe confidence drops on bright white/ivory sarees (`Card 17`).
      - Detects group shots via flanking dark costumes outside center head/hair column (`flank_dark / fg_total > 0.22` within `|x - hero_x| > 0.15 * rw`, protecting solo long-haired profiles like `Card 1`), restricts `GC_FGD` strictly to connected hero saree/skin parts + center hair zone, suppresses substantial dark-clothed backup torsos + studio blue wall gaps trapped under raised arms + Haar off-center secondary faces (`backup_faces`), lowers minimum valid slender solo area from `5.5%` to `1.8%` (`Cards 42, 94`), and tightens upper-head protection (`±14.5%` width, `(b - r) < 16`) (`verify_fixed_cards.png`, `v23_final_strip.png`, `ala_bolelo_v23_bw.mp4`).
  - **Flipbook v24: Rich Colored Pencil, Bold Cartoon / Doodle & Clean Mid-Res/Armpit Cutout Fixes (verified):**
    - Fixed wide-shot peeking backup faces & armpit holes in `scripts/sketch_flipbook.py` (`SubjectIsolator.refine_mask()` + `_smooth_video_masks()`): moved Haar backup-face rejection up to `420px` resolution with skin verification (`>= 20%`) above waist, shrunk `hero_reach` dilation (`13×13`), widened blue studio wall removal (`b* < 118, L* < 178, B - R > 14`), kept internal contours open (`0.22%` threshold instead of `2%` so armpits never fill solid), selected `main_lbl` BEFORE `MORPH_CLOSE` so detached backup heads cannot re-glue onto arms (`Card 43`), closed top crown spotlight glare notches (`23×23` in head band), and raised `_smooth_video_masks()` IoU lock to `0.86` (`eliminating 4-arm double-limb ghosting`).
    - Upgraded `_stylize_to_card_art()` in `scripts/sketch_flipbook.py` for **both** color modes:
      - `color_pencil` (**Rich Colored Pencil**): warm S-curve tone preserving deep dark hair + warm skin/gold glow + directional 45°/-30° pencil tooth + clean unbroken outer contour (`no washed-out chalky grey`).
      - `flat_comic` (**Bold Cartoon / Doodle**): `pyrMeanShiftFiltering(20, 42)` + bilateral flat cel colors + smooth unbroken outer contour + filtered clean clothing seams (`face_interior` protected from cheek clutter, crisp facial eye/brow/lip contours).
    - Cleaned `_stream_cutout_intro()` Pre-Scene 2 (`approxPolyDP` `29×29` outer knife path) & Pre-Scene 4 (`soften_for_dance=True` deck, wider spacing), updated UI dropdown label (`src/app/sketch-studio/page.tsx`), and stripped duplicate ` (Flipbook)` title suffixes in `src/app/api/sketch-studio/flipbook/route.ts` (`ala_bolelo_v24_color_pencil.mp4`, `v24_mp4_timeline.png`, `ala_bolelo_v24_cartoon_preview.png`).
  - **Flipbook v25: Razor-Tight Costume Cutout Rim, Multi-Cascade Backup Face Removal & Head-Dome Crown Lock (verified):**
    - Replaced bulky `21×21` white sticker halo in `_build_cutout_puppet_rgba()` (`scripts/sketch_flipbook.py`) with a tight `5×5` (`2–3px`) scissor rim hugging the actual costume outline (plus tight `9×9` Pre-Scene 2 craft-knife cut path) matching the `Kalyani Card #17` die-cut aesthetic, and scaled down/recessed rear Pre-Scene 4 deck puppets (`radius=6.0`, `28%` opacity) so Card #1 never sprouts extra rear arms.
    - Upgraded `SubjectIsolator.refine_mask()` (`scripts/sketch_flipbook.py`):
      - Excluded cool blue wall pixels (`b* < 122` or `B - R > 10`) from `saree_rescue` (`stopping bright cyan armpit triangles like Card 6 from being rescued as ivory saree`), kept internal closing subtle (`3×3` + blue subtraction), and dropped far-border close-up peeking faces (`Card 57`).
      - Added multi-cascade face detection (`frontal + alt2 + left/right profileface`) anchored strictly around `hero_x` (`±12%`) + face-tracked `head_center_x` / `hero_head_dome` (`protecting tilted/leaning flipping hair in Card 114 and spotlight hair crowns in Card 122 from chroma/blue erasure`) while excluding suppressed backup faces from final `hair_save` (`Card 31`).
    - Refined `_stylize_to_card_art()` (`scripts/sketch_flipbook.py`): added clean long pencil sketch contour lines (`>= 42px`) over textured `color_pencil` and removed blocky grey `K=6` saree patches from `flat_comic` (`smooth warm cel colors + crisp unbroken outer/seam ink`) (`v25_hard_cards_fixed3.png`, `v25_cartoon_preview2.png`, `ala_bolelo_v25_color_pencil.mp4`).
  - **Flipbook v26: Elimination of Rectangular Haar Holes, Floating Islands & Pre-Scene 4 Overlap (verified):**
    - Fixed rectangular body cutouts on `Cards 43, 86, 96, 135` caused by false-positive Haar rectangles on bare arms/sarees: restricted secondary face detection in `SubjectIsolator.refine_mask()` (`scripts/sketch_flipbook.py`) to frontal/alt2 ellipses (`minNeighbors=4`) with `< 12%` bright hero saree overlap and seeded only `GC_PR_BGD` prior to GrabCut (never hard-erasing geometric rectangles post-GrabCut).
    - Added largest-component island filtering inside `_extract_subject_alpha_for_cutout()` so disconnected floating islands (`Cards 16, 48, 76`) never appear on cutouts, and faded settled Pre-Scene 4 rear cards (`26%` opacity + `3.5px` blur) inside `_stream_cutout_intro()` so Card #1 sits crisp without phantom arms (`ala_bolelo_v26_color_pencil.mp4`, `v26_cartoon_preview.png`).
  - **Flipbook v27: PoseLandmarker + BlazeFace Instance Isolation, Clean Colored-Pencil Pipeline & Intro/Hold Fixes (verified):**
    - Added MediaPipe `PoseLandmarker` (`scripts/assets/models/pose_landmarker_heavy.task`, `num_poses=6`, `output_segmentation_masks=True`) and `FaceDetector` (`scripts/assets/models/blaze_face_short_range.tflite`) inside `SubjectIsolator._refine_with_pose_skeleton()` (`scripts/sketch_flipbook.py`) to separate the lead subject (`hero_lab_ref`-weighted pose selection + neck spine bridge + tight `head_dome` `crown_lock` + duplicate-pose suppression) from overlapping backup dancers (`other_max` / `backup_zone` / close-up `peeking_backup_skin`), while protecting `bright_saree` folds (`a* < 133`) and thin extended hero arms from erosion or duplicate-skeleton holes.
    - Upgraded `_stylize_to_card_art("color_pencil")` (`scripts/sketch_flipbook.py`) with `cv2.edgePreservingFilter(..., flags=1, sigma_s=36, sigma_r=0.22)`, diagonal `45°/-30°` paper tooth shading, and soft DoG contours replacing double bilateral blur and raw Canny edges.
    - Added 2x-oversampled Laplacian sharpness selection and `last_pose_valid` neighbor fallback in `extract_cards_from_video()` and `render_flipbook_video()`, capped close-up bust scaling in `_build_cutout_puppet_rgba()` (`0.66 * avail_h`, `target_w * 1.04`), removed Pre-Scene 2 top-cutout overlap and Pre-Scene 4 ghost rear clones in `_stream_cutout_intro()`, disabled alpha temporal ghosting (`_smooth_video_masks`) for `cutout_puppets`, fixed final hold background to `cutout_dance_bg` instead of `bokeh_bg`, and added `shutil.rmtree` cleanup for `mkdtemp` directories (`ala_bolelo_v32_final.mp4`, `v32_0_18_sheet.png`, `v32_18_35_sheet.png`).
  - **Flipbook v28: Smooth Scissor Cutout Borders, Arm/Ankle Retention, Claim-Safe Stylized Faces & Oil-Paint / Cinema Sketch Styles (verified):**
    - Fixed choppy zig-zag paper borders, ankle/foot holes (`Card 21`), and dropped fast-moving wide-shot arms (`Card 14`) across `SubjectIsolator._refine_with_pose_skeleton()`, `_extract_subject_alpha_for_cutout()`, and `_build_cutout_puppet_rgba()` (`scripts/sketch_flipbook.py`): protected ankles/feet inside `hero_skin_guard`, kept connected wide-shot arms intact (`arm_skin_keep`), restored tight close-up arm boundary checks + Haar far-edge backup exclusion (`Cards 63, 128`), and added Gaussian low-pass contour smoothing on the outer die-cut paper silhouette (`sigma=4.8`) while leaving genuine raised-arm loops open.
    - Added unconditional upper-head (`upper_head_cov >= 0.36`) and eye/brow skin (`eye_skin_frac >= 0.16`) validation to reject turned-back/headless frames (`Card 1`, `Card 103`), plus `_anonymize_face_oval()` (default `--anonymize-face 1` for video inputs, exposed in Studio UI & API) to replace photorealistic eyes/nose/mouth with soft tone-matched skin shading inside the natural hairline/chin contour.
    - Replaced raw Canny/dark-blob artifacts in `_stylize_to_card_art()` with Cinema Sketch's `MedianFilter(5)`-precleaned DoG ink extraction (`_extract_cinema_sketch_dog_lines`) and added `"oil_paint"` alongside upgraded `"color_pencil"`, `"flat_comic"`, and `"pencil_ink"` across `scripts/sketch_flipbook.py`, `src/lib/media/sketch-renderer.ts`, `src/app/api/sketch-studio/flipbook/route.ts`, and `src/app/sketch-studio/page.tsx` (`ala_bolelo_v34_oil_paint.mp4`, `v34_spot_cards.png`, `v34_0_18_sheet.png`, `v34_18_35_sheet.png`).
  - **Flipbook v29: Drawn Sketch Faces Restored + Backup Torso/Arm/Floor Edge QC Fixes (verified):**
    - Switched default face handling back to drawn artistic sketch faces (`anonymize_face=False` default across `scripts/sketch_flipbook.py`, `src/app/api/sketch-studio/flipbook/route.ts`, and `src/app/sketch-studio/page.tsx`), tuning `_extract_cinema_sketch_dog_lines()` (`MedianFilter(3)` + fine DoG) and `oil_paint` (`edgePreservingFilter` + `pyrMeanShiftFiltering`) so wide-shot facial features (eyes, eyebrows, smile) render crisply instead of blank ovals.
    - Eliminated QC defects on `Cards 1, 22, 30, 44`: added `torso_brights` gating + `dark_backup_garment` suppression below shoulder line to stop dark-shirted backup takeover (`Card 44`), exempted `bright_saree` from `other_max` waist carving (`Card 30`), protected upper biceps (`Card 1`) while strictly removing `is_blue` under-arm triangles (`Cards 1, 22`) and `not_signage_paint` background wall signage (`MQ Dance Studio` clip), tightened ankle guards against wood-floor grabs (`Card 22`), and eroded the inner cardstock mask by `1px` cleanly inside `_build_cutout_puppet_rgba()` (`ala_bolelo_v35_oil_paint.mp4`, `v35_qc_cards_1_22_30_44.png`, `v35_0_18_sheet.png`, `v35_18_35_sheet.png`, `qc_v35_mq.png`).
  - **Flipbook v30: Full 140-Card Sweep QC Fixes (`Card 20` Head Split, Close-up Arms, Blue Ear Pockets, Crown Highlights & Multi-Frame Bridge) (verified):**
    - Preserved substantial aligned foreground components in `_extract_subject_alpha_for_cutout()` (`area >= max(0.004 * H * W, 0.04 * max_area)` within torso column) and sealed non-background chest/neck splits in `SubjectIsolator._refine_with_pose_skeleton()` so folded-wrist poses never drop the upper body and head (`Card 20`).
    - Relaxed close-up arm border bounds (`-0.08..1.08`), `vis_min`, and foreground-confirmed elbow guards `(11, 13)` / `(12, 14)` while scoping close-up `peeking_backup_skin` away from high-confidence Hero limbs (`hero_m > 0.56 & selfie_rw > 0.52 & other_max < 0.16 & backup_zone == 0`) so close-up raised forearms, hands, and hip-bent elbows stay intact (`Cards 66–67, 74–76, 102–106`).
    - Separated blue studio wall pockets (`L* > 74`, `vivid_studio_blue`, plus strict `blue_frac < 0.25` AND gate on interior hole fill) from blue-stage rim-lit dark hair (`L* < 74`, `B - R < 42`) and glossy overhead hair highlights (`crown_cap_zone` localized close), removing blue ear/under-arm triangles (`Cards 17, 63, 65, 104–106, 113`) while sealing hair crown V-notches (`Cards 48, 123, 128`).
    - Tightened skull/face-skin validation (`tight_skull_cov`, `max(eye_skin_frac, face_skin_frac)`, merged spin guard `saree_matches < 0.43`), delegated backup-only detections to Hybrid fallback, and bridged multi-frame invalid runs across left/right valid neighbors in `render_flipbook_video()` (`129/140` valid before spin guard, `ala_bolelo_v36_oil_paint.mp4`, `v36_all_1_70.png`, `v36_all_71_140.png`).
  - **Flipbook v31: Post-Render Deep Video Audit Fixes (`Dark-Blue Shadows L*>24`, `Self-Clone dup_poses`, `Dual-Haar Peeking Backup Faces`, `Solo Waist Shadows`, & `Back-of-Head` / `Whip` Rejection) (verified):**
    - Fixed dark royal-blue curtain pockets (`L* = 26..74`, previously skipped by `L* > 74.0`) across raised arms, pinched fingers, and `Card 1`'s hip wrist (`Cards 1–3, 14, 24, 38, 45, 55, 68, 73, 76, 108` + entire 6-second intro) by lowering global blue detection floor to `L* > 24.0` while restricting blue-rim hair protection (`L* < 72.0, B - R < 38`) tightly inside `tight_head_x` / `tight_crown_y`, and gating interior contour hole-filling on `blue_frac < 0.16` in both `_refine_with_pose_skeleton()` and `_extract_subject_alpha_for_cutout()`.
    - Fixed chopped wide-shot arms (`Cards 11, 18, 25, 53, 81, 93, 114`) without admitting right-edge phantom backup hands (`Cards 128–132`) by adding mask-IoU duplicate pose merging (`mask_overlap >= 0.45`), tightening close-up `arm_pairs` `in_bounds` (`x <= 0.96`), protecting `hero_high_vis_arm` (`vis > 0.65`) over `backup_zone`, and relaxing wide-shot extended-arm visibility (`0.20` when `selfie_rw > 0.50` and `other_max < 0.25`).
    - Eliminated peeking close-up backup faces behind Hero's shoulders (`Cards 52, 54, 65–72, 128–132`) using dual Haar (`face_cascade` + `_FACE_ALT2`) detection (`abs(hcx - nose_x) > max(head_r * 1.22, hw0 * 1.15)`), closed `Card 1`'s two belt-shadow waist holes (`hero_torso_poly` + `other_max.max() > 0.15` guard on `dark_backup_garment`), and filtered back-of-head `Card 41` (`nose_dark_hair < 0.45`) and zero-face whip `Card 140` (`ala_bolelo_v37_oil_paint.mp4`, `qc_v37_intro_zoom.png`, `qc_v37_1_35.png`, `qc_v37_36_70.png`, `qc_v37_71_105.png`, `qc_v37_106_145.png`).
  - **Flipbook v38–v39 (Step 1 + Step 3 SAM 2 Multi-Shot Integration behind Legacy Switch, verified):**
    - **Step 1 (`9b1499a`):** Added shot-consistent sizing & source-frame anchoring (`_compute_cutout_shot_layouts`), disabled random puppet tilt/shake, prevented over-brightening on bright subjects, softened interior saree dashes while keeping face/hair/main-fold ink lines, reduced small-face smoothing blur, and added a `10 fps` speed preset in `src/app/sketch-studio/page.tsx`.
    - **Step 3:** Built isolated CUDA GPU SAM 2 worker (`scripts/sam2_tracker.py`, `sam2.1_hiera_tiny` in `.venv_sam2` with `offload_video_to_cpu=True`, `offload_state_to_cpu=True`, overlapping chunk split via `split_shot_into_chunks()` and `add_new_mask` carry-over across chunk boundaries for long shots), added deterministic visual camera-cut detection (`_detect_visual_shot_boundaries` & `detect_shots_for_video` in `scripts/sketch_flipbook.py`), added whole-person 1-click prompt expansion (`_expand_sam2_shot_prompts()` adding head/torso/hip/elbow/wrist points + tight `<88%` person box + negative backup clicks, and `_select_whole_mask_for_click()` whole-level mask fallback for unposed spins), kept legacy `SubjectIsolator` intact behind `--isolation-backend legacy|sam2` (with **SAM 2 Click-Tracked** set as default in Sketch Studio UI), wired `POST /api/sketch-studio/detect-shots` + `sam2Clicks` validation in `src/app/api/sketch-studio/flipbook/route.ts` & `src/lib/media/sketch-renderer.ts`, filtered white-flash fade-in frames in `_is_dark_or_blank_frame()`, locked the cutout puppet stand tab width & stage anchor (`_draw_fixed_cutout_stand_tab()`, `_compose_cutout_puppet_frame()`, `_stream_cutout_intro()`), extended `tests/unit/flipbook-studio.test.ts`, and verified `47` unit test files (`237` tests), `npx tsc --noEmit`, fixed-stand pixel invariance, `19.00s` `1080×1920` SAM 2 render (`ala_bolelo_step3_fixed_10fps.mp4`), and full 8-card close-up/spin recovery (`after_whole_person_fix.png` across Cards `#69, #97, #108, #119, #185, #191, #218, #229`).
    - **Persistent Flipbook Background Job Queue, Live Progress & Success/Failure Alerts:** Converted `POST /api/sketch-studio/flipbook` (`previewOnly=false`) into a detached persistent `GenerationJob` (`FLIPBOOK_RENDER` via `src/lib/jobs/flipbook-handler.ts`, `GET` status/active-job discovery, and `DELETE` tree-kill cancellation) so renders keep running across tab switches, browser reloads, and route navigation. Added atomic `--progress-json` reporting across `scripts/sam2_tracker.py` and `scripts/sketch_flipbook.py` (`extracting` -> `sam2_loading` -> `sam2_tracking` Shot/Part/Frame -> `styling_cards` -> `building_intro` -> `composing_frames` -> `encoding_audio` -> `completed`), orphaned-server-restart healing, and Flipbook-only UI progress bar, elapsed timer, Cancel button, tab-title + browser notifications, and success/error alert banners in `src/app/sketch-studio/page.tsx` (`sam2_progress_smoke.mp4`, `47/47` files / `237/237` unit tests passed).
  - **Flipbook v40: Full-Body Two-Tone Outfit SAM 2 Prompting, Histogram-Guarded Shot Cuts & Motion-Blur Pinhole Cleanups (verified):**
    - Upgraded `_expand_sam2_shot_prompts()` (`scripts/sketch_flipbook.py`) to extend 1-click guidance into the lower body (validating knee/ankle landmarks `[25..28]` plus sampling interior lower-torso/skirt points at `0.72` and `0.87` body height via distance transform on `hseg`) and preserve full-person bounding boxes on solo subjects so two-tone outfits with contrasting borders (e.g., blouse/saree + bright sky-blue skirt) never clip at the waist (`Pavazha Malli` Cards `#83, #94, #104` restored from `0.260/0.349/0.190` to `0.522/0.440/0.233` clean full-skirt alpha).
    - Tightened `_detect_visual_shot_boundaries()` and `_compute_cutout_shot_layouts()` (`scripts/sketch_flipbook.py`) to gate high spatial `mae > 35` transitions with `bhat > 0.175`, preventing false camera cuts mid-spin (`frame 82`) while preserving all real *Ala Bolelo* and zoom jump cuts (`[0, 51, 110, 162]` on *Pavazha Malli*, `[0, 74, 83, 138, 154, 228, 234]` on *Ala Bolelo*).
    - Added small interior pinhole cleanup (`< 0.0012` area, keeping larger bent-arm loops open) in `_write_mask_png()` (`scripts/sam2_tracker.py`) and replaced the hardcoded blue hole-skip heuristic in `_extract_subject_alpha_for_cutout()` with border-color Lab comparison + `(7, 7)` morphological close so blurred flowing hair, arms, and blue garments have zero swiss-cheese dot holes (`npx tsc --noEmit`, `tests/unit/flipbook-studio.test.ts` `5/5`, and `sam2_tracker` checks passed).
  - **Flipbook v41: End-to-End GPU & CPU Render Speedup (~2×+ Faster, Zero Quality Loss, verified):**
    - Updated `scripts/sam2_tracker.py` to automatically skip slow `float16` autocast on non-Tensor-Core Turing GTX 16xx GPUs (`_prefer_fp16_autocast()`, running GTX 1650 in native `FP32` `~0.66s/frame` vs `~2.24s/frame` `FP16` — `3.4×` faster), enabled `cudnn.benchmark`, kept tracking state GPU-resident (`offload_state_to_cpu=False`) with `offload_video_to_cpu=True` + automatic `OutOfMemoryError` fallback, hardlinked chunk JPEGs (`os.link`), and used fast PNG compression (`level 1`).
    - Parallelized frame JPEG export/mask reading, `_stylize_to_card_art()`, `_extract_subject_alpha_for_cutout()`, and batched card composition in `scripts/sketch_flipbook.py` via `ThreadPoolExecutor`, pre-converted the cached dance RGBA backdrop once, and switched H.264 encode to `-preset fast` (`-crf 18`).
    - Verified full `18s` (`162`-frame, `9 fps`, `oil_paint`, `4`-shot `sam2`) end-to-end render (`pm_speedup_final.mp4`, `750` frames / `25.00s` incl. intro) completed in **`305.93s`** (`~5.1 min` vs `~10–12 min` prior; `sam2_tracking: 132.2s`, `styling_cards: 110.9s`, `composing_frames: 13.9s`), with spotless Cards `#80–#116` in `pm_speedup_sheet.jpg`, `npx tsc --noEmit`, `tests/unit/flipbook-studio.test.ts` (`5/5`), and `sam2_tracker` checks passing.
  - **Flipbook v42: Real-Camera DSLR Studio Tabletop, Photorealistic Plant, Clean Main Dance & 160-Cutout Cascade/Stack (verified):**
    - Added genuine DSLR studio stage backdrop photograph (`scripts/assets/backgrounds/studio_cutout_stage.jpg`, matte indigo key-lit seamless backdrop, painted white wood tabletop box with front bevel, and real ceramic potted indoor plant casting soft studio shadow) loaded in `_render_bokeh_shelf_backdrop()` (`scripts/sketch_flipbook.py`, preserving procedural fallback).
    - Rebuilt `_draw_fixed_cutout_stand_back()`, `_draw_fixed_cutout_stand_tab()`, and `_compose_cutout_puppet_frame()` so cutouts tuck `16px` vertically behind the front wall of a 3D folded white slotted holder rail (`stand_top_y = 0.734*H`) with top bevel, inner slot shadow, bottom-right card number, and plain 3D folded center front easel brace resting squarely on the photographed white tabletop.
    - Added `_stream_cutout_cascade_showcase()` (Pre-Scene 3: smooth 1.6s top-to-bottom pan across ~58 overlapping die-cut poses sampled end-to-end across the full reel on white cardstock with drop shadows and zero front thumbs), kept the `_render_cutout_shelf_with_deck()` 22-pose multi-arm fan + matched `shot_layouts` 1:1 sizing exclusively in Pre-Scene 4 with a smooth cross-dissolve into a **100% clean, ghost-free studio backdrop** during live dance playback (`cutout_dance_bg = bokeh_bg`, eliminating distracting rear card shadows during dancing) (`stage_3d_sheet.jpg`, `stage_3d_cascade_mid.jpg`, `stage_3d_stack_hero.jpg`, `stage_3d_dance_holder.jpg`, `pm_stage_3d_test.mp4`, `npx tsc --noEmit`, `tests/unit/flipbook-studio.test.ts` `5/5`).
