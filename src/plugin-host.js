import { dashboardHost } from "./dashboard-host.js";

export default {
  id: "magpie-save-xingchi-api-95",
  server: async (input, options) => {
    dashboardHost(input, options);
    return {};
  },
};
