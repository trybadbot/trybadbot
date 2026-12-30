// ============================================================================
// TICKETS MODULE API PAYLOAD STRUCTURES
// ============================================================================

// ============================================================================
// 1. STATISTICS PAYLOADS
// ============================================================================

export interface TicketStatsRequest {
    days?: number;
}

export interface TicketStatsResponse {
    summary: {
        total_tickets: number;
        open_tickets: number;
        closed_tickets: number;
        avg_response_time_seconds: number;
        avg_close_time_seconds: number;
    };
    priority_distribution: {
        low: number;
        normal: number;
        high: number;
        urgent: number;
    };
    tickets_by_panel: Array<{
        panel_id: string;
        panel_name: string;
        count: number;
    }>;
    daily_stats: Array<{
        date: string;
        created: number;
        closed: number;
    }>;
}

export interface StaffStatsRequest {
    days?: number; // 1-90 days, default: 30
}

export interface StaffStatsResponse {
    period_days: number;
    staff: Array<{
        user_id: string;
        tickets_claimed: number;
        tickets_closed: number;
        avg_response_time_seconds: number;
        avg_close_time_seconds: number;
    }>;
}

// GET /guilds/:guild_id/ticket-stats/distribution
export interface DistributionStatsResponse {
    close_reasons: Array<{
        reason: string;
        count: number;
    }>;
    ticket_types: Array<{
        panel_id: string;
        panel_name: string;
        count: number;
        avg_close_time_seconds: number;
    }>;
    creator_stats: Array<{
        user_id: string;
        tickets_created: number;
    }>;
    hourly_distribution: Array<{
        hour: number; // 0-23
        count: number;
    }>;
}

// GET /guilds/:guild_id/ticket-stats/user/:user_id
export interface UserHistoryResponse {
    user_id: string;
    total_tickets: number;
    open_tickets: number;
    closed_tickets: number;
    tickets: Array<{
        id: number;
        ticket_number: number;
        status: 'open' | 'claimed' | 'closed' | 'locked';
        priority: 'low' | 'normal' | 'high' | 'urgent';
        panel_name: string;
        topic: string | null;
        created_at: string; // ISO 8601
        closed_at: string | null; // ISO 8601
    }>;
}

// GET /guilds/:guild_id/ticket-stats/panel/:panel_id
export interface PanelStatsResponse {
    panel_id: string;
    panel_name: string;
    total_tickets: number;
    open_tickets: number;
    closed_tickets: number;
    avg_response_time_seconds: number;
    avg_close_time_seconds: number;
}

// GET /guilds/:guild_id/ticket-stats/history
export interface HistoryStatsRequest {
    start_date: string; // YYYY-MM-DD
    end_date: string; // YYYY-MM-DD
}

export interface HistoryStatsResponse {
    period: {
        start_date: string;
        end_date: string;
    };
    daily_breakdown: Array<{
        date: string; // YYYY-MM-DD
        created: number;
        closed: number;
        claimed: number;
        avg_response_time_seconds: number;
    }>;
}

// ============================================================================
// 2. PANELS PAYLOADS
// ============================================================================

// GET /guilds/:guild_id/ticket-panels
export interface PanelListRequest {
    page?: number; // default: 1
    limit?: number; // default: 25, max: 100
}

export interface PanelListResponse {
    panels: TicketPanel[];
    pagination: {
        page: number;
        limit: number;
        total: number;
        pages: number;
    };
}

// GET /guilds/:guild_id/ticket-panels/:panel_id
export interface PanelResponse {
    panel: TicketPanel;
}

// POST /guilds/:guild_id/ticket-panels
export interface CreatePanelRequest {
    name: string;
    enabled?: boolean;

    // Location
    channel_id?: string | null;

    // Categories
    category_open?: string | null;
    category_closed?: string | null;
    category_claimed?: string | null;

    // Appearance
    panel_embed?: EmbedData | null;
    button_style?: number; // 1-4
    button_label?: string;
    button_emoji?: EmojiData | null;
    use_dropdown?: boolean;
    dropdown_placeholder?: string | null;
    dropdown_options?: DropdownOption[];

    // Roles
    staff_roles?: string[];
    admin_roles?: string[];
    blacklisted_roles?: string[];
    whitelisted_roles?: string[];
    allowed_roles?: string[];
    ping_roles?: string[];

    // Settings
    naming_scheme?: string;
    user_limit?: number; // 1-10
    cooldown?: number; // 0-3600 seconds

    // Form
    require_topic?: boolean;
    require_form?: boolean;
    form_title?: string | null;
    form_fields?: FormField[];

    // Automation
    auto_close_hours?: number | null;
    auto_delete_hours?: number | null;
    auto_pin_first?: boolean;

    // Claiming
    claiming_enabled?: boolean;
    claim_mode?: 'toggle' | 'reassign';
    only_claimer_unclaim?: boolean;
    only_claimer_actions?: boolean;
    claimer_permissions?: any | null;
    claim_name_format?: string | null;

    // Close Settings
    two_step_close?: boolean;
    close_reasons?: CloseReason[] | null;

    // Messages
    greeting_message?: EmbedData | null;
    ticket_message?: EmbedData | null;
    open_message?: EmbedData | null;
    close_message?: EmbedData | null;
    claim_message?: EmbedData | null;
    unclaim_message?: EmbedData | null;

    // Transcripts
    transcript_channel?: string | null;
    transcript_format?: 'html' | 'json' | 'text';
    dm_transcript_close?: boolean;
    dm_transcript_delete?: boolean;
    auto_transcript_close?: boolean;
    auto_transcript_delete?: boolean;
    include_attachments?: boolean;

    // Logging
    log_channel?: string | null;

    // Additional
    attached_panels?: string[];
}

export interface CreatePanelResponse {
    panel: TicketPanel;
}

// PUT /guilds/:guild_id/ticket-panels/:panel_id
export interface UpdatePanelRequest extends Partial<CreatePanelRequest> {}

export interface UpdatePanelResponse {
    panel: TicketPanel;
}

// POST /guilds/:guild_id/ticket-panels/:panel_id/send
export interface SendPanelRequest {
    channel_id: string;
}

export interface SendPanelResponse {
    message_id: string;
    channel_id: string;
}

// POST /guilds/:guild_id/ticket-panels/:panel_id/clone
export interface ClonePanelRequest {
    name: string;
}

export interface ClonePanelResponse {
    panel: TicketPanel;
}

// ============================================================================
// 3. LOGS PAYLOADS
// ============================================================================

// GET /guilds/:guild_id/ticket-logs
export interface TicketLogsRequest {
    ticket_id?: number;
    user_id?: string;
    action?: TicketLogAction;
    start_date?: string; // YYYY-MM-DD
    end_date?: string; // YYYY-MM-DD
    page?: number; // default: 1
    limit?: number; // default: 50, max: 100
}

export interface TicketLogsResponse {
    logs: TicketLog[];
    pagination: {
        page: number;
        limit: number;
        total: number;
        pages: number;
    };
}

// POST /guilds/:guild_id/ticket-logs/settings
export interface UpdateLogSettingsRequest {
    enabled_actions: TicketLogAction[];
    log_channel?: string | null;
}

export interface UpdateLogSettingsResponse {
    settings: {
        enabled_actions: TicketLogAction[];
        log_channel: string | null;
    };
}

// ============================================================================
// SHARED TYPE DEFINITIONS
// ============================================================================

export interface TicketPanel {
    id: string;
    guild_id: string;
    name: string;
    enabled: boolean;

    // Location
    channel_id: string | null;
    message_id: string | null;

    // Categories
    category_open: string | null;
    category_closed: string | null;
    category_claimed: string | null;

    // Appearance
    panel_embed: EmbedData | null;
    button_style: number;
    button_label: string;
    button_emoji: EmojiData | null;
    use_dropdown: boolean;
    dropdown_placeholder: string | null;
    dropdown_options: DropdownOption[];

    // Roles
    staff_roles: string[];
    admin_roles: string[];
    blacklisted_roles: string[];
    whitelisted_roles: string[];
    allowed_roles: string[];
    ping_roles: string[];

    // Settings
    naming_scheme: string;
    user_limit: number;
    cooldown: number;

    // Form
    require_topic: boolean;
    require_form: boolean;
    form_title: string | null;
    form_fields: FormField[];

    // Automation
    auto_close_hours: number | null;
    auto_delete_hours: number | null;
    auto_pin_first: boolean;

    // Claiming
    claiming_enabled: boolean;
    claim_mode: 'toggle' | 'reassign';
    only_claimer_unclaim: boolean;
    only_claimer_actions: boolean;
    claimer_permissions: any | null;
    claim_name_format: string | null;

    // Close Settings
    two_step_close: boolean;
    close_reasons: CloseReason[] | null;

    // Messages
    greeting_message: EmbedData | null;
    ticket_message: EmbedData | null;
    open_message: EmbedData | null;
    close_message: EmbedData | null;
    claim_message: EmbedData | null;
    unclaim_message: EmbedData | null;

    // Transcripts
    transcript_channel: string | null;
    transcript_format: 'html' | 'json' | 'text';
    dm_transcript_close: boolean;
    dm_transcript_delete: boolean;
    auto_transcript_close: boolean;
    auto_transcript_delete: boolean;
    include_attachments: boolean;

    // Logging
    log_channel: string | null;

    // Additional
    attached_panels: string[];

    // Timestamps
    created_at: string; // ISO 8601
    updated_at: string; // ISO 8601
}

export interface TicketLog {
    id: string;
    ticket_id: number;
    guild_id: string;
    user_id: string;
    action: TicketLogAction;
    details: any | null;
    created_at: string; // ISO 8601
}

export type TicketLogAction =
    | 'created'
    | 'claimed'
    | 'unclaimed'
    | 'closed'
    | 'reopened'
    | 'locked'
    | 'unlocked'
    | 'deleted'
    | 'priority_changed'
    | 'transferred'
    | 'renamed'
    | 'permissions_changed'
    | 'transcript_generated';

export interface EmbedData {
    embeds: Array<{
        title?: string;
        description?: string;
        color?: number;
        thumbnail?: { url: string };
        footer?: { text: string };
        fields?: Array<{
            name: string;
            value: string;
            inline?: boolean;
        }>;
    }>;
}

export interface EmojiData {
    name: string;
    id?: string;
}

export interface DropdownOption {
    label: string;
    description?: string;
    emoji?: EmojiData;
}

export interface FormField {
    id: string;
    label: string;
    style: 1 | 2; // 1 = short text, 2 = paragraph
    placeholder?: string;
    min_length?: number;
    max_length?: number;
    required: boolean;
}

export interface CloseReason {
    id: string;
    label: string;
    emoji?: EmojiData;
}

// ============================================================================
// ERROR RESPONSES
// ============================================================================

export interface ErrorResponse {
    error: true;
    message: string;
    code?: string;
}

// ============================================================================
// COMMON PAGINATION
// ============================================================================

export interface PaginationRequest {
    page?: number;
    limit?: number;
}

export interface PaginationResponse {
    page: number;
    limit: number;
    total: number;
    pages: number;
}
