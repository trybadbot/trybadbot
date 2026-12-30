import { Request, Response } from 'express';
import configs from '../../configs';
import S3 from 'aws-sdk/clients/s3';
import { randomId } from '../../_utils/utils';
import mime from 'mime';
import { prisma } from '../../base/prisma';
import { User } from '@prisma/client';

const bucket = new S3(configs.aws);

export async function MembershipBackground(req: Request, res: Response) {
    if (!req.files || Object.keys(req.files).length === 0) {
        return res.status(400).json({ error: true, message: "no file provided" });
    }
    const file = req.files.file;
    // @ts-ignore
    if ('mimetype' in file && !file.mimetype.includes('image')) {
        return res.status(400).json({ error: true, message: "File type not supported" });
    }

    if (!['id', 'profile'].includes(req.body.type)) {
        return res.status(400).json({ error: true, message: "module type not supported" });
    }

    const doc: User = res.locals.membership;
    // @ts-ignore
    const fileName = `a_${randomId(10)}.${mime.getExtension(file.mimetype).replace("jpeg", "jpg")}`;

    if ("data" in file) {
        try {
            // upload background to aws
            await bucket.putObject({
                Bucket: "probot.media",
                Key: `membership/${fileName}`,
                Body: file.data,
                ContentType: file.mimetype,
                ACL: "public-read"
            }).promise();

            // register background in background table
            const bg = await prisma.background.create({
                data: {
                    ownerid: doc.id,
                    filename: fileName,
                    name: fileName,
                    hidden: 1,
                    store: req.body.type
                },
                select: { filename: true, price: true, name: true }
            })

            // change background for this user
            const current = req.body.type === "id" ? "current_id_bg" : "current_bg";
            if (!doc.ownedbgs) doc.ownedbgs = "1";

            await prisma.user.update({
                where: { id: res.locals.user_id },
                data: {
                    [current]: bg.filename,
                    [req.body.type + "_noColor"]: !!req.body.nocolor
                }
            })
            return res.status(200).json({ error: false, message: `https://probot.media/membership/${fileName}` })
        } catch (error) {
            console.error(error);
            return res.status(400).json({ error: true, message: "Error while uploading" })
        }
    }
    return res.status(500).json({ error: true, message: "Internal Server Error" });
}

export async function MembershipUserBackgrounds(_req: Request, res: Response) {
    try {
        const profileBg = await prisma.background.findFirst({
            where: { ownerid: res.locals.user_id, store: "profile" },
            orderBy: { id: "desc" }
        });
        const idBg = await prisma.background.findFirst({
            where: { ownerid: res.locals.user_id, store: "id" },
            orderBy: { id: "desc" }
        });
        return res.json({
            profile: profileBg ? `https://probot.media/membership/${profileBg.name}` : null,
            id: idBg ? `https://probot.media/membership/${idBg.name}` : null
        });
    } catch (error: any) {
        console.error(error);
        return res.status(401).json({ error: true, message: "Error while getting user backgrounds" })
    }
}

export async function UpdateMembershipBackground(req: Request, res: Response) {
    if (!['profile', 'id'].includes(req.body.type)) return res.status(401).json({ error: true, message: "not allowed type" });
    const current = req.body.type === "id" ? "current_id_bg": "current_bg";
    try {
        const bg = await prisma.background.findFirst({
            where: { ownerid: res.locals.user_id, store: req.body.type },
            orderBy: { id: "desc" }
        })
        if (!bg) return res.status(404).json({ error: true, message: "cant find background for user" });

        await prisma.user.update({
            where: { id: res.locals.user_id },
            data: {
                [current]: bg.filename,
                [req.body.type + "_noColor"]: !!req.body.nocolor
            }
        });

        return res.json({ error: false, message: "updated background" });
    } catch (error) {
        console.error(error);
        return res.status(401).json({ error: true, message: "Error while updating background" });
    }
}