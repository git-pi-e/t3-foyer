import type { FleetCore, FleetRouter } from "../fleetTypes";

const router: FleetRouter = { state: { location: { href: "" } }, navigate: async () => {} };

export const fleetCore = (): FleetCore | null => null;
export const useFleetRouter = () => router;
