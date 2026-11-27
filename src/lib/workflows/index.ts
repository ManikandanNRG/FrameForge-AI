export * from "./types";
export * from "./registry";
export {
  inedibleKitchenModule,
  INEDIBLE_KITCHEN_DEFAULT_PROFILE,
  isInedibleKitchenIdea,
} from "./modules/inedible-kitchen";
export {
  ghibliStorytellingModule,
  GHIBLI_DEFAULT_PROFILE,
  historicalDocumentaryModule,
  HISTORICAL_DOCUMENTARY_DEFAULT_PROFILE,
  wildlifeDocumentaryModule,
  WILDLIFE_DOCUMENTARY_DEFAULT_PROFILE,
  generalCinemaModule,
  GENERAL_CINEMA_DEFAULT_PROFILE,
  createCustomWorkflowModule,
} from "./modules/declarative-modules";
