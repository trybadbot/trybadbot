const MAX_QUEUE_LENGTH = 10;
const BADBOT_CMP_URL = 'https://cmp.inmobi.com/choice/gZzLr0R4qLK_S/probot.io/choice.js?tag_version=V3';

let didInit = false;

export async function setupConsent() {
    if (shouldSkipConsent() || didInit) return;

    didInit = true;
    loadConsentScript();
    initializeStubs();
    await setupConsentListener();
}

function shouldSkipConsent(): boolean {
    return false;
}

function loadConsentScript() {
    const globalScriptTag = document.querySelector(`script[src=${BADBOT_CMP_URL}]`);

    if (globalScriptTag) return;

    const script = document.createElement('script');
    script.async = true;
    script.src = BADBOT_CMP_URL;
    document.body.appendChild(script);
}

function initializeStubs() {
    makeTCFStub();
    makeGPPStub();
    makeUSPStub();
}

function makeTCFStub() {
    const TCF_LOCATOR_NAME = '__tcfapiLocator';
    const queue: any[] = [];
    let cmpFrame: Window;
    let g: any = window;

    function addFrame() {
        const otherCMP = g?.frames[TCF_LOCATOR_NAME];
        if (!otherCMP) {
            const iframe = document.createElement('iframe');
            iframe.style.cssText = 'display:none';
            iframe.name = TCF_LOCATOR_NAME;
            document.body.appendChild(iframe);
        }
        return !otherCMP;
    }

    function tcfAPIHandler(...args: any[]) {
        let gdprApplies: boolean = false;

        if (!args.length) return queue;

        if (args[0] === 'setGdprApplies') {
            if (args.length > 3 && args[1] === 2 && typeof args[3] === 'boolean') {
                gdprApplies = args[3];
                if (typeof args[2] === 'function') {
                    args[2]('set', true);
                }
            }
        } else if (args[0] === 'ping') {
            const response = {
                gdprApplies,
                cmpLoaded: false,
                cmpStatus: 'stub',
            };
            if (typeof args[2] === 'function') {
                args[2](response);
            }
        } else {
            if (args[0] === 'init' && typeof args[3] === 'object') {
                args[3] = Object.assign(args[3], { tag_version: 'V3' });
            }
            queue.push(args);
            if (queue.length > MAX_QUEUE_LENGTH) {
                queue.splice(0, queue.length - MAX_QUEUE_LENGTH);
            }
        }
    }

    function handlePostMessage(event: MessageEvent) {
        const msgIsString = typeof event.data === 'string';
        let json: any = {};

        try {
            json = msgIsString ? JSON.parse(event.data) : event.data;
        } catch (e) {
            console.debug('[consent] TCF message parse error', {
                error: e,
                data: event.data,
            });
            return;
        }

        const payload = json?.__tcfapiCall;
        if (!payload) return;

        g?.frames?.__tcfapi(
            payload.command,
            payload.version,
            (retValue: any, success: any) => {
                const returnMsg = {
                    __tcfapiReturn: {
                        returnValue: retValue,
                        success: success,
                        callId: payload.callId,
                    },
                };

                if (event?.source?.postMessage) {
                    event.source.postMessage(msgIsString ? JSON.stringify(returnMsg) : returnMsg, '*' as any);
                }
            },
            payload.parameter,
        );
    }

    while (g) {
        try {
            if (g?.frames?.[TCF_LOCATOR_NAME]) {
                cmpFrame = g;
                break;
            }
        } catch (_) {}

        if (g === globalThis.top) break;
        g = g.parent;
    }

    if (!cmpFrame) {
        addFrame();
        globalThis.__tcfapi = tcfAPIHandler;
        window['__tcfapi'] = tcfAPIHandler;
        globalThis.addEventListener('message', handlePostMessage, false);
        window.addEventListener('message', handlePostMessage, false);
    }
}

function makeGPPStub() {
    const CMP_ID = 10;
    const SUPPORTED_APIS = [
        '2:tcfeuv2',
        '6:uspv1',
        '7:usnatv1',
        '8:usca',
        '9:usvav1',
        '10:uscov1',
        '11:usutv1',
        '12:usctv1',
    ];

    globalThis.__gpp_addFrame = (name: string) => {
        if (!globalThis.frames[name]) {
            if (document.body) {
                const iframe = document.createElement('iframe');
                iframe.style.cssText = 'display:none';
                iframe.name = name;
                document.body.appendChild(iframe);
            } else {
                setTimeout(() => globalThis.__gpp_addFrame(name), 10);
            }
        }
    };

    globalThis.__gpp_stub = (...args: any[]) => {
        globalThis.__gpp.queue = globalThis.__gpp.queue || [];
        globalThis.__gpp.events = globalThis.__gpp.events || [];

        if (!args.length || (args.length === 1 && args[0] === 'queue')) {
            return globalThis.__gpp.queue;
        }

        if (args.length === 1 && args[0] === 'events') {
            return globalThis.__gpp.events;
        }

        const [cmd, callback, parameter] = args;

        if (cmd === 'ping') {
            callback?.(
                {
                    gppVersion: '1.1',
                    cmpStatus: 'stub',
                    cmpDisplayStatus: 'hidden',
                    signalStatus: 'not ready',
                    supportedAPIs: SUPPORTED_APIS,
                    cmpId: CMP_ID,
                    sectionList: [],
                    applicableSections: [-1],
                    gppString: '',
                    parsedSections: {},
                },
                true,
            );
        } else if (cmd === 'addEventListener') {
            globalThis.__gpp.lastId = (globalThis.__gpp.lastId || 0) + 1;
            const listenerId = globalThis.__gpp.lastId;

            globalThis.__gpp.events.push({
                id: listenerId,
                callback,
                parameter,
            });

            if (globalThis.__gpp.events.length > MAX_QUEUE_LENGTH) {
                globalThis.__gpp.events.splice(0, globalThis.__gpp.events.length - MAX_QUEUE_LENGTH);
            }

            callback?.(
                {
                    eventName: 'listenerRegistered',
                    listenerId,
                    data: true,
                    pingData: {
                        gppVersion: '1.1',
                        cmpStatus: 'stub',
                        cmpDisplayStatus: 'hidden',
                        signalStatus: 'not ready',
                        supportedAPIs: SUPPORTED_APIS,
                        cmpId: CMP_ID,
                        sectionList: [],
                        applicableSections: [-1],
                        gppString: '',
                        parsedSections: {},
                    },
                },
                true,
            );
        } else if (cmd === 'removeEventListener') {
            const eventIndex = globalThis.__gpp.events.findIndex((e: any) => e.id === parameter);
            const success = eventIndex !== -1;

            if (success) {
                globalThis.__gpp.events.splice(eventIndex, 1);
            }

            callback?.(
                {
                    eventName: 'listenerRemoved',
                    listenerId: parameter,
                    data: success,
                    pingData: {
                        gppVersion: '1.1',
                        cmpStatus: 'stub',
                        cmpDisplayStatus: 'hidden',
                        signalStatus: 'not ready',
                        supportedAPIs: SUPPORTED_APIS,
                        cmpId: CMP_ID,
                        sectionList: [],
                        applicableSections: [-1],
                        gppString: '',
                        parsedSections: {},
                    },
                },
                true,
            );
        } else if (cmd === 'hasSection') {
            callback?.(false, true);
        } else if (cmd === 'getSection' || cmd === 'getField') {
            callback?.(null, true);
        } else {
            globalThis.__gpp.queue.push([...args]);
            if (globalThis.__gpp.queue.length > MAX_QUEUE_LENGTH) {
                globalThis.__gpp.queue.splice(0, globalThis.__gpp.queue.length - MAX_QUEUE_LENGTH);
            }
        }
    };

    globalThis.__gpp_msghandler = (event: MessageEvent) => {
        const msgIsString = typeof event.data === 'string';
        let json = null;

        try {
            json = msgIsString ? JSON.parse(event.data) : event.data;
        } catch (_) {
            return;
        }

        if (typeof json === 'object' && json !== null && '__gppCall' in json) {
            const call = json.__gppCall;
            globalThis.__gpp(
                call.command,
                (retValue: any, success: any) => {
                    const returnMsg = {
                        __gppReturn: {
                            returnValue: retValue,
                            success: success,
                            callId: call.callId,
                        },
                    };
                    event.source?.postMessage(msgIsString ? JSON.stringify(returnMsg) : returnMsg, '*' as any);
                },
                call.parameter || null,
                call.version || '1.1',
            );
        }
    };

    if (!('__gpp' in globalThis) || typeof globalThis.__gpp !== 'function') {
        globalThis.__gpp = globalThis.__gpp_stub;
        globalThis.addEventListener('message', globalThis.__gpp_msghandler, false);
        globalThis.__gpp_addFrame('__gppLocator');
    }
}

function makeUSPStub() {
    let uspTries = 0;
    const uspTriesLimit = 3;

    const uspStubFunction = (...args: any[]) => {
        if (typeof globalThis.__uspapi !== typeof uspStubFunction) {
            setTimeout(() => {
                if (typeof globalThis.__uspapi !== 'undefined') {
                    globalThis.__uspapi.apply(globalThis.__uspapi, args);
                }
            }, 500);
        }
    };

    let uspInterval: NodeJS.Timeout | undefined;

    const checkIfUspIsReady = () => {
        uspTries++;
        if (globalThis.__uspapi === uspStubFunction && uspTries < uspTriesLimit) {
            console.warn('[consent] USP is not accessible');
        } else {
            if (uspInterval) clearInterval(uspInterval);
        }
    };

    if (typeof globalThis.__uspapi === 'undefined') {
        globalThis.__uspapi = uspStubFunction;
        uspInterval = setInterval(checkIfUspIsReady, 6000);
    }
}

function setupConsentListener() {
    return new Promise((resolveConsent, rejectConsent) => {
        globalThis.__tcfapi(
            'addEventListener',
            2,
            (tcData: { gdprApplies: any; eventStatus: string }, success: any) => {
                if (!success) {
                    console.warn('[consent] TCF failure!', tcData);
                    rejectConsent();
                    return;
                }

                resolveConsent(tcData);
                console.debug('[consent] TCF success', { success, tcData });

                if (!tcData?.gdprApplies) {
                    console.debug('[consent] GDPR not applied – continuing without consent gate');
                }

                if (tcData?.eventStatus === 'tcloaded') {
                    console.debug('[consent] TC loaded');
                } else if (tcData?.eventStatus === 'useractioncomplete') {
                    console.debug('[consent] TC useractioncomplete');
                }
            },
        );
    });
}
