import { dashboardHost } from "./dashboard-host.js";

export default {
  id: "magpie-xingchi-90-autocompact",
  server: async (input, options) => {
    dashboardHost(input, options);
    return {};
  },
};
