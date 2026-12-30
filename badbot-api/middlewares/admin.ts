import configs from "../configs";
import { safeEqual } from "../_utils/safeEqual";

export default async function auth(req: any, res: any, next: any) {
  if (!req.headers.authorization) return res.status(403).json({ error: 403, message: "This path requires login" });

  if(safeEqual(req.headers.authorization, configs.admin) && ["POST", "GET", "PATCH"].includes(req.method)) return next();
  
  return res.status(401).json({error: 401, message: "Authorization failed"});

}