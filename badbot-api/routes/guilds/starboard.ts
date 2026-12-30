import { Request, Response } from 'express';
import { prisma } from '../../base/prisma';
import { redis } from '../../base/redis';
import { sendSafeError } from '../../_utils/httpErrors';

export async function createStarboard(req: Request, res: Response) {
    try {
        const created = await prisma.starboard.create({
            data: {
                guild: req.params.guild_id,
                name: req.body.name ?? "new starboard",
                allowed_channels: req.body.allowed_channels,
                allowed_roles: req.body.allowed_roles,
                channel: req.body.channel,
                content: JSON.stringify(req.body.content),
                emoji: JSON.stringify(req.body.emoji),
                ignore_self_reaction: req.body.ignoreSelfReaction,
                react_to_starboard: req.body.reactToStarboard,
                reaction_count: req.body.reaction_count,
            }
        })
    
        await redis.unlink(`guild_${req.params.guild_id}`)
    
        return res.json(created);
    } catch (err) {
        console.error(err);
        return res.status(401).json({ error: true, message: "error while creating starboard" });
    }
}

export async function updateStarboard(req: Request, res: Response) {
    try {
        const updated = await prisma.starboard.update({
            where: { id: req.params.id },
            data: {
                allowed_channels: req.body.allowed_channels || undefined,
                allowed_roles: req.body.allowed_roles || undefined,
                channel: req.body.channel || undefined,
                content: req.body.content || undefined,
                emoji: req.body.emoji || undefined,
                ignore_self_reaction: req.body.ignore_self_reaction,
                react_to_starboard: req.body.react_to_starboard,
                reaction_count: req.body.reaction_count,
                name: req.body.name
            }
        })
    
        await redis.unlink(`guild_${req.params.guild_id}`)
    
        return res.json(updated);
    } catch (err) {
        // Was `res.status(401).send(err)`: a failed update answered with the Prisma error verbatim —
        // database host, container path and the offending query — under a status that made the
        // dashboard log the user out.
        return sendSafeError(res, "starboard:update", err, { guild: req.params.guild_id, id: req.params.id });
    }
}

export async function deleteStarboard(req: Request, res: Response) {
    try {
        await prisma.starboard.delete({
            where: { id: req.params.id }
        });

        await redis.unlink(`guild_${req.params.guild_id}`)
        
        return res.json({ error: false });
    } catch (err) {
        return res.status(404).json({ error: true, message: "error while deleting starboard" });
    }
}