import type { Location, Navigation } from "../types";

const nothing = () => {};
const navigation: Navigation = {
  openThread: nothing,
  openHome: nothing,
  openStock: nothing,
  openView: nothing,
  closeView: nothing,
  addProject: nothing,
  newThread: async () => "failed",
};
const location: Location = { view: null, path: "/" };

export const useNavigation = () => navigation;
export const useLocation = () => location;
