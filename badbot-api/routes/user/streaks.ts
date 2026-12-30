import moment from "moment";
import { prisma } from "../../base/prisma";

export const streak_list = [
    100,
    200,
    300,
    400,
    500,
    600,
    700,
    800,
    900,
    1000
]
export default async function Streaks(_req: any, res: any) {
    let doc = await prisma.user.findUnique({where: {id : res.locals.user_id}});
    if (!doc) return res.status(500).json({ success: false, error: 500, message: "user is not found" });
    if (!doc.streak_count) doc.streak_count = 0;

    res.json(streak_list.map((streak, index) => ({
        prize: streak,
        taken: moment(doc?.next_daily).isAfter(moment().subtract(1, "days")) && (index + 1) <= doc?.streak_count!
    })))
}