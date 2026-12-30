const plugin = require('tailwindcss/plugin');

/** @type {import('tailwindcss').Config} */
module.exports = {
    important: true,
    prefix: 'tw-' || '',
    content: [
        './app/**/*.{js,ts,jsx,tsx,mdx}',
        './pages/**/*.{js,ts,jsx,tsx,mdx}',
        './components/**/*.{js,ts,jsx,tsx,mdx}',

        // Or if using `src` directory:
        './src/**/*.{js,ts,jsx,tsx,mdx}',
    ],
    theme: {
        screens: {
            '2xl': { max: '1900px' },
            xl: { max: '1500px' },
            lg: { max: '1200px' },
            md: { max: '767px' },
            sm: { max: '639px' },
        },
        extend: {
            keyframes: {
                enterFromRight: {
                    from: { opacity: 0, transform: 'translateX(200px)' },
                    to: { opacity: 1, transform: 'translateX(0)' },
                },
                enterFromLeft: {
                    from: { opacity: 0, transform: 'translateX(-200px)' },
                    to: { opacity: 1, transform: 'translateX(0)' },
                },
                exitToRight: {
                    from: { opacity: 1, transform: 'translateX(0)' },
                    to: { opacity: 0, transform: 'translateX(200px)' },
                },
                exitToLeft: {
                    from: { opacity: 1, transform: 'translateX(0)' },
                    to: { opacity: 0, transform: 'translateX(-200px)' },
                },
                scaleIn: {
                    from: { opacity: 0, transform: 'rotateX(-10deg) scale(0.9)' },
                    to: { opacity: 1, transform: 'rotateX(0deg) scale(1)' },
                },
                scaleOut: {
                    from: { opacity: 1, transform: 'rotateX(0deg) scale(1)' },
                    to: { opacity: 0, transform: 'rotateX(-10deg) scale(0.95)' },
                },
                fadeIn: {
                    from: { opacity: 0 },
                    to: { opacity: 1 },
                },
                fadeOut: {
                    from: { opacity: 1 },
                    to: { opacity: 0 },
                },
                slideDownAndFade: {
                    from: { opacity: 0, transform: 'translateY(-2px)' },
                    to: { opacity: 1, transform: 'translateY(0)' },
                },
                slideLeftAndFade: {
                    from: { opacity: 0, transform: 'translateX(2px)' },
                    to: { opacity: 1, transform: 'translateX(0)' },
                },
                slideUpAndFade: {
                    from: { opacity: 0, transform: 'translateY(2px)' },
                    to: { opacity: 1, transform: 'translateY(0)' },
                },
                slideRightAndFade: {
                    from: { opacity: 0, transform: 'translateX(-2px)' },
                    to: { opacity: 1, transform: 'translateX(0)' },
                },
            },
            colors: {
                gray: {
                    50: '#ebecf2',
                    100: '#d8dae5',
                    200: '#babdcc',
                    300: '#9a9eb2',
                    400: '#828699',
                    500: '#696c80',
                    600: '#515466',
                    700: '#3a3d4d',
                    800: '#282a37',
                    820: '#1c1d26',
                    850: '#171821',
                    900: '#12131A',
                },
                grey: {
                    // text3: '#82859C',
                    text3: '#c0c1c2',
                    text2: '#9292A0',
                    text1: '#70707C',
                    icon: '#686872',
                    1: '#434350',
                    2: '#393943',
                    3: '#292930',
                    4: '#1F1F25',
                    5: '#0c0c0f',
                },
                purple: {
                    main: '#5865f2',
                    hover: '#344099',
                },
                red: {
                    main: '#ed4c5c',
                },
                green: {
                    main: '#09a34f',
                    hover: '#067437',
                    light: '#42ffa7',
                },
                yellow: {
                    1: '#FFAC33',
                },
            },
            animation: {
                scaleIn: 'scaleIn 200ms ease',
                scaleOut: 'scaleOut 200ms ease',
                fadeIn: 'fadeIn 200ms ease',
                fadeOut: 'fadeOut 200ms ease',
                enterFromLeft: 'enterFromLeft 250ms ease',
                enterFromRight: 'enterFromRight 250ms ease',
                exitToLeft: 'exitToLeft 250ms ease',
                exitToRight: 'exitToRight 250ms ease',
                slideDownAndFade: 'slideDownAndFade 400ms cubic-bezier(0.16, 1, 0.3, 1)',
                slideLeftAndFade: 'slideLeftAndFade 400ms cubic-bezier(0.16, 1, 0.3, 1)',
                slideUpAndFade: 'slideUpAndFade 400ms cubic-bezier(0.16, 1, 0.3, 1)',
                slideRightAndFade: 'slideRightAndFade 400ms cubic-bezier(0.16, 1, 0.3, 1)',
            },
            fontSize: {
                s1: [
                    '1.125rem',
                    {
                        lineHeight: '1.125rem',
                        fontWeight: '500',
                        lineHeight: '1.75rem',
                    },
                ],
                s2: [
                    '1rem',
                    {
                        lineHeight: '1.125rem',
                        fontWeight: '500',
                        lineHeight: '1.75rem',
                    },
                ],
                s3: [
                    '0.875rem',
                    {
                        lineHeight: '1.125rem',
                        fontWeight: '500',
                        lineHeight: '1.5rem',
                    },
                ],
                button: [
                    '1rem',
                    {
                        lineHeight: '1.125rem',
                        fontWeight: '600',
                        lineHeight: '1.75rem',
                    },
                ],
            },
        },
    },
    plugins: [
        plugin(({ matchUtilities }) => {
            matchUtilities({
                perspective: (value) => ({
                    perspective: value,
                }),
            });
        }),
        require('tailwindcss-animate'),
    ],
};
