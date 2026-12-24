interface FoyerOffPart {
  readonly id: string;
  readonly label: string;
  readonly reason: string;
}

declare const __FOYER_BUILD__: {
  readonly foyer: string;
  readonly t3: string;
  readonly builtAt: string;
  /** Where the source lives on the machine that built it. */
  readonly folder: string;
  readonly offSlots: ReadonlyArray<FoyerOffPart>;
  readonly offCapabilities: ReadonlyArray<FoyerOffPart>;
};
declare const __FOYER_DEFAULTS__: unknown;
