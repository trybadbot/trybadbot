import { z } from 'zod';

const ACTION_TYPES = {
    BUTTON: 2,
    SELECT_MENU: 3
} as const;

const STYLE_TYPES = {
    Primary: 1,
    Secondary: 2,
    Success: 3,
    Danger: 4
} as const;

export const EditorEmbedSchema = z.object({
    title: z.string().optional(),
    description: z.string().optional(),
    author: z.object({
        name: z.string().max(256),
        icon_url: z.string().url(),
        url: z.string().url()
    }).optional(),
    footer: z.object({
        text: z.string().max(2048, { message: "title too long" }).optional(),
        icon_url: z.string().url()
    }).optional(),
    image: z.object({
        url: z.string().url()
    }).optional(),
    thumbnail: z.object({
        url: z.string().url()
    }).optional(),
    color: z.number(),
    fields: z.array(z.object({
        name: z.string().max(256, { message: "name too long!" }),
        value: z.string().max(1024, { message: "value too long" }),
        inline: z.boolean()
    })).optional()
})

export const MessageBuilderSchema = z.object({
    access: z.string(),
    embed: z.object({
        embed: EditorEmbedSchema,
        content: z.string().optional(),
        guild: z.string(),
        id: z.string(),
        name: z.string(),
        reactions: z.array(z.object({
            id: z.string(),
            type: z.nativeEnum(ACTION_TYPES),
            style: z.nativeEnum(STYLE_TYPES),
            options: z.array(z.object({
                label: z.string().max(80),
                description: z.string().max(100).optional(),
                emoji: z.object({
                    id: z.string().optional(),
                    custom: z.boolean().optional(),
                    native: z.string().emoji("must be a valid emoji")
                }).optional(),
                response: EditorEmbedSchema
            }))
        }))
    })
});

// Shape only — Discord is the authority on whether a token actually works. This exists to reject
// obvious garbage before spending two round-trips on the Discord API.
export const PremiumBotTokenSchema = z
    .string()
    .trim()
    .regex(/^[\w-]{20,}\.[\w-]{5,}\.[\w-]{20,}$/, { message: "invalid_token" });