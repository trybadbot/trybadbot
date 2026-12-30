import { Request, Response } from "express";
import { prisma } from "../../base/prisma";
import { Embeds, sentEmbeds } from "@prisma/client";

type EmbedWithSent = Embeds & { sent?: sentEmbeds[] };

export default async function GuildEmbeds(req: Request, res: Response) {
    const result: EmbedWithSent[] = await prisma.embeds.findMany({
        where: {
            guild: req.params.guild_id,
        },
    });

    const sent = await prisma.sentEmbeds.findMany({
        where: {
            guildId: req.params.guild_id,
            date: {
                gt: new Date(Date.now() - 365 * 24 * 60 * 60 * 1000)
            }      
        },
    });

    for (let i = 0; i < result.length; i++) {
        result[i].sent = sent.filter(
            (e) => e.embedId === String(result[i].id).padStart(32, "0")
        );
        if (!result[i].sent?.length) {
            result[i].sent = sent;
        }
    }

    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    res.json(result);
}
