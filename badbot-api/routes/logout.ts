import { prisma } from "../base/prisma";
export default async function Logout(req: any, res: any){
    if (req.query.all) {
        await prisma.users_Tokens.deleteMany({
            where: {
              user: res.locals.user_id,
            },
          });
        return res.json({ success: "all" });
    }

    await prisma.users_Tokens.deleteMany({
        where: {
          id: req.headers.authorization,
        },
      });
    return res.json({ success: true });
}