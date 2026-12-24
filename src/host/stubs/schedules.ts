import type { FoyerSchedule, Loaded } from "../types";

const nothing: Loaded<ReadonlyArray<FoyerSchedule>> = {
  data: null,
  error: "This T3 Code version changed its scheduled tasks.",
  loading: false,
  refresh: () => {},
};

export const useSchedules = () => nothing;
export const useRunSchedule = () => async () => false;
