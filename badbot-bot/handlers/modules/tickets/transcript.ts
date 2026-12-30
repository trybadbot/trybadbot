import Logger from '@ayanaware/logger';
import { TextChannel, Message, User } from "eris";
import bot from "../../../base/bot";

const logger = Logger.get();

type TranscriptFormat = 'html' | 'json' | 'text';

interface TranscriptMessage {
    id: string;
    author: {
        id: string;
        username: string;
        discriminator: string;
        avatar: string | null;
        bot: boolean;
    };
    content: string;
    timestamp: Date;
    attachments: {
        filename: string;
        url: string;
        contentType?: string;
    }[];
    embeds: any[];
    reactions: {
        emoji: string;
        count: number;
    }[];
    referencedMessage?: {
        id: string;
        author: string;
        content: string;
    };
}

interface TranscriptData {
    guildName: string;
    guildId: string;
    guildIcon: string;
    channelName: string;
    channelId: string;
    ticketNumber: number;
    ticketCreator: string;
    ticketCreatorId: string;
    panelName: string;
    topic: string;
    createdAt: Date;
    closedAt: Date;
    messages: TranscriptMessage[];
    messageCount: number;
}

export async function generateTranscript(
    channel: TextChannel,
    ticket: any,
    panel: any,
    format?: TranscriptFormat
): Promise<{ buffer: Buffer; extension: string }> {
    try {
        // Fetch all messages (up to 1000)
        const messages = await fetchAllMessages(channel, 1000);

        // Process messages
        const processedMessages = processMessages(messages);

        // Get guild info
        const guild = channel.guild;

        // Get creator info
        let creator: User | null = null;
        try {
            creator = bot.users.get(ticket.creator_id) || await bot.getRESTUser(ticket.creator_id);
        } catch { }

        // Build transcript data
        const transcriptData: TranscriptData = {
            guildName: guild.name,
            guildId: guild.id,
            guildIcon: guild.iconURL || '',
            channelName: channel.name,
            channelId: channel.id,
            ticketNumber: ticket.ticket_number,
            ticketCreator: creator ? `${creator.username}#${creator.discriminator}` : ticket.creator_id,
            ticketCreatorId: ticket.creator_id,
            panelName: panel?.name || 'Unknown',
            topic: ticket.topic || '',
            createdAt: ticket.created_at,
            closedAt: ticket.closed_at || new Date(),
            messages: processedMessages,
            messageCount: processedMessages.length
        };

        // Determine format from panel settings or parameter
        const transcriptFormat: TranscriptFormat = format || panel?.transcript_format || 'html';

        // Generate transcript in the appropriate format
        switch (transcriptFormat) {
            case 'json':
                return {
                    buffer: Buffer.from(generateJSON(transcriptData), 'utf-8'),
                    extension: 'json'
                };
            case 'text':
                return {
                    buffer: Buffer.from(generatePlainText(transcriptData), 'utf-8'),
                    extension: 'txt'
                };
            case 'html':
            default:
                return {
                    buffer: Buffer.from(generateHTML(transcriptData), 'utf-8'),
                    extension: 'html'
                };
        }

    } catch (err: any) {
        logger.error("[Tickets] Error generating transcript:", err);
        throw err;
    }
}

async function fetchAllMessages(channel: TextChannel, limit: number): Promise<Message[]> {
    const allMessages: Message[] = [];
    let lastId: string | undefined;

    while (allMessages.length < limit) {
        const options: any = { limit: 100 };
        if (lastId) options.before = lastId;

        const messages = await channel.getMessages(options);
        if (messages.length === 0) break;

        allMessages.push(...messages);
        lastId = messages[messages.length - 1].id;

        if (messages.length < 100) break;
    }

    // Sort by timestamp (oldest first)
    return allMessages.sort((a, b) =>
        new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
    );
}

function processMessages(messages: Message[]): TranscriptMessage[] {
    return messages.map(msg => ({
        id: msg.id,
        author: {
            id: msg.author.id,
            username: msg.author.username,
            discriminator: msg.author.discriminator,
            avatar: msg.author.avatarURL,
            bot: msg.author.bot
        },
        content: msg.content,
        timestamp: new Date(msg.timestamp),
        attachments: msg.attachments.map(att => ({
            filename: att.filename,
            url: att.url,
            contentType: att.content_type
        })),
        embeds: msg.embeds.map(embed => ({
            title: embed.title,
            description: embed.description,
            color: embed.color,
            fields: embed.fields,
            footer: embed.footer,
            author: embed.author,
            image: embed.image,
            thumbnail: embed.thumbnail
        })),
        reactions: Object.entries(msg.reactions || {}).map(([emoji, data]) => ({
            emoji: emoji.startsWith('image:') ? `<:emoji:${emoji.replace('image:', '')}>` : emoji,
            count: data.count
        })),
        referencedMessage: msg.messageReference ? {
            id: msg.messageReference.messageID || '',
            author: 'Unknown',
            content: ''
        } : undefined
    }));
}

// ============ JSON FORMAT ============

function generateJSON(data: TranscriptData): string {
    // Calculate participants
    const participantMap = new Map<string, { id: string; username: string; discriminator: string; bot: boolean; messageCount: number }>();
    for (const msg of data.messages) {
        const existing = participantMap.get(msg.author.id);
        if (existing) {
            existing.messageCount++;
        } else {
            participantMap.set(msg.author.id, {
                id: msg.author.id,
                username: msg.author.username,
                discriminator: msg.author.discriminator,
                bot: msg.author.bot,
                messageCount: 1
            });
        }
    }

    const jsonOutput = {
        metadata: {
            guild: {
                id: data.guildId,
                name: data.guildName,
                icon: data.guildIcon
            },
            channel: {
                id: data.channelId,
                name: data.channelName
            },
            ticket: {
                number: data.ticketNumber,
                topic: data.topic || null,
                panel: data.panelName
            },
            creator: {
                id: data.ticketCreatorId,
                name: data.ticketCreator
            },
            timestamps: {
                created: data.createdAt,
                closed: data.closedAt
            },
            messageCount: data.messageCount
        },
        participants: Array.from(participantMap.values()).sort((a, b) => b.messageCount - a.messageCount),
        messages: data.messages.map(msg => ({
            id: msg.id,
            author: {
                id: msg.author.id,
                username: msg.author.username,
                discriminator: msg.author.discriminator,
                bot: msg.author.bot
            },
            content: msg.content,
            timestamp: msg.timestamp,
            attachments: msg.attachments,
            embeds: msg.embeds,
            reactions: msg.reactions,
            replyTo: msg.referencedMessage?.id || null
        }))
    };

    return JSON.stringify(jsonOutput, null, 2);
}

// ============ PLAIN TEXT FORMAT ============

function generatePlainText(data: TranscriptData): string {
    const formatTimestamp = (date: Date) => {
        return date.toLocaleString('en-US', {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
        });
    };

    const formatTime = (date: Date) => {
        return date.toLocaleTimeString('en-US', {
            hour: '2-digit',
            minute: '2-digit'
        });
    };

    const lines: string[] = [];

    // Header
    lines.push('='.repeat(60));
    lines.push(`TICKET #${String(data.ticketNumber).padStart(4, '0')} TRANSCRIPT`);
    lines.push('='.repeat(60));
    lines.push('');
    lines.push(`Server:    ${data.guildName}`);
    lines.push(`Channel:   #${data.channelName}`);
    lines.push(`Panel:     ${data.panelName}`);
    lines.push(`Creator:   ${data.ticketCreator} (${data.ticketCreatorId})`);
    lines.push(`Topic:     ${data.topic || 'None'}`);
    lines.push('');
    lines.push(`Created:   ${formatTimestamp(new Date(data.createdAt))}`);
    lines.push(`Closed:    ${formatTimestamp(new Date(data.closedAt))}`);
    lines.push(`Messages:  ${data.messageCount}`);
    lines.push('');
    lines.push('-'.repeat(60));
    lines.push('MESSAGES');
    lines.push('-'.repeat(60));
    lines.push('');

    // Messages
    for (const msg of data.messages) {
        const timestamp = formatTime(new Date(msg.timestamp));
        const author = msg.author.bot ? `[BOT] ${msg.author.username}` : msg.author.username;

        // Content
        if (msg.content) {
            lines.push(`[${timestamp}] ${author}: ${msg.content}`);
        }

        // Attachments
        for (const att of msg.attachments) {
            lines.push(`[${timestamp}] ${author}: [Attachment: ${att.filename}] ${att.url}`);
        }

        // Embeds (simplified)
        for (const embed of msg.embeds) {
            if (embed.title || embed.description) {
                lines.push(`[${timestamp}] ${author}: [Embed${embed.title ? `: ${embed.title}` : ''}]`);
                if (embed.description) {
                    lines.push(`           ${embed.description.substring(0, 100)}${embed.description.length > 100 ? '...' : ''}`);
                }
            }
        }

        // Reactions
        if (msg.reactions.length > 0) {
            const reactionStr = msg.reactions.map(r => `${r.emoji} x${r.count}`).join(', ');
            lines.push(`           Reactions: ${reactionStr}`);
        }
    }

    // Footer
    lines.push('');
    lines.push('-'.repeat(60));
    lines.push(`Transcript generated by BadBot - ${formatTimestamp(new Date())}`);
    lines.push('-'.repeat(60));

    return lines.join('\n');
}

// ============ HTML FORMAT ============

function generateHTML(data: TranscriptData): string {
    const formatTimestamp = (date: Date) => {
        return date.toLocaleString('en-US', {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
        });
    };

    const escapeHtml = (text: string) => {
        return text
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    };

    const formatContent = (content: string) => {
        let formatted = escapeHtml(content);

        // Discord markdown parsing
        // Bold
        formatted = formatted.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
        // Italic
        formatted = formatted.replace(/\*(.+?)\*/g, '<em>$1</em>');
        formatted = formatted.replace(/_(.+?)_/g, '<em>$1</em>');
        // Underline
        formatted = formatted.replace(/__(.+?)__/g, '<u>$1</u>');
        // Strikethrough
        formatted = formatted.replace(/~~(.+?)~~/g, '<del>$1</del>');
        // Code block
        formatted = formatted.replace(/```(.+?)```/gs, '<pre><code>$1</code></pre>');
        // Inline code
        formatted = formatted.replace(/`(.+?)`/g, '<code>$1</code>');
        // Links
        formatted = formatted.replace(/(https?:\/\/[^\s]+)/g, '<a href="$1" target="_blank">$1</a>');
        // Line breaks
        formatted = formatted.replace(/\n/g, '<br>');

        // User mentions
        formatted = formatted.replace(/&lt;@!?(\d+)&gt;/g, '<span class="mention">@User</span>');
        // Role mentions
        formatted = formatted.replace(/&lt;@&amp;(\d+)&gt;/g, '<span class="mention role">@Role</span>');
        // Channel mentions
        formatted = formatted.replace(/&lt;#(\d+)&gt;/g, '<span class="mention channel">#channel</span>');

        return formatted;
    };

    const messagesHtml = data.messages.map(msg => {
        const attachmentsHtml = msg.attachments.map(att => {
            if (att.contentType?.startsWith('image/')) {
                return `<div class="attachment image">
                    <a href="${escapeHtml(att.url)}" target="_blank">
                        <img src="${escapeHtml(att.url)}" alt="${escapeHtml(att.filename)}" loading="lazy">
                    </a>
                </div>`;
            }
            return `<div class="attachment file">
                <a href="${escapeHtml(att.url)}" target="_blank">${escapeHtml(att.filename)}</a>
            </div>`;
        }).join('');

        const embedsHtml = msg.embeds.map(embed => {
            const color = embed.color ? `border-left-color: #${embed.color.toString(16).padStart(6, '0')};` : '';
            return `<div class="embed" style="${color}">
                ${embed.author ? `<div class="embed-author">${escapeHtml(embed.author.name || '')}</div>` : ''}
                ${embed.title ? `<div class="embed-title">${escapeHtml(embed.title)}</div>` : ''}
                ${embed.description ? `<div class="embed-description">${formatContent(embed.description)}</div>` : ''}
                ${embed.fields ? embed.fields.map((f: any) => `
                    <div class="embed-field${f.inline ? ' inline' : ''}">
                        <div class="embed-field-name">${escapeHtml(f.name)}</div>
                        <div class="embed-field-value">${formatContent(f.value)}</div>
                    </div>
                `).join('') : ''}
                ${embed.footer ? `<div class="embed-footer">${escapeHtml(embed.footer.text || '')}</div>` : ''}
            </div>`;
        }).join('');

        const reactionsHtml = msg.reactions.length > 0 ? `
            <div class="reactions">
                ${msg.reactions.map(r => `<span class="reaction">${r.emoji} ${r.count}</span>`).join('')}
            </div>
        ` : '';

        return `
            <div class="message" id="msg-${msg.id}">
                <div class="avatar">
                    <img src="${msg.author.avatar || 'https://cdn.discordapp.com/embed/avatars/0.png'}" alt="">
                </div>
                <div class="content">
                    <div class="header">
                        <span class="author${msg.author.bot ? ' bot' : ''}">${escapeHtml(msg.author.username)}</span>
                        ${msg.author.bot ? '<span class="bot-tag">BOT</span>' : ''}
                        <span class="timestamp">${formatTimestamp(msg.timestamp)}</span>
                    </div>
                    ${msg.content ? `<div class="text">${formatContent(msg.content)}</div>` : ''}
                    ${attachmentsHtml}
                    ${embedsHtml}
                    ${reactionsHtml}
                </div>
            </div>
        `;
    }).join('');

    return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Ticket #${data.ticketNumber} - ${escapeHtml(data.guildName)}</title>
    <style>
        :root {
            --bg-primary: #36393f;
            --bg-secondary: #2f3136;
            --bg-tertiary: #202225;
            --text-primary: #dcddde;
            --text-secondary: #72767d;
            --text-muted: #72767d;
            --accent: #5865f2;
            --mention-bg: rgba(88, 101, 242, 0.3);
        }

        * {
            margin: 0;
            padding: 0;
            box-sizing: border-box;
        }

        body {
            font-family: Whitney, "Helvetica Neue", Helvetica, Arial, sans-serif;
            background: var(--bg-primary);
            color: var(--text-primary);
            line-height: 1.5;
        }

        .header-section {
            background: var(--bg-tertiary);
            padding: 24px;
            border-bottom: 1px solid rgba(255,255,255,0.1);
        }

        .header-section h1 {
            font-size: 24px;
            margin-bottom: 8px;
        }

        .header-section .info {
            display: flex;
            flex-wrap: wrap;
            gap: 16px;
            color: var(--text-secondary);
            font-size: 14px;
        }

        .header-section .info-item {
            display: flex;
            align-items: center;
            gap: 6px;
        }

        .header-section .info-item strong {
            color: var(--text-primary);
        }

        .messages {
            padding: 16px;
        }

        .message {
            display: flex;
            padding: 4px 16px;
            margin: 2px 0;
        }

        .message:hover {
            background: rgba(0,0,0,0.1);
        }

        .avatar {
            flex-shrink: 0;
            width: 40px;
            height: 40px;
            margin-right: 16px;
            margin-top: 4px;
        }

        .avatar img {
            width: 100%;
            height: 100%;
            border-radius: 50%;
            object-fit: cover;
        }

        .content {
            flex: 1;
            min-width: 0;
        }

        .header {
            display: flex;
            align-items: center;
            gap: 8px;
            margin-bottom: 4px;
        }

        .author {
            font-weight: 600;
            color: #fff;
        }

        .bot-tag {
            background: var(--accent);
            color: #fff;
            font-size: 10px;
            padding: 1px 4px;
            border-radius: 3px;
            font-weight: 600;
        }

        .timestamp {
            color: var(--text-muted);
            font-size: 12px;
        }

        .text {
            color: var(--text-primary);
            word-wrap: break-word;
        }

        .text a {
            color: #00b0f4;
            text-decoration: none;
        }

        .text a:hover {
            text-decoration: underline;
        }

        .text code {
            background: var(--bg-secondary);
            padding: 2px 4px;
            border-radius: 3px;
            font-family: Consolas, monospace;
            font-size: 85%;
        }

        .text pre {
            background: var(--bg-secondary);
            padding: 8px;
            border-radius: 4px;
            margin: 8px 0;
            overflow-x: auto;
        }

        .mention {
            background: var(--mention-bg);
            color: var(--accent);
            padding: 0 2px;
            border-radius: 3px;
        }

        .attachment {
            margin: 8px 0;
        }

        .attachment.image img {
            max-width: 400px;
            max-height: 300px;
            border-radius: 4px;
        }

        .attachment.file a {
            display: inline-flex;
            align-items: center;
            background: var(--bg-secondary);
            padding: 10px 12px;
            border-radius: 4px;
            color: #00b0f4;
            text-decoration: none;
        }

        .embed {
            border-left: 4px solid var(--text-muted);
            background: var(--bg-secondary);
            padding: 12px;
            margin: 8px 0;
            border-radius: 4px;
            max-width: 520px;
        }

        .embed-author {
            font-size: 14px;
            font-weight: 600;
            margin-bottom: 4px;
        }

        .embed-title {
            font-size: 16px;
            font-weight: 600;
            color: #00b0f4;
            margin-bottom: 8px;
        }

        .embed-description {
            font-size: 14px;
            color: var(--text-primary);
        }

        .embed-field {
            margin-top: 8px;
        }

        .embed-field.inline {
            display: inline-block;
            width: 45%;
            vertical-align: top;
            margin-right: 8px;
        }

        .embed-field-name {
            font-size: 14px;
            font-weight: 600;
            margin-bottom: 2px;
        }

        .embed-field-value {
            font-size: 14px;
            color: var(--text-secondary);
        }

        .embed-footer {
            font-size: 12px;
            color: var(--text-muted);
            margin-top: 8px;
        }

        .reactions {
            display: flex;
            gap: 4px;
            margin-top: 4px;
        }

        .reaction {
            background: var(--bg-secondary);
            padding: 2px 8px;
            border-radius: 4px;
            font-size: 14px;
        }

        .footer {
            background: var(--bg-tertiary);
            padding: 16px 24px;
            border-top: 1px solid rgba(255,255,255,0.1);
            text-align: center;
            color: var(--text-muted);
            font-size: 12px;
        }
    </style>
</head>
<body>
    <div class="header-section">
        <h1>Ticket #${data.ticketNumber}</h1>
        <div class="info">
            <div class="info-item">
                <span>Server:</span>
                <strong>${escapeHtml(data.guildName)}</strong>
            </div>
            <div class="info-item">
                <span>Channel:</span>
                <strong>#${escapeHtml(data.channelName)}</strong>
            </div>
            <div class="info-item">
                <span>Panel:</span>
                <strong>${escapeHtml(data.panelName)}</strong>
            </div>
            <div class="info-item">
                <span>Created by:</span>
                <strong>${escapeHtml(data.ticketCreator)}</strong>
            </div>
            <div class="info-item">
                <span>Created:</span>
                <strong>${formatTimestamp(data.createdAt)}</strong>
            </div>
            <div class="info-item">
                <span>Closed:</span>
                <strong>${formatTimestamp(data.closedAt)}</strong>
            </div>
            <div class="info-item">
                <span>Messages:</span>
                <strong>${data.messageCount}</strong>
            </div>
        </div>
        ${data.topic ? `<div style="margin-top: 12px; color: var(--text-secondary);"><strong>Topic:</strong> ${escapeHtml(data.topic)}</div>` : ''}
    </div>

    <div class="messages">
        ${messagesHtml}
    </div>

    <div class="footer">
        Transcript generated by BadBot &bull; ${formatTimestamp(new Date())}
    </div>
</body>
</html>`;
}

export async function sendTranscript(
    channel: TextChannel,
    ticket: any,
    panel: any,
    action: 'close' | 'delete'
): Promise<void> {
    try {
        // Generate transcript (format determined by panel settings)
        const { buffer: transcript, extension } = await generateTranscript(channel, ticket, panel);
        const filename = `transcript-${ticket.ticket_number}.${extension}`;

        // Send to transcript channel if configured
        if (panel?.transcript_channel) {
            const transcriptChannel = channel.guild.channels.get(panel.transcript_channel) as TextChannel;
            if (transcriptChannel) {
                await transcriptChannel.createMessage({
                    embeds: [{
                        title: `Ticket #${ticket.ticket_number} Transcript`,
                        description: `Ticket ${action === 'close' ? 'closed' : 'deleted'}`,
                        color: action === 'close' ? 0xFF0000 : 0x000000,
                        fields: [
                            { name: "Created By", value: `<@${ticket.creator_id}>`, inline: true },
                            { name: "Panel", value: panel?.name || 'Unknown', inline: true },
                            { name: "Format", value: extension.toUpperCase(), inline: true }
                        ],
                        timestamp: new Date().toISOString()
                    }]
                }, {
                    file: transcript,
                    name: filename
                });
            }
        }

        // Send to log channel if configured
        if (panel?.log_channel && panel.log_channel !== panel.transcript_channel) {
            const logChannel = channel.guild.channels.get(panel.log_channel) as TextChannel;
            if (logChannel) {
                await logChannel.createMessage({
                    embeds: [{
                        title: `Ticket #${ticket.ticket_number} ${action === 'close' ? 'Closed' : 'Deleted'}`,
                        color: action === 'close' ? 0xFF0000 : 0x000000,
                        fields: [
                            { name: "Created By", value: `<@${ticket.creator_id}>`, inline: true },
                            { name: "Topic", value: ticket.topic || 'None', inline: true }
                        ],
                        timestamp: new Date().toISOString()
                    }]
                }, {
                    file: transcript,
                    name: filename
                });
            }
        }

        // DM transcript to user if configured
        const shouldDM = (action === 'close' && panel?.dm_transcript_close) ||
            (action === 'delete' && panel?.dm_transcript_delete);

        if (shouldDM) {
            try {
                const creator = bot.users.get(ticket.creator_id) || await bot.getRESTUser(ticket.creator_id);
                if (creator) {
                    const dmChannel = await creator.getDMChannel();
                    await dmChannel.createMessage({
                        content: `Your ticket #${ticket.ticket_number} in **${channel.guild.name}** has been ${action === 'close' ? 'closed' : 'deleted'}. Here is the transcript:`,
                    }, {
                        file: transcript,
                        name: filename
                    });
                }
            } catch (err: any) {
                logger.warn(`[Tickets] Failed to DM transcript to user ${ticket.creator_id}`);
            }
        }

        logger.info(`[Tickets] Sent ${extension.toUpperCase()} transcript for ticket #${ticket.ticket_number} in guild ${channel.guild.id}`);

    } catch (err: any) {
        logger.error("[Tickets] Error sending transcript:", err);
    }
}
