const { withSentryConfig } = require('@sentry/nextjs');

const moduleExports = {
    output: 'standalone',
    i18n: {
        locales: [
            'ar',
            'bg',
            'ku-IQ',
            'cs',
            'da',
            'de',
            'el',
            'en',
            'es',
            'fa',
            'fi',
            'fr',
            'hi',
            'hr',
            'he',
            'hu',
            'it',
            'ja',
            'ko',
            'lt',
            'nl',
            'no',
            'pl',
            'pt-BR',
            'pt',
            'ro',
            'ru',
            'sk',
            'sr',
            'sv',
            'th',
            'tr',
            'tl',
            'uk',
            'vi',
            'zh',
            'zh-TW',
        ],
        defaultLocale: 'en',
        localeDetection: false,
    },
    sentry: {
        hideSourceMaps: true,
    },
    // add image domains
    images: {
        domains: ['cdn.discordapp.com', 'discordapp.com', 'probot.media', 'api-staging.probot.io', 'api.probot.io'],
    },

    async redirects() {
        return [
            {
                source: '/features',
                destination: '/#features',
                permanent: false,
            },
        ];
    },
};

const SentryWebpackPluginOptions = {
    // Additional config options for the Sentry Webpack plugin. Keep in mind that
    // the following options are set automatically, and overriding them is not
    // recommended:
    //   release, url, org, project, authToken, configFile, stripPrefix,
    //   urlPrefix, include, ignore

    silent: true, // Suppresses all logs
    // For all available options, see:
    // https://github.com/getsentry/sentry-webpack-plugin#options.
};

// Make sure adding Sentry options is the last code to run before exporting, to
// ensure that your source maps include changes from all other Webpack plugins
module.exports = withSentryConfig(moduleExports, SentryWebpackPluginOptions);
