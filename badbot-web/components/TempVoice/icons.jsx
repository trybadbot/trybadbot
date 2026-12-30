// Icon components for the TempVoice buttons (Lucide-style stroke icons)
export const ButtonIcon = ({ type, className = '' }) => {
    const icons = {
        channel: (
            <svg
                className={className}
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
            >
                <path d="M4 9h16" />
                <path d="M4 15h16" />
                <path d="M10 3 8 21" />
                <path d="M16 3 14 21" />
            </svg>
        ),
        users: (
            <svg
                className={className}
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
            >
                <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                <path d="M16 3.13a4 4 0 0 1 0 7.75" />
            </svg>
        ),
        lock: (
            <svg
                className={className}
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
            >
                <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
                <path d="M7 11V7a5 5 0 0 1 10 0v4" />
            </svg>
        ),
        chat: (
            <svg
                className={className}
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
            >
                <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" />
            </svg>
        ),
        'user-plus': (
            <svg
                className={className}
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
            >
                <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <line x1="19" x2="19" y1="8" y2="14" />
                <line x1="22" x2="16" y1="11" y2="11" />
            </svg>
        ),
        'user-minus': (
            <svg
                className={className}
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
            >
                <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <line x1="22" x2="16" y1="11" y2="11" />
            </svg>
        ),
        gavel: (
            <svg
                className={className}
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
            >
                <path d="M14 13l-8.381 8.38a1 1 0 0 1-3.001-3l8.384-8.381" />
                <path d="M16 16l6-6" />
                <path d="M21.5 10.5l-8-8" />
                <path d="M8 8l6-6" />
                <path d="M8.5 7.5l8 8" />
            </svg>
        ),
        globe: (
            <svg
                className={className}
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
            >
                <circle cx="12" cy="12" r="10" />
                <path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20" />
                <path d="M2 12h20" />
            </svg>
        ),
        'user-block': (
            <svg
                className={className}
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
            >
                <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <circle cx="19" cy="11" r="4" />
                <line x1="16.5" x2="21.5" y1="8.5" y2="13.5" />
            </svg>
        ),
        'user-unblock': (
            <svg
                className={className}
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
            >
                <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <circle cx="19" cy="11" r="4" />
                <path d="m17 9 4 4" />
                <path d="m21 9-4 4" />
            </svg>
        ),
        crown: (
            <svg
                className={className}
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
            >
                <path d="M11.562 3.266a.5.5 0 0 1 .876 0L15.39 8.87a1 1 0 0 0 1.516.294L21.183 5.5a.5.5 0 0 1 .798.519l-2.834 10.246a1 1 0 0 1-.956.734H5.81a1 1 0 0 1-.957-.734L2.02 6.02a.5.5 0 0 1 .798-.519l4.276 3.664a1 1 0 0 0 1.516-.294z" />
                <path d="M5 21h14" />
            </svg>
        ),
        transfer: (
            <svg
                className={className}
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
            >
                <path d="m18 8 4 4-4 4" />
                <path d="M2 12h20" />
                <path d="m6 16-4-4 4-4" />
            </svg>
        ),
        trash: (
            <svg
                className={className}
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
            >
                <path d="M3 6h18" />
                <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                <line x1="10" x2="10" y1="11" y2="17" />
                <line x1="14" x2="14" y1="11" y2="17" />
            </svg>
        ),
    };
    return icons[type] || null;
};

// Icon path data for canvas drawing (Lucide-style paths for 12x12 viewBox)
// Note: Canvas uses stroke style to match Lucide icons
export const CANVAS_ICON_PATHS = {
    channel: { type: 'stroke', paths: ['M2 4.5h8', 'M2 7.5h8', 'M5 1.5 4 10.5', 'M8 1.5 7 10.5'] },
    users: {
        type: 'stroke',
        paths: [
            'M8 10.5v-1a2 2 0 0 0-2-2H3a2 2 0 0 0-2 2v1',
            'M4.5 3.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4',
            'M11 10.5v-1a2 2 0 0 0-1.5-1.94',
            'M8 1.56a2 2 0 0 1 0 3.88',
        ],
    },
    lock: {
        type: 'stroke',
        paths: ['M1.5 5.5h9v5a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-5Z', 'M3.5 5.5V3.5a2.5 2.5 0 0 1 5 0v2'],
    },
    chat: { type: 'stroke', paths: ['M3.95 10A4.5 4.5 0 1 0 2 8.05L1 11Z'] },
    'user-plus': {
        type: 'stroke',
        paths: [
            'M8 10.5v-1a2 2 0 0 0-2-2H3a2 2 0 0 0-2 2v1',
            'M4.5 3.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4',
            'M9.5 4v3',
            'M11 5.5H8',
        ],
    },
    'user-minus': {
        type: 'stroke',
        paths: ['M8 10.5v-1a2 2 0 0 0-2-2H3a2 2 0 0 0-2 2v1', 'M4.5 3.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4', 'M11 5.5H8'],
    },
    gavel: {
        type: 'stroke',
        paths: [
            'M7 6.5l-4.19 4.19a0.5 0.5 0 0 1-1.5-1.5l4.19-4.19',
            'M8 8l3-3',
            'M10.75 5.25l-4-4',
            'M4 4l3-3',
            'M4.25 3.75l4 4',
        ],
    },
    globe: {
        type: 'stroke',
        paths: ['M6 1a5 5 0 1 0 0 10 5 5 0 0 0 0-10', 'M6 1a7.25 7.25 0 0 0 0 10 7.25 7.25 0 0 0 0-10', 'M1 6h10'],
    },
    'user-block': {
        type: 'stroke',
        paths: [
            'M8 10.5v-1a2 2 0 0 0-2-2H3a2 2 0 0 0-2 2v1',
            'M4.5 3.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4',
            'M9.5 5.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4',
            'M8.25 4.25l2.5 2.5',
        ],
    },
    'user-unblock': {
        type: 'stroke',
        paths: [
            'M8 10.5v-1a2 2 0 0 0-2-2H3a2 2 0 0 0-2 2v1',
            'M4.5 3.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4',
            'M9.5 5.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4',
            'M8.5 4.5l2 2',
            'M10.5 4.5l-2 2',
        ],
    },
    crown: {
        type: 'stroke',
        paths: [
            'M5.78 1.63a.25.25 0 0 1 .44 0l1.47 2.8a.5.5 0 0 0 .76.15l2.14-1.83a.25.25 0 0 1 .4.26l-1.42 5.12a.5.5 0 0 1-.48.37H2.9a.5.5 0 0 1-.48-.37L1.01 3.01a.25.25 0 0 1 .4-.26l2.13 1.83a.5.5 0 0 0 .76-.15z',
            'M2.5 10.5h7',
        ],
    },
    transfer: { type: 'stroke', paths: ['M9 4l2 2-2 2', 'M1 6h10', 'M3 8L1 6l2-2'] },
    trash: {
        type: 'stroke',
        paths: [
            'M1.5 3h9',
            'M9.5 3v7a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1V3',
            'M4 3V2a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1',
            'M5 5.5v3',
            'M7 5.5v3',
        ],
    },
};
