const express = require('express');
const app = express();
const port = 9988;
const Router = require('./routes');
const fs = require("fs");
const path = require("path");
const bodyParser = require('body-parser');
const schedule = require('node-schedule');
const Sentry = require('@sentry/node');
Sentry.init({ dsn: 'http://4500ca73d8e84cfda9ca8ed3a155c6a1@debug.ea.sa/6' });
const normalizedPath = path.join(__dirname, "routes");

fs.readdirSync(normalizedPath).forEach(function(file) {
    require("./routes/" + file);
});
app.use(bodyParser.urlencoded({ extended: true }));

app.use(bodyParser.json());

app.use(Router);



app.listen(port, () => console.log(`Example app listening on port ${port}!`));



process.on('uncaughtException', function (exception) {
    console.error("uncaughtException",exception); // to see your exception details in the console
    // if you are on production, maybe you can send the exception details to your
    // email as well ?
});
process.on('unhandledRejection', (reason, promise) => {
    console.error('Unhandled Rejection at:', (reason && (reason.stack || reason)));
});

process.on('exit', (code) => {
    console.error(`About to exit with code: ${code}`);
});
process.on('warning', (warning) => {
    console.warn("WARNING !!!!!!!");
    console.warn(warning.name);    // Print the warning name
    console.warn(warning.message); // Print the warning message
    console.warn(warning.stack);   // Print the stack trace
});

// todo: remove auto restart after fixing possible momery leaks
var j = schedule.scheduleJob(`*/${parseInt(process.env.NODE_APP_INSTANCE) + 30} * * * *`, function(fireDate){
    console.log('This job was supposed to run at ' + fireDate + ', but actually ran at ' + new Date());
    process.exit(0);
});