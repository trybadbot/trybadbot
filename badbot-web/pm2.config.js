module.exports = {
    apps: [
        {
            name: 'website-production',
            script: './server.js',
            instances: 8,
            env: {
                PORT: 8080,
                IP: '127.0.0.1',
                NODE_ENV: 'production',
            },
        },
        {
            name: 'website-staging',
            script: './server.js',
            instances: 1,
            env: {
                PORT: 8443,
                IP: '127.0.0.1',
                NODE_ENV: 'production',
            },
        },
    ],
};
