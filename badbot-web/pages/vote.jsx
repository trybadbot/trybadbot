import Script from 'next/script';
import { useEffect } from 'react';

const Vote = () => {
    useEffect(() => {
        // setupConsent().catch((e) => console.error(`Error while setting up consent: ${JSON.stringify(e)}`));

        if (typeof window !== 'undefined') {
            window.tude = window.tude || { cmd: [] };
            window.tude.cmd.push(function () {
                window.tude.setPageTargeting({
                    pageType: 'dashboard',
                    section: 'user-dashboard',
                });
                window.tude.refreshAdsViaDivMappings([
                    {
                        divId: 'badbot-ad-display',
                        baseDivId: 'pb-slot-probot-display-1',
                    },
                ]);
            });
        }
    }, []);

    return (
        <>
            <Script
                src="https://www.googletagservices.com/tag/js/gpt.js"
                strategy="lazyOnload"
                onError={() => console.log('[Ads] GPT script blocked or failed to load')}
            />

            <Script
                src="https://dn0qt3r0xannq.cloudfront.net/blitz-ONuZ1Ty9qx/dyno-default/prebid-load.js"
                strategy="lazyOnload"
                onError={() => console.log('[Ads] Prebid script blocked or failed to load')}
            />
            <div className="tw-m-auto tw-mt-[10rem] tw-flex tw-h-screen tw-w-[30%] tw-flex-col tw-p-4 sm:tw-w-[100%]">
                <h1 className="tw-text-center tw-text-2xl tw-font-bold">Vote for Badbot via. Top.gg</h1>
                <button
                    className="tw-mt-5 tw-rounded-md tw-border-none tw-bg-grey-1 tw-p-3 tw-text-white tw-outline-none"
                    onClick={() => {
                        window.location.href = 'https://top.gg/bot/probot/vote';
                    }}
                >
                    Take me to vote
                </button>
                <p className="tw-mt-5 tw-text-center tw-text-sm tw-text-gray-100">
                    You will be auto-redirected to the vote page in 30 seconds.
                </p>
                <div className="row ms-1 me-1 mt-5">
                    <div id="badbot-ad-display"></div>
                </div>
            </div>
        </>
    );
};

export default Vote;
