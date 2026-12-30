import { Router } from "..";
import { loadAllRoutes } from "../_utils/utils";

const RELOAD_SECRET: string = "****"; // Removed to protect BadBot's feelings. ❤️

Router.set("reload", function (request, response) {
  // The placeholder must never work as a password, so the route stays closed until a real secret is set.
  if (RELOAD_SECRET === "****" || request.body.secret !== RELOAD_SECRET)
    return response.json({ error: "You don't look like someone that can use this route you this silly!!!" });

  loadAllRoutes();
  return response.json({ status: "Reloading!!" });
});
