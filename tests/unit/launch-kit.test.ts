import { describe, it, expect } from "vitest";
import {
  DEFAULT_SYNTHETIC_DISCLOSURE_REMINDER,
  generateSocialLaunchKit,
  selectThumbnailPromptForConcept,
  validateLaunchMetadata,
} from "@/lib/story/launch-kit";

describe("Social Launch Kit & Thumbnail Engine", () => {
  const sampleProject = {
    id: "cmwg5nczz0001u88sld5gnrmd",
    title: "The Mechanical Keyboard Stir-Fry",
    description: "An artisan chef cooks a mechanical keyboard in a wok.",
    visualStyle: "CULINARY_ASMR",
    aspectRatio: "PORTRAIT_9_16",
    productionAssets: [
      {
        assetType: "CHARACTER",
        name: "The Shadow Alchemist",
        description: "Artisan chef with vintage brass goggles and black half-mask",
      },
    ],
  };

  it("compiles text-free high-CTR thumbnail prompts across all three selectable concepts while keeping typography separate", () => {
    const kit = generateSocialLaunchKit(sampleProject);

    // 16:9 & 9:16 Character Presentation (text-free base artwork)
    expect(kit.thumbnailPrompts.landscape16x9).toContain("@TheShadowAlchemist");
    expect(kit.thumbnailPrompts.landscape16x9).toContain("fractured, severed rectangular chunk");
    expect(kit.thumbnailPrompts.landscape16x9).toContain("raw green PCB circuit board backing");
    expect(kit.thumbnailPrompts.landscape16x9).toContain("seasoned black carbon-steel culinary wok sits sizzling");
    expect(kit.thumbnailPrompts.landscape16x9).not.toContain("white ceramic dinner plate");
    expect(kit.thumbnailPrompts.landscape16x9).toContain("NO username on image");
    expect(kit.thumbnailPrompts.landscape16x9).toContain("Strictly text-free base artwork");
    expect(kit.thumbnailPrompts.landscape16x9).not.toContain("Viral Text Header Directive");
    expect(kit.thumbnailPrompts.landscape16x9).not.toContain("DO NOT EAT THIS!");

    expect(kit.thumbnailPrompts.portrait9x16).toContain("@TheShadowAlchemist");
    expect(kit.thumbnailPrompts.portrait9x16).toContain("matte-black ergonomic tactical half-mask");
    expect(kit.thumbnailPrompts.portrait9x16).toContain("fractured, severed rectangular chunk");
    expect(kit.thumbnailPrompts.portrait9x16).toContain("seasoned black carbon-steel culinary wok sits sizzling");
    expect(kit.thumbnailPrompts.portrait9x16).not.toContain("white ceramic dinner plate");
    expect(kit.thumbnailPrompts.portrait9x16).toContain("crimson-red ESC keycap");
    expect(kit.thumbnailPrompts.portrait9x16).toContain("Strictly text-free base artwork");
    expect(kit.thumbnailPrompts.portrait9x16).not.toContain("DO NOT EAT THIS!");

    // Separate presentation overlay metadata
    expect(kit.overlayPresentation.defaultHeadline).toBe("DO NOT EAT THIS!");
    expect(kit.overlayPresentation.headlineSuggestions.length).toBeGreaterThanOrEqual(2);

    // Three Distinct Selectable Concepts (16:9 and 9:16) — Unified Main-Dish Hero, Zero Grid Split, Zero White Washout
    const c1 = selectThumbnailPromptForConcept(kit, "OBJECT_VS_FINAL_DISH", "16:9");
    const c2 = selectThumbnailPromptForConcept(kit, "EXTREME_MACRO_TRANSFORMATION", "16:9");
    const c3 = selectThumbnailPromptForConcept(kit, "CHARACTER_PRESENTATION", "16:9");
    expect(c1).not.toBe(c2);
    expect(c2).not.toBe(c3);
    expect(c1).not.toBe(c3);
    expect(c1).toContain("ONE single seamless, continuous 8K hero food photograph");
    expect(c1).toContain("matte-black obsidian ceramic platter");
    expect(c1).not.toContain("50/50 side-by-side split-screen");
    expect(c1).toContain("Strictly text-free base artwork");
    expect(c2).toContain("Two black-gloved hands cracking open");
    expect(c2).toContain("matte-black obsidian ceramic platter");
    expect(c2).not.toContain("white ceramic dinner plate");
    expect(c2).toContain("Strictly text-free base artwork");
    expect(c3).toContain("Primary Hero Focus (70% Foreground)");

    // Hero Food Crack / Extreme Macro (text-free)
    expect(kit.thumbnailPrompts.heroFoodCrack).toBeDefined();
    expect(kit.thumbnailPrompts.heroFoodCrack16x9).toBeDefined();
    expect(kit.thumbnailPrompts.heroFoodCrack).not.toContain("DO NOT EAT THIS!");
    expect(kit.thumbnailPrompts.heroFoodCrack).toContain("Character Asset Reference: @TheShadowAlchemist");
    expect(kit.thumbnailPrompts.heroFoodCrack).toContain("Two black-gloved hands cracking open");
    expect(kit.thumbnailPrompts.heroFoodCrack).toContain("matte-black obsidian ceramic platter");
    expect(kit.thumbnailPrompts.heroFoodCrack).toContain("raw fractured rectangular chunk");

    // Non-Samosa industrial dishes (Conch Seashells Appam & Tiruppur Crepe Torte) NEVER get hardcoded Samosa cheese crack
    const crepeKit = generateSocialLaunchKit({
      id: "cmxfxppvj0001u8ncm3lu3sv4",
      title: "Episode 11: Tiruppur Multicolor Knitted T-Shirt Lays — Rainbow 20-Layer Crepe Torte (ASMR)",
      sourceIdea: "50-Layer High-Density Rainbow Tiruppur Knitted T-Shirt Fabric Lay Stack -> Rainbow 20-Layer Mille-Crepe Torte.",
      visualStyle: "CULINARY_MACRO_ASMR",
      aspectRatio: "PORTRAIT_9_16",
    });
    const crepeC1 = selectThumbnailPromptForConcept(crepeKit, "OBJECT_VS_FINAL_DISH", "16:9");
    const crepeC2 = selectThumbnailPromptForConcept(crepeKit, "EXTREME_MACRO_TRANSFORMATION", "16:9");
    expect(crepeC1).toContain("Rainbow 20-Layer Crepe Torte");
    expect(crepeC1).not.toContain("white ceramic dinner plate");
    expect(crepeC2).toContain("cleanly slices and lifts a crisp layered cross-section");
    expect(crepeC2).not.toContain("molten cheese");

    const conchKit = generateSocialLaunchKit({
      id: "cmxfwwv4g0001u8f02ihkk9eq",
      title: "Episode 10: 30 Giant Conch Seashells, Barnacles & Driftwood — Iridescent Saffron Appam Lace Bowl Banquet (ASMR)",
      sourceIdea: "30 Giant Striped Conch Seashells, Barnacles & Driftwood transformed into Iridescent Saffron Appam Lace Bowl on matte-black obsidian stoneware platter.",
      visualStyle: "CULINARY_MACRO_ASMR",
      aspectRatio: "PORTRAIT_9_16",
    });
    const conchC1 = selectThumbnailPromptForConcept(conchKit, "OBJECT_VS_FINAL_DISH", "16:9");
    const conchC2 = selectThumbnailPromptForConcept(conchKit, "EXTREME_MACRO_TRANSFORMATION", "16:9");
    const conchC4 = selectThumbnailPromptForConcept(conchKit, "PURE_DISH_HERO", "9:16");
    expect(conchKit.youtube.titles[0]).toContain("Conch");
    expect(conchKit.youtube.titles.join(" ")).not.toMatch(/quartz|idiyappam/i);
    expect(conchC1).toContain("glossy striped pink-ivory conch shells");
    expect(conchC2).toContain("Iridescent Saffron Appam Lace Bowl");
    expect(conchC2).toContain("pour a slow-motion cascading ribbon");
    expect(conchC2).not.toMatch(/quartz|idiyappam|molten cheese|tearing/i);
    expect(conchC2).not.toContain("white ceramic dinner plate");
    expect(conchC4).toContain("ONLY 100% the finished Iridescent Saffron Appam Lace Bowl");
    expect(conchC4).toContain("pure pitch-black studio background");
    expect(conchC4).toContain("ZERO chef, ZERO human hands");
    expect(conchC4).toContain("Strictly text-free base artwork");

    // Dual 3-Second Opening Hook Prompts (Pre-Scene Hooks)
    expect(kit.hookPrompts).toBeDefined();
    expect(kit.hookPrompts.optionA_cleaverSlam.title).toContain("Hook Option 1: Acoustic Cleaver Spark Slam");
    expect(kit.hookPrompts.optionA_cleaverSlam.googleFlowPrompt).toContain("0:00 - 0:03");
    expect(kit.hookPrompts.optionA_cleaverSlam.googleFlowPrompt).toContain("violently slam");
    expect(kit.hookPrompts.optionA_cleaverSlam.googleFlowPrompt).toContain("Damascus steel kitchen cleaver");
    expect(kit.hookPrompts.optionB_sizzleDrop.title).toContain("Hook Option 2: Sizzling Pan Drop Teaser");
    expect(kit.hookPrompts.optionB_sizzleDrop.googleFlowPrompt).toContain("0:00 - 0:03");
    expect(kit.hookPrompts.optionB_sizzleDrop.googleFlowPrompt).toContain("scorching-hot");
    expect(kit.thumbnailPrompts.hookOptionA_cleaverSlam).toBeDefined();
    expect(kit.thumbnailPrompts.hookOptionB_sizzleDrop).toBeDefined();
  });

  it("generates YouTube launch suite with high-CTR titles, safety disclaimer and foley notes", () => {
    const kit = generateSocialLaunchKit(sampleProject);

    expect(kit.youtube.titles.length).toBeGreaterThanOrEqual(3);
    expect(kit.youtube.titles[0]).toContain("Mechanical Keyboard");
    expect(kit.youtube.description).toContain(kit.safetyDisclaimer);
    expect(kit.youtube.description).toContain("TIMESTAMPS");
    expect(kit.youtube.description).toContain("SOUND & FOLEY");
    expect(kit.youtube.tags).toContain("Mechanical Keyboard");
    expect(kit.youtube.hashtags).toContain("#ASMR");
  });

  it("generates Instagram Reels launch package with engagement CTA and pinned comment", () => {
    const kit = generateSocialLaunchKit(sampleProject);

    expect(kit.instagram.caption).toContain("Who said mechanical keyboards are only for typing?");
    expect(kit.instagram.caption).toContain(kit.safetyDisclaimer);
    expect(kit.instagram.audioRecommendation).toContain("ASMR");
    expect(kit.instagram.hashtags).toContain("#reels");
    expect(kit.instagram.hashtags).toContain("#asmrfood");
    expect(kit.instagram.pinnedComment).toContain("MENU POLL");
  });

  it("dynamically generates Game Boy Tempura launch kit with authentic retro gaming props and foley", () => {
    const gameboyProject = {
      id: "cmwja2y3t0001u8qgfh5w3gtj",
      title: "The Vintage Game Boy Tempura (ASMR)",
      description: "Episode 2 of Inedible Gourmet ASMR: 20s Viral Rapid ASMR Masterpiece.",
      sourceIdea: "A rogue masked alchemist chef transforms a vintage translucent Game Boy Color into an acoustic tempura masterwork.",
      visualStyle: "CULINARY_MACRO_ASMR",
      aspectRatio: "PORTRAIT_9_16",
      productionAssets: [
        {
          assetType: "CHARACTER",
          name: "The Shadow Alchemist Chef",
          description: "Vintage brass tinker goggles, sleek matte-black half-mask",
        },
      ],
    };

    const kit = generateSocialLaunchKit(gameboyProject);

    expect(kit.thumbnailPrompts.portrait9x16).toContain("@TheShadowAlchemist");
    expect(kit.thumbnailPrompts.portrait9x16).toContain("translucent purple Game Boy Color");
    expect(kit.thumbnailPrompts.portrait9x16).toContain("golden Pokémon 8-bit cartridge slot");
    expect(kit.thumbnailPrompts.portrait9x16).toContain("golden tempura-battered emerald circuit board chips");
    expect(kit.thumbnailPrompts.portrait9x16).toContain("magenta A/B buttons");
    expect(kit.thumbnailPrompts.portrait9x16).not.toContain("Cherry MX");
    expect(kit.thumbnailPrompts.portrait9x16).not.toContain("mechanical keyboard");

    expect(kit.youtube.titles[0]).toContain("Vintage Game Boy");
    expect(kit.youtube.description).toContain("1x Vintage Translucent Purple Game Boy Color");
    expect(kit.youtube.description).toContain("Pokémon Cartridge");
    expect(kit.youtube.hashtags).toContain("#GameBoy");
    expect(kit.youtube.hashtags).toContain("#Tempura");

    expect(kit.instagram.caption).toContain("Who said a vintage Game Boy is only for gaming?");
    expect(kit.instagram.audioRecommendation).toContain("Game Boy Snap");
  });

  it("dynamically generates Vintage Bicycle launch kit with giant Indian catering kadai and jhara skimmer", () => {
    const bicycleProject = {
      id: "cmwk9xl1n0001u8q004v0ob0z",
      title: "Episode 3: The Vintage Bicycle Gourmet Feast (ASMR)",
      description: "60s Gourmet ASMR Masterclass.",
      sourceIdea: "This time we are going to cook the one cycle. the complete bicycle that we use chain, tire, and seat sponge as ingredients. we do all types of cooking preparations like dicing, grating, deep-fry in huge catering kadai.",
      visualStyle: "CULINARY_MACRO_ASMR",
      aspectRatio: "PORTRAIT_9_16",
      productionAssets: [
        {
          assetType: "CHARACTER",
          name: "The Shadow Alchemist Chef",
          description: "Vintage brass tinker goggles, sleek matte-black half-mask",
        },
      ],
    };

    const kit = generateSocialLaunchKit(bicycleProject);

    expect(kit.thumbnailPrompts.portrait9x16).toContain("@TheShadowAlchemist");
    expect(kit.thumbnailPrompts.portrait9x16).toContain("dismantled vintage bicycle");
    expect(kit.thumbnailPrompts.portrait9x16).toContain("colossal 4-foot Indian wedding catering iron kadai");
    expect(kit.thumbnailPrompts.portrait9x16).toContain("colossal 3-foot Indian wedding catering iron perforated skimmer (jhara)");
    expect(kit.thumbnailPrompts.portrait9x16).toContain("golden-crispy deep-fried bicycle chain tempura noodles");
    expect(kit.thumbnailPrompts.portrait9x16).not.toContain("Cherry MX");
    expect(kit.thumbnailPrompts.portrait9x16).not.toContain("mechanical keyboard");

    expect(kit.youtube.titles[0]).toContain("Vintage Bicycle");
    expect(kit.youtube.titles[0]).toContain("Indian Catering Cauldron");
    expect(kit.youtube.description).toContain("1x Vintage Steel Road Bicycle");
    expect(kit.youtube.description).toContain("Colossal Indian Catering Kadai Oil Bath");
    expect(kit.youtube.hashtags).toContain("#Bicycle");
    expect(kit.youtube.hashtags).toContain("#GiantKadai");

    expect(kit.instagram.caption).toContain("Who said a vintage bicycle is only for riding?");
    expect(kit.instagram.caption).toContain("colossal 4-foot Indian wedding catering iron kadai");
    expect(kit.instagram.audioRecommendation).toContain("Giant Kadai Oil Sizzle");
  });

  it("dynamically generates Mountain Quartz & Granite Idiyappam launch kit without keyboard leakage", () => {
    const stoneProject = {
      id: "cmwu6g84a0001u8skiihv186r",
      title: "Episode 7: The Mountain Quartz & Granite Stones Idiyappam Feast (ASMR)",
      description: "60s ASMR Masterclass: Transforming raw quarry stones into South Indian Idiyappam.",
      sourceIdea: "Sourcing raw mountain quartz boulders and granite rocks, crushing with edge-runner mill, scalding mineral flour, extruding with brass flywheel press, and steaming idiyappam.",
      visualStyle: "CULINARY_MACRO_ASMR",
      aspectRatio: "16:9",
      productionAssets: [
        {
          assetType: "CHARACTER",
          name: "The Shadow Alchemist Chef",
          description: "Vintage brass tinker goggles, sleek matte-black half-mask",
        },
      ],
    };

    const kit = generateSocialLaunchKit(stoneProject);

    expect(kit.thumbnailPrompts.landscape16x9).toContain("@TheShadowAlchemist");
    expect(kit.thumbnailPrompts.landscape16x9).toContain("sparkling white mountain quartz crystal boulder");
    expect(kit.thumbnailPrompts.landscape16x9).toContain("translucent optical-quartz silica glass noodle threads");
    expect(kit.thumbnailPrompts.landscape16x9).toContain("tiered polished brass idiyappam steamer pot");
    expect(kit.thumbnailPrompts.landscape16x9).not.toContain("white ceramic dinner plate");
    expect(kit.thumbnailPrompts.landscape16x9).not.toContain("Cherry MX");
    expect(kit.thumbnailPrompts.landscape16x9).not.toContain("mechanical keyboard");
    expect(kit.thumbnailPrompts.heroFoodCrack).toBeDefined();
    expect(kit.thumbnailPrompts.heroFoodCrack).toContain("nest of translucent optical-quartz silica glass noodle threads");
    expect(kit.thumbnailPrompts.heroFoodCrack).toContain("sleek matte-black ceramic serving platter");
    expect(kit.thumbnailPrompts.heroFoodCrack).toContain("raw, jagged sparkling white mountain quartz crystal boulder");

    expect(kit.youtube.titles[0]).toContain("Mountain Quartz & Granite Stones into Idiyappam");
    expect(kit.youtube.titles[1]).toContain("Steamed String Hoppers");
    expect(kit.youtube.titles.join(" ")).not.toContain("Mechanical Keyboard");
    expect(kit.youtube.titles.join(" ")).not.toContain("keyboard");
    expect(kit.youtube.description).toContain("50kg Raw Mountain White Quartz Crystal Boulders");
    expect(kit.youtube.description).toContain("Cast-Brass Extruder Press");
    expect(kit.youtube.hashtags).toContain("#Idiyappam");
    expect(kit.youtube.hashtags).toContain("#QuartzCooking");

    expect(kit.instagram.caption).toContain("Who said mountain quartz and granite stones can't be steamed into delicate idiyappam string hoppers?");
    expect(kit.instagram.caption).not.toContain("mechanical keyboard");
  });

  it("dynamically generates launch kit for an unpredictable future object (Quadcopter Drone Biryani) from storyboard scenes", () => {
    const droneProject = {
      id: "cmw-unpredictable-drone-001",
      title: "Episode 8: The Quadcopter Drone Biryani Feast (ASMR)",
      description: "Harvesting carbon-fiber drone frames and copper brushless motors into Dum Biryani.",
      sourceIdea: "We dismantle a drone in a hangar, slice carbon-fiber propeller blades into saffron basmati rice, sauté motor stators, and layer into a sealed brass handi.",
      visualStyle: "CULINARY_MACRO_ASMR",
      aspectRatio: "16:9",
      scenes: [
        {
          sceneNumber: 1,
          heading: "INT. HANGAR - DAY - HOOK",
          actionSummary: "Slamming quadcopter drone onto steel workbench and snapping rotor arm with sparks.",
          estimatedDurationSeconds: 8,
        },
        {
          sceneNumber: 2,
          heading: "INT. WORKSHOP - DAY - MOTOR DISASSEMBLY",
          actionSummary: "Unscrewing four brushless copper motors and prying neodymium magnet bells.",
          estimatedDurationSeconds: 8,
        },
        {
          sceneNumber: 3,
          heading: "INT. KITCHEN - NIGHT - PROPELLER RICE SHRED",
          actionSummary: "Shaving carbon-fiber propeller blades into paper-thin saffron long-grain rice threads.",
          estimatedDurationSeconds: 8,
        },
        {
          sceneNumber: 4,
          heading: "INT. KITCHEN - NIGHT - MOTOR MASALA SAUTE",
          actionSummary: "Searing copper motor coils and golden capacitor spices in ghee.",
          estimatedDurationSeconds: 8,
        },
        {
          sceneNumber: 5,
          heading: "INT. KITCHEN - NIGHT - DUM HANDI SEAL",
          actionSummary: "Layering carbon rice and copper motors in sealed brass handi pot over glowing coals.",
          estimatedDurationSeconds: 8,
        },
        {
          sceneNumber: 6,
          heading: "INT. KITCHEN - NIGHT - DUM STEAM BREAK",
          actionSummary: "Cutting through flour dough seal on brass handi releasing aromatic cloud of culinary steam.",
          estimatedDurationSeconds: 8,
        },
        {
          sceneNumber: 7,
          heading: "INT. KITCHEN - NIGHT - ROYAL THALI PLATING",
          actionSummary: "Scooping steaming carbon propeller saffron rice and copper motors onto banana leaf thali.",
          estimatedDurationSeconds: 8,
        },
        {
          sceneNumber: 8,
          heading: "INT. KITCHEN - NIGHT - HERO BITE & SPOON LIFT",
          actionSummary: "Lifting brass spoon with steaming drone biryani into camera with chef thumbs-up.",
          estimatedDurationSeconds: 8,
        },
      ],
      productionAssets: [
        {
          assetType: "CHARACTER",
          name: "The Shadow Alchemist Chef",
          description: "Vintage brass tinker goggles, sleek matte-black half-mask",
        },
      ],
    };

    const kit = generateSocialLaunchKit(droneProject);

    // 1. Verifies dynamic object & dish extraction
    expect(kit.youtube.titles[0]).toContain("Quadcopter Drone into Biryani");
    expect(kit.youtube.titles.join(" ")).not.toContain("Mechanical Keyboard");
    expect(kit.youtube.titles.join(" ")).not.toContain("keyboard");

    // 2. Verifies dynamic storyboard timestamps extracted from the 8 scenes
    expect(kit.youtube.description).toContain("0:00 - HANGAR");
    expect(kit.youtube.description).toContain("0:08 - WORKSHOP");
    expect(kit.youtube.description).toContain("0:16 - KITCHEN");
    expect(kit.youtube.description).toContain("0:48 - KITCHEN");

    // 3. Verifies thumbnail prompts reflect drone materials without leakage
    expect(kit.thumbnailPrompts.landscape16x9).toContain("Quadcopter Drone");
    expect(kit.thumbnailPrompts.landscape16x9).not.toContain("Cherry MX");
    expect(kit.thumbnailPrompts.landscape16x9).not.toContain("mechanical keyboard");

    // 4. Verifies dynamic social caption
    expect(kit.instagram.caption).toContain("quadcopter drone");
    expect(kit.instagram.caption).toContain("biryani");
  });

  it("dynamically generates Bulk Vintage Nokia Phones launch kit with authentic street dosa tawa and banana-leaf thali without quartz leakage", () => {
    const nokiaProject = {
      id: "cmwj-nokia-004",
      title: "Episode 4: Bulk Vintage Nokia Mobile Phones Feast (ASMR)",
      description: "60s ASMR Masterclass: Sautéing 15 indestructible Nokia phones on a street dosa tawa into copper ribbon noodles and keypad paneer.",
      sourceIdea: "Dumping 15 vintage Nokia phones, pulverizing PCBs into emerald mixie powder, sautéing copper ribbon noodles on a street dosa tawa, and plating onto banana leaf thali.",
      visualStyle: "CULINARY_MACRO_ASMR",
      aspectRatio: "PORTRAIT_9_16",
      productionAssets: [
        {
          assetType: "CHARACTER",
          name: "The Shadow Alchemist Chef",
          description: "Vintage brass tinker goggles, sleek matte-black half-mask",
        },
      ],
    };

    const kit = generateSocialLaunchKit(nokiaProject);

    // Ref 3: Alchemist Feast features the authentic street dosa tawa from scenes 4-6
    expect(kit.thumbnailPrompts.portrait9x16).toContain("seasoned black iron street dosa tawa sits sizzling");
    expect(kit.thumbnailPrompts.portrait9x16).not.toContain("white ceramic dinner plate");
    expect(kit.thumbnailPrompts.portrait9x16).not.toContain("quartz");
    expect(kit.thumbnailPrompts.portrait9x16).not.toContain("granite");

    // Ref 4: Hero Food Crack features the contrasting banana-leaf lined brass thali from scenes 7-8
    expect(kit.thumbnailPrompts.heroFoodCrack).toContain("traditional Indian embossed brass serving thali platter lined with a vibrant fresh green banana leaf");
    expect(kit.thumbnailPrompts.heroFoodCrack).toContain("copper ribbon noodles");
    expect(kit.thumbnailPrompts.heroFoodCrack).not.toContain("quartz");
    expect(kit.thumbnailPrompts.heroFoodCrack).not.toContain("granite");

    expect(kit.youtube.titles[0]).toContain("Nokia");
  });

  it("compiles Pre-Scene Hook prompts through the master engine with [@Character] lock, cinematography, and I2V motion", () => {
    const kit = generateSocialLaunchKit(sampleProject);

    expect(kit.hookPrompts?.optionA_cleaverSlam.fluxStillPrompt).toContain("Subject: [@TheShadowAlchemist]");
    expect(kit.hookPrompts?.optionA_cleaverSlam.fluxStillPrompt).toContain("Cinematography: Shot on 85mm f/1.8 macro probe lens");
    expect(kit.hookPrompts?.optionA_cleaverSlam.fluxStillPrompt).toContain("Strict Aesthetics:");
    expect(kit.hookPrompts?.optionA_cleaverSlam.videoMotionPrompt).toContain("Subject: [@TheShadowAlchemist]");
    expect(kit.hookPrompts?.optionA_cleaverSlam.videoMotionPrompt).toContain("Action & Dynamics:");
    expect(kit.hookPrompts?.optionA_cleaverSlam.videoMotionPrompt).toContain("-1dB");
    expect(kit.hookPrompts?.optionB_sizzleDrop.fluxStillPrompt).toContain("[@TheShadowAlchemist]");
    expect(kit.hookPrompts?.optionB_sizzleDrop.videoMotionPrompt).toContain("-1dB");
  });

  it("removes unrelated creator tags and unconfirmed credits while honoring user-confirmed credits and configurable disclosures", () => {
    const defaultKit = generateSocialLaunchKit(sampleProject);

    expect(defaultKit.youtube.tags).not.toContain("Bayashi ASMR");
    expect(defaultKit.youtube.tags).not.toContain("Zach Choi ASMR");
    expect(defaultKit.youtube.description).not.toContain("CineFlow AI Studio");
    expect(defaultKit.youtube.description).not.toContain("Google Flow & Veo");
    expect(defaultKit.youtube.description).not.toContain("CineFlow Audio Lab");
    expect(defaultKit.confirmedCredits).toEqual([]);
    expect(defaultKit.syntheticDisclosure.enabled).toBe(true);
    expect(defaultKit.youtube.description).toContain(DEFAULT_SYNTHETIC_DISCLOSURE_REMINDER);

    const customKit = generateSocialLaunchKit({
      ...sampleProject,
      launchOptions: {
        selectedConcept: "OBJECT_VS_FINAL_DISH",
        confirmedCredits: ["Visuals by Shadow Studio", "Sound by Custom Foley Lab"],
        safetyDisclaimer: {
          enabled: true,
          customText: "FICTIONAL PROP ARTWORK — DO NOT HEAT ELECTRONICS.",
        },
        syntheticDisclosure: {
          enabled: false,
        },
      },
    });

    expect(customKit.selectedConcept).toBe("OBJECT_VS_FINAL_DISH");
    expect(customKit.youtube.description).toContain("Visuals by Shadow Studio · Sound by Custom Foley Lab");
    expect(customKit.youtube.description).toContain("FICTIONAL PROP ARTWORK — DO NOT HEAT ELECTRONICS.");
    expect(customKit.youtube.description).not.toContain(DEFAULT_SYNTHETIC_DISCLOSURE_REMINDER);
    expect(customKit.instagram.caption).toContain("FICTIONAL PROP ARTWORK — DO NOT HEAT ELECTRONICS.");
  });

  it("validates object name, quantity, dish consistency, and text-free thumbnail artwork via validateLaunchMetadata", () => {
    const nokiaKit = generateSocialLaunchKit({
      id: "cmwj-nokia-val",
      title: "Episode 9: Cooking 25 Vintage Nokia Phones into Biryani (ASMR)",
      sourceIdea: "Cooking 25 indestructible Nokia phones into street dum biryani.",
      workflowModule: "inedible-kitchen",
    });

    expect(nokiaKit.expectedQuantity).toBe("25");
    expect(nokiaKit.youtube.titles[0]).toContain("25");
    expect(nokiaKit.youtube.description).toContain("25x Indestructible Vintage Nokia Phones");
    expect(nokiaKit.metadataValidation.isValid).toBe(true);
    expect(nokiaKit.metadataValidation.issues.length).toBe(0);

    const mismatched = validateLaunchMetadata({
      heroObject: "Vintage Nokia Phones",
      expectedQuantity: "25",
      dishName: "Biryani",
      titles: ["I Cooked 15 Mechanical Keyboards into Tempura"],
      description: "Cooking 15 vintage phones with no dish mentioned.",
      thumbnailPrompt: "DO NOT EAT THIS! A plate of tempura.",
    });

    expect(mismatched.isValid).toBe(false);
    const codes = mismatched.issues.map((i) => i.code);
    expect(codes).toContain("MISSING_OBJECT_IN_TITLE");
    expect(codes).toContain("MISSING_OBJECT_IN_THUMBNAIL");
    expect(codes).toContain("QUANTITY_MISMATCH");
    expect(codes).toContain("MISSING_DISH_IN_TITLE");
    expect(codes).toContain("TEXT_IN_THUMBNAIL_PROMPT");
  });

  it("keeps non-Inedible workflows isolated with clean 3-concept text-free thumbnail prompts", () => {
    const ghibliKit = generateSocialLaunchKit({
      id: "ghibli-isolated-kit",
      title: "The Lantern Keeper of Moss Valley",
      sourceIdea: "A gentle clockmaker repairs a forgotten mountain shrine.",
      workflowModule: "ghibli-storytelling",
      visualStyle: "STUDIO_GHIBLI_HAND_PAINTED",
    });

    expect(ghibliKit.youtube.description).not.toContain("CineFlow");
    expect(ghibliKit.youtube.description).not.toContain("The Shadow Alchemist");
    expect(ghibliKit.thumbnailPrompts.landscape16x9).toContain("Strictly text-free base artwork");
    expect(ghibliKit.concepts.OBJECT_VS_FINAL_DISH.landscape16x9).not.toBe(
      ghibliKit.concepts.EXTREME_MACRO_TRANSFORMATION.landscape16x9,
    );
    expect(ghibliKit.concepts.PURE_DISH_HERO.portrait9x16).toContain("Focus strictly 100%");
    expect(ghibliKit.metadataValidation.isValid).toBe(true);

    // Concept 1 (OBJECT_VS_FINAL_DISH) enforces Ep-11 style appetizing food hierarchy & bans floating whisks/spoons inside food
    const watchKit = generateSocialLaunchKit({
      id: "watch-thumb-test",
      title: "Episode 12: Pocket Watch Honeycomb Tart (ASMR)",
      sourceIdea: "Antique Brass Pocket Watch -> Golden Saffron Honeycomb Tart",
      workflowModule: "inedible-kitchen",
      launchOptions: { dishNameOverride: "Golden Saffron Honeycomb Tart" },
    });
    expect(watchKit.concepts.OBJECT_VS_FINAL_DISH.portrait9x16).toContain("Upper Hero Centerpiece");
    expect(watchKit.concepts.OBJECT_VS_FINAL_DISH.portrait9x16).toContain("Lower Foreground Origin Anchor");
    expect(watchKit.concepts.OBJECT_VS_FINAL_DISH.portrait9x16).toContain("NO floating whisks or spoons stuck inside food");
  });

  it("upgrades Hook Option 1 & Hook Option 2 for Episode 14 high-contrast patisserie & ASMR pacing", () => {
    const billiardKit = generateSocialLaunchKit({
      id: "ep14-hook-verify",
      title: "Episode 14: 25 Glossy Red Billiard Balls & Chalk — Ruby Mirror-Glaze Red Velvet Lava Spheres (ASMR)",
      sourceIdea: "25 Glossy Red & Striped Billiard Balls & Blue Chalk -> Ruby Mirror-Glaze Red Velvet & White Mascarpone Lava Spheres",
      visualStyle: "CULINARY_MACRO_ASMR",
      workflowModule: "inedible-kitchen",
      aspectRatio: "PORTRAIT_9_16",
    });
    expect(billiardKit.hookPrompts.optionA_cleaverSlam.fluxStillPrompt).toContain("hands only");
    expect(billiardKit.hookPrompts.optionA_cleaverSlam.googleFlowPrompt).not.toContain("prime butcher meat");
    expect(billiardKit.hookPrompts.optionB_sizzleDrop.title).toContain("Glaze Pour & Cross-Section Slice Reveal");
    expect(billiardKit.hookPrompts.optionB_sizzleDrop.videoMotionPrompt).toContain("0.2s quiet micro-pauses");
    expect(billiardKit.hookPrompts.optionB_sizzleDrop.googleFlowPrompt).toContain("SILKY POUR");
    expect(billiardKit.hookPrompts.optionB_sizzleDrop.googleFlowPrompt).not.toContain("scorching-hot");
  });
});
