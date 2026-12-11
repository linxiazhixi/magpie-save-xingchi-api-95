import { dashboardHost } from "./dashboard-host.js";

export default {
  id: "90-auto-compact",
  server: async (input, options) => {
    dashboardHost(input, options);
    return {};
  },
};
