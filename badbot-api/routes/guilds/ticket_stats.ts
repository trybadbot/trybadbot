import express, { Request, Response } from 'express';
import { prisma } from '../../base/prisma';

const TicketStatsRoutes = express.Router({ mergeParams: true });

// GET /guilds/:guild_id/ticket-stats - Get ticket analytics
TicketStatsRoutes.get("/", async (req: Request, res: Response) => {
    try {
        const guildId = req.params.guild_id;

        // Get date range (default last 30 days)
        const days = Math.min(90, Math.max(1, parseInt(req.query.days as string) || 30));
        const startDate = new Date();
        startDate.setDate(startDate.getDate() - days);
        startDate.setHours(0, 0, 0, 0);

        // Get all tickets in date range
        const tickets = await prisma.ticket.findMany({
            where: {
                guild_id: guildId,
                created_at: { gte: startDate }
            },
            select: {
                id: true,
                status: true,
                priority: true,
                panel_id: true,
                created_at: true,
                closed_at: true,
                first_response_at: true,
                claimed_by: true
            }
        });

        // Calculate statistics
        const totalTickets = tickets.length;
        const openTickets = tickets.filter(t => t.status === 'open' || t.status === 'claimed').length;
        const closedTickets = tickets.filter(t => t.status === 'closed').length;

        // Priority distribution
        const priorityDistribution = {
            low: tickets.filter(t => t.priority === 'low').length,
            normal: tickets.filter(t => t.priority === 'normal').length,
            high: tickets.filter(t => t.priority === 'high').length,
            urgent: tickets.filter(t => t.priority === 'urgent').length
        };

        // Calculate average response time (time to first staff response)
        const ticketsWithResponse = tickets.filter(t => t.first_response_at);
        let avgResponseTime = null;
        if (ticketsWithResponse.length > 0) {
            const totalResponseTime = ticketsWithResponse.reduce((sum, t) => {
                return sum + (new Date(t.first_response_at!).getTime() - new Date(t.created_at).getTime());
            }, 0);
            avgResponseTime = Math.round(totalResponseTime / ticketsWithResponse.length / 1000); // in seconds
        }

        // Calculate average close time
        const closedTicketsWithTime = tickets.filter(t => t.closed_at);
        let avgCloseTime = null;
        if (closedTicketsWithTime.length > 0) {
            const totalCloseTime = closedTicketsWithTime.reduce((sum, t) => {
                return sum + (new Date(t.closed_at!).getTime() - new Date(t.created_at).getTime());
            }, 0);
            avgCloseTime = Math.round(totalCloseTime / closedTicketsWithTime.length / 1000); // in seconds
        }

        // Tickets per panel
        const panelDistribution: Record<string, number> = {};
        tickets.forEach(t => {
            const panelId = t.panel_id || 'unknown';
            panelDistribution[panelId] = (panelDistribution[panelId] || 0) + 1;
        });

        // Get panel names
        const panelIds = Object.keys(panelDistribution).filter(id => id !== 'unknown');
        const panels = await prisma.ticketPanel.findMany({
            where: { id: { in: panelIds } },
            select: { id: true, name: true }
        });
        const panelNames: Record<string, string> = {};
        panels.forEach(p => { panelNames[p.id] = p.name; });

        const ticketsByPanel = Object.entries(panelDistribution).map(([id, count]) => ({
            panel_id: id,
            panel_name: panelNames[id] || 'Unknown',
            count
        }));

        // Daily breakdown
        const dailyStats: Record<string, { created: number; closed: number }> = {};
        for (let i = 0; i < days; i++) {
            const date = new Date(startDate);
            date.setDate(date.getDate() + i);
            const dateStr = date.toISOString().split('T')[0];
            dailyStats[dateStr] = { created: 0, closed: 0 };
        }

        tickets.forEach(t => {
            const createdDate = new Date(t.created_at).toISOString().split('T')[0];
            if (dailyStats[createdDate]) {
                dailyStats[createdDate].created++;
            }
            if (t.closed_at) {
                const closedDate = new Date(t.closed_at).toISOString().split('T')[0];
                if (dailyStats[closedDate]) {
                    dailyStats[closedDate].closed++;
                }
            }
        });

        return res.json({
            summary: {
                total_tickets: totalTickets,
                open_tickets: openTickets,
                closed_tickets: closedTickets,
                avg_response_time_seconds: avgResponseTime,
                avg_close_time_seconds: avgCloseTime
            },
            priority_distribution: priorityDistribution,
            tickets_by_panel: ticketsByPanel,
            daily_stats: Object.entries(dailyStats).map(([date, stats]) => ({
                date,
                ...stats
            }))
        });
    } catch (err) {
        console.error("[Ticket Stats] Error fetching stats:", err);
        return res.status(500).json({ error: true, message: "Failed to fetch ticket statistics" });
    }
});

export default TicketStatsRoutes;
