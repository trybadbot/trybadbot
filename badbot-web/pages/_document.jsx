import Document, { Head, Html, Main, NextScript } from 'next/document';

class MyDocument extends Document {
    render() {
        return (
            <Html>
                <Head>
                    <meta name="application-name" content="BadBot" />
                    <meta name="apple-mobile-web-app-capable" content="yes" />
                    <meta name="apple-mobile-web-app-status-bar-style" content="default" />
                    <meta name="apple-mobile-web-app-title" content="BadBot" />
                    <meta
                        name="description"
                        content="Customizable Discord bot for welcome images, logs, social commands, social media notifications, moderation, and more."
                    />
                    <meta name="format-detection" content="telephone=no" />
                    <meta name="mobile-web-app-capable" content="yes" />
                    <meta name="msapplication-config" content="/static/icons/browserconfig.xml" />
                    <meta name="msapplication-TileColor" content="#2B5797" />
                    <meta name="msapplication-tap-highlight" content="no" />
                    <meta name="theme-color" content="#12131A" />

                    {/* <link rel='apple-touch-icon' href='/static/icons/touch-icon-iphone.png'/>
                    <link rel='apple-touch-icon' sizes='152x152' href='/static/icons/touch-icon-ipad.png'/>
                    <link rel='apple-touch-icon' sizes='180x180' href='/static/icons/touch-icon-iphone-retina.png'/>
                    <link rel='apple-touch-icon' sizes='167x167' href='/static/icons/touch-icon-ipad-retina.png'/>

                    <link rel='icon' type='image/png' sizes='32x32' href='/static/icons/favicon-32x32.png' />
                    <link rel='icon' type='image/png' sizes='16x16' href='/static/icons/favicon-16x16.png' />
                    <link rel='mask-icon' href='/static/icons/safari-pinned-tab.svg' color='#5bbad5' /> */}
                    <link rel="shortcut icon" href="/static/favicon.ico" />

                    <link
                        rel="stylesheet"
                        href="https://fonts.googleapis.com/css2?family=Open+Sans:wght@300;400;500;600;700&display=swap"
                    />
                    <link
                        rel="stylesheet"
                        href="https://fonts.googleapis.com/css2?family=Vazirmatn:wght@300;400;500;600;700&display=swap"
                    />

                    <link
                        rel="stylesheet"
                        href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.0.0/css/brands.min.css"
                    />
                    <link
                        rel="stylesheet"
                        href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.0.0/css/all.min.css"
                    />

                    <link
                        rel="stylesheet"
                        href="https://cdnjs.cloudflare.com/ajax/libs/animate.css/4.1.1/animate.min.css"
                    />
                    <link
                        rel="stylesheet"
                        href="https://cdn.jsdelivr.net/npm/bootstrap@5.1.3/dist/css/bootstrap.min.css"
                    />

                    <meta name="twitter:card" content="summary" />
                    <meta name="twitter:title" content="BadBot" />
                    <meta
                        name="twitter:description"
                        content="Customizable Discord bot for welcome images, logs, social commands, social media notifications, moderation, and more."
                    />
                    <meta name="twitter:image" content="https://probot.io/static/icons/android-chrome-192x192.png" />
                    <meta name="twitter:creator" content="@ProBotDiscord" />
                    <meta property="og:type" content="website" />
                    <meta property="og:title" content="BadBot - Discord Multipurpose bot" />
                    <meta
                        property="og:description"
                        content="Customizable Discord bot for welcome images, logs, social commands, social media notifications, moderation, and more."
                    />
                    <meta property="og:site_name" content="BadBot" />
                    <meta property="og:image" content="https://probot.io/static/favicon.ico" />

                    <script
                        async
                        src="https://securepubads.g.doubleclick.net/tag/js/gpt.js"
                        crossOrigin="anonymous"
                    ></script>
                    <script
                        dangerouslySetInnerHTML={{
                            __html: `
                                window.googletag = window.googletag || {cmd: []};
                                googletag.cmd.push(function() {
                                    googletag.defineSlot('/22280732/probot-sidebar', [[300, 50], [300, 100], [320, 100], [200, 200], [320, 50], [250, 250], [300, 250], [336, 280]], 'div-gpt-ad-1773857316442-0').addService(googletag.pubads());
                                    googletag.pubads().enableSingleRequest();
                                    googletag.enableServices();
                                });
                            `,
                        }}
                    />

                    {/* Analytics & consent scripts (Google Analytics + InMobi CMP) */}
                    <script async src="https://www.googletagmanager.com/gtag/js?id=G-KS1D7BETVP"></script>
                    <script
                        dangerouslySetInnerHTML={{
                            __html: `
                                (function() {
                                var host = window.location.hostname;
                                var element = document.createElement('script');
                                var firstScript = document.getElementsByTagName('script')[0];
                                var url = 'https://cmp.inmobi.com'
                                .concat('/choice/', 'gZzLr0R4qLK_S', '/', host, '/choice.js?tag_version=V3');
                                var uspTries = 0;
                                var uspTriesLimit = 3;
                                element.async = true;
                                element.type = 'text/javascript';
                                element.src = url;
                                
                                firstScript.parentNode.insertBefore(element, firstScript);
                                
                                function makeStub() {
                                var TCF_LOCATOR_NAME = '__tcfapiLocator';
                                var queue = [];
                                var win = window;
                                var cmpFrame;
                                
                                function addFrame() {
                                var doc = win.document;
                                var otherCMP = !!(win.frames[TCF_LOCATOR_NAME]);
                                
                                if (!otherCMP) {
                                if (doc.body) {
                                var iframe = doc.createElement('iframe');
                                
                                iframe.style.cssText = 'display:none';
                                iframe.name = TCF_LOCATOR_NAME;
                                doc.body.appendChild(iframe);
                                } else {
                                setTimeout(addFrame, 5);
                                }
                                }
                                return !otherCMP;
                                }
                                
                                function tcfAPIHandler() {
                                var gdprApplies;
                                var args = arguments;
                                
                                if (!args.length) {
                                return queue;
                                } else if (args[0] === 'setGdprApplies') {
                                if (
                                args.length > 3 &&
                                args[2] === 2 &&
                                typeof args[3] === 'boolean'
                                ) {
                                gdprApplies = args[3];
                                if (typeof args[2] === 'function') {
                                args[2]('set', true);
                                }
                                }
                                } else if (args[0] === 'ping') {
                                var retr = {
                                gdprApplies: gdprApplies,
                                cmpLoaded: false,
                                cmpStatus: 'stub'
                                };
                                
                                if (typeof args[2] === 'function') {
                                args[2](retr);
                                }
                                } else {
                                if(args[0] === 'init' && typeof args[3] === 'object') {
                                args[3] = Object.assign(args[3], { tag_version: 'V3' });
                                }
                                queue.push(args);
                                }
                                }
                                
                                function postMessageEventHandler(event) {
                                var msgIsString = typeof event.data === 'string';
                                var json = {};
                                
                                try {
                                if (msgIsString) {
                                json = JSON.parse(event.data);
                                } else {
                                json = event.data;
                                }
                                } catch (ignore) {}
                                
                                var payload = json.__tcfapiCall;
                                
                                if (payload) {
                                window.__tcfapi(
                                payload.command,
                                payload.version,
                                function(retValue, success) {
                                var returnMsg = {
                                  __tcfapiReturn: {
                                    returnValue: retValue,
                                    success: success,
                                    callId: payload.callId
                                  }
                                };
                                if (msgIsString) {
                                  returnMsg = JSON.stringify(returnMsg);
                                }
                                if (event && event.source && event.source.postMessage) {
                                  event.source.postMessage(returnMsg, '*');
                                }
                                },
                                payload.parameter
                                );
                                }
                                }
                                
                                while (win) {
                                try {
                                if (win.frames[TCF_LOCATOR_NAME]) {
                                cmpFrame = win;
                                break;
                                }
                                } catch (ignore) {}
                                
                                if (win === window.top) {
                                break;
                                }
                                win = win.parent;
                                }
                                if (!cmpFrame) {
                                addFrame();
                                win.__tcfapi = tcfAPIHandler;
                                win.addEventListener('message', postMessageEventHandler, false);
                                }
                                };
                                
                                makeStub();
                                
                                function makeGppStub() {
                                const CMP_ID = 10;
                                const SUPPORTED_APIS = [
                                '2:tcfeuv2',
                                '6:uspv1',
                                '7:usnatv1',
                                '8:usca',
                                '9:usvav1',
                                '10:uscov1',
                                '11:usutv1',
                                '12:usctv1'
                                ];
                                
                                window.__gpp_addFrame = function (n) {
                                if (!window.frames[n]) {
                                if (document.body) {
                                var i = document.createElement("iframe");
                                i.style.cssText = "display:none";
                                i.name = n;
                                document.body.appendChild(i);
                                } else {
                                window.setTimeout(window.__gpp_addFrame, 10, n);
                                }
                                }
                                };
                                window.__gpp_stub = function () {
                                var b = arguments;
                                __gpp.queue = __gpp.queue || [];
                                __gpp.events = __gpp.events || [];
                                
                                if (!b.length || (b.length == 1 && b[0] == "queue")) {
                                return __gpp.queue;
                                }
                                
                                if (b.length == 1 && b[0] == "events") {
                                return __gpp.events;
                                }
                                
                                var cmd = b[0];
                                var clb = b.length > 1 ? b[1] : null;
                                var par = b.length > 2 ? b[2] : null;
                                if (cmd === "ping") {
                                clb(
                                {
                                gppVersion: "1.1", // must be “Version.Subversion”, current: “1.1”
                                cmpStatus: "stub", // possible values: stub, loading, loaded, error
                                cmpDisplayStatus: "hidden", // possible values: hidden, visible, disabled
                                signalStatus: "not ready", // possible values: not ready, ready
                                supportedAPIs: SUPPORTED_APIS, // list of supported APIs
                                cmpId: CMP_ID, // IAB assigned CMP ID, may be 0 during stub/loading
                                sectionList: [],
                                applicableSections: [-1],
                                gppString: "",
                                parsedSections: {},
                                },
                                true
                                );
                                } else if (cmd === "addEventListener") {
                                if (!("lastId" in __gpp)) {
                                __gpp.lastId = 0;
                                }
                                __gpp.lastId++;
                                var lnr = __gpp.lastId;
                                __gpp.events.push({
                                id: lnr,
                                callback: clb,
                                parameter: par,
                                });
                                clb(
                                {
                                eventName: "listenerRegistered",
                                listenerId: lnr, // Registered ID of the listener
                                data: true, // positive signal
                                pingData: {
                                  gppVersion: "1.1", // must be “Version.Subversion”, current: “1.1”
                                  cmpStatus: "stub", // possible values: stub, loading, loaded, error
                                  cmpDisplayStatus: "hidden", // possible values: hidden, visible, disabled
                                  signalStatus: "not ready", // possible values: not ready, ready
                                  supportedAPIs: SUPPORTED_APIS, // list of supported APIs
                                  cmpId: CMP_ID, // list of supported APIs
                                  sectionList: [],
                                  applicableSections: [-1],
                                  gppString: "",
                                  parsedSections: {},
                                },
                                },
                                true
                                );
                                } else if (cmd === "removeEventListener") {
                                var success = false;
                                for (var i = 0; i < __gpp.events.length; i++) {
                                if (__gpp.events[i].id == par) {
                                __gpp.events.splice(i, 1);
                                success = true;
                                break;
                                }
                                }
                                clb(
                                {
                                eventName: "listenerRemoved",
                                listenerId: par, // Registered ID of the listener
                                data: success, // status info
                                pingData: {
                                  gppVersion: "1.1", // must be “Version.Subversion”, current: “1.1”
                                  cmpStatus: "stub", // possible values: stub, loading, loaded, error
                                  cmpDisplayStatus: "hidden", // possible values: hidden, visible, disabled
                                  signalStatus: "not ready", // possible values: not ready, ready
                                  supportedAPIs: SUPPORTED_APIS, // list of supported APIs
                                  cmpId: CMP_ID, // CMP ID
                                  sectionList: [],
                                  applicableSections: [-1],
                                  gppString: "",
                                  parsedSections: {},
                                },
                                },
                                true
                                );
                                } else if (cmd === "hasSection") {
                                clb(false, true);
                                } else if (cmd === "getSection" || cmd === "getField") {
                                clb(null, true);
                                }
                                //queue all other commands
                                else {
                                __gpp.queue.push([].slice.apply(b));
                                }
                                };
                                window.__gpp_msghandler = function (event) {
                                var msgIsString = typeof event.data === "string";
                                try {
                                var json = msgIsString ? JSON.parse(event.data) : event.data;
                                } catch (e) {
                                var json = null;
                                }
                                if (typeof json === "object" && json !== null && "__gppCall" in json) {
                                var i = json.__gppCall;
                                window.__gpp(
                                i.command,
                                function (retValue, success) {
                                var returnMsg = {
                                  __gppReturn: {
                                    returnValue: retValue,
                                    success: success,
                                    callId: i.callId,
                                  },
                                };
                                event.source.postMessage(msgIsString ? JSON.stringify(returnMsg) : returnMsg, "*");
                                },
                                "parameter" in i ? i.parameter : null,
                                "version" in i ? i.version : "1.1"
                                );
                                }
                                };
                                if (!("__gpp" in window) || typeof window.__gpp !== "function") {
                                window.__gpp = window.__gpp_stub;
                                window.addEventListener("message", window.__gpp_msghandler, false);
                                window.__gpp_addFrame("__gppLocator");
                                }
                                };
                                
                                makeGppStub();
                                
                                var uspStubFunction = function() {
                                var arg = arguments;
                                if (typeof window.__uspapi !== uspStubFunction) {
                                setTimeout(function() {
                                if (typeof window.__uspapi !== 'undefined') {
                                window.__uspapi.apply(window.__uspapi, arg);
                                }
                                }, 500);
                                }
                                };
                                
                                var checkIfUspIsReady = function() {
                                uspTries++;
                                if (window.__uspapi === uspStubFunction && uspTries < uspTriesLimit) {
                                console.warn('USP is not accessible');
                                } else {
                                clearInterval(uspInterval);
                                }
                                };
                                
                                if (typeof window.__uspapi === 'undefined') {
                                window.__uspapi = uspStubFunction;
                                var uspInterval = setInterval(checkIfUspIsReady, 6000);
                                }
                                })();
                        `,
                        }}
                    />
                    <script
                        dangerouslySetInnerHTML={{
                            __html: `
                            window.dataLayer = window.dataLayer || [];
                            function gtag(){dataLayer.push(arguments);}
                            gtag('js', new Date());
                            gtag('config', 'G-KS1D7BETVP');
                        `,
                        }}
                    />
                </Head>
                <body>
                    <Main />
                    <NextScript />
                </body>
            </Html>
        );
    }
}

export default MyDocument;
