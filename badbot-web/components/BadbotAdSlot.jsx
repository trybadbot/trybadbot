import { useEffect } from 'react';

const BadbotAdSlot = () => {
    const loadAdScript = () => {
        const existingScript = document.getElementById('aditude-wrapper');
        if (existingScript) return;

        const script = document.createElement('script');
        script.src = 'https://dn0qt3r0xannq.cloudfront.net/blitz-ONuZ1Ty9qx/dyno-default/prebid-load.js';
        script.id = 'aditude-wrapper';
        script.async = true;
        document.body.appendChild(script);
    };

    useEffect(() => {
        loadAdScript();

        const tryInitAd = () => {
            if (window.tude && window.tude.cmd) {
                window.tude.cmd.push(() => {
                    window.tude.refreshAdsViaDivMappings([{ divId: 'pb-slot-probot-display-1' }]);
                });
            } else {
                setTimeout(tryInitAd, 100);
            }
        };

        tryInitAd();
    }, []);

    return <div id="pb-slot-probot-display-1" style={{ width: '300px', height: '250px', margin: '1rem auto' }}></div>;
};

export default BadbotAdSlot;
