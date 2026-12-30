interface FoyerOffPart {
  readonly id: string;
  readonly label: string;
  readonly reason: string;
}

declare const __FOYER_BUILD__: {
  readonly foyer: string;
  readonly t3: string;
  readonly builtAt: string;
  readonly offSlots: ReadonlyArray<FoyerOffPart>;
  readonly offCapabilities: ReadonlyArray<FoyerOffPart>;
};
declare const __FOYER_DEFAULTS__: unknown;
