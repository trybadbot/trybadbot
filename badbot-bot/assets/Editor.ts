import { MessageContent } from "eris";

type Variables = [key: string, value: string][];

const applyVariables = (content: string | undefined, variables?: Variables): string | undefined => {
    if(!content) return undefined;
    if(!variables) return content;

    for (var i = 0; i < variables.length; i++) {
        content = content.replaceAll(variables[i][0], variables[i][1])
    }

    return content;
}

export function Editor(content: EditorContent, ...variables: Variables): MessageContent {
    if (typeof content === "string") return { content: applyVariables(content, variables) || content };
    if (content.type.toLowerCase() === "message") return { content: applyVariables(content.content, variables) };
    return {
        content: applyVariables(content.content, variables)?.substring(0, 2000),
        embed: {
            ...content.embed,
            title: applyVariables(content.embed.title, variables)?.substring(0, 256),
            description: applyVariables(content.embed?.description, variables)?.substring(0, 4096),
            fields: content.embed?.fields?.map(field => ({ ...field, value: applyVariables(field.value, variables)! })).slice(0, 25),
            // assuming the embed color will be return as hex color in front-end
            color: parseInt(String(content.embed?.color).replace('#', '0x')),
            footer: { ...content.embed.footer, text: applyVariables(content.embed.footer.text, variables)! },
            author: { ...content.embed.author, name: applyVariables(content.embed.author.name, variables)! }
        }
    }
}

export interface EditorContent {
    content: string;
    type: "message" | "embed";
    embed: EditorContentEmbed
}

interface EditorContentEmbed {
    author: { name: string, icon_url: string, url: string };
    color: number;
    description: string;
    fields: { name: string, value: string, inline: boolean }[];
    footer: { text: string, icon_url: string };
    image: { url: string };
    thumbnail: { url: string };
    title: string;
    url: string;
}