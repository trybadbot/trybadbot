// server.js
const express = require('express');
const rateLimit = require('express-rate-limit');
let { createServer } = require('http');
const next = require('next');

const app = next({ dev: process.env.NODE_ENV === 'development' });
// const app = next({ production: true })
const handle = app.getRequestHandler();
const port = process.env.PORT || 8888;

app.prepare().then(() => {
    const web = express();
    web.disable('x-powered-by');
    web.set('trust proxy', true);

    // if(process.env.NODE_ENV != "development") {
    //   web.use(rateLimit({
    //     windowMs: 10 * 60 * 1000, // 10 minutes
    //     max: 100, // limit each IP to 100 requests per windowMs
    //     message: 'Too many requests from this IP, please try again later'
    //   }));
    // }

    if (process.env.NODE_ENV === 'production') {
        web.use(
            rateLimit({
                windowMs: 10 * 60 * 1000, // 10 minutes
                max: 100, // limit each IP to 100 requests per windowMs
                message: 'Too many requests from this IP, please try again later',
            }),
        );
    }

    web.all('*', (req, res) => {
        if (!['probot.io', 'staging.probot.io', 'localhost', '127.0.0.1', 'beta.probot.io'].includes(req.hostname))
            return res.status(404).json({ error: 404 });
        return handle(req, res);
    });

    createServer(web).listen(port, process.env.IP ? process.env.IP : undefined, (error) => {
        if (error) throw error;
        console.log(`> Ready on http://localhost:${port}`);
    });
});
